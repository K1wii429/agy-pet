import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { HookEvent, HookKind } from '@core/types';
import { getAppDataDir, getBridgeFilePath, getSpoolFilePath } from '../paths';

const SPOOL_REPLAY_WINDOW_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;

export interface BridgeControlHandlers {
  onSelectPet?: (slug: string) => { ok: boolean; activePetSlug?: string; error?: string };
  onReloadPets?: () => { ok: boolean; count: number; activePetSlug: string };
  onOpenGallery?: () => void;
  onSetVisibility?: (mode: 'show' | 'hide' | 'toggle') => { ok: boolean; visible: boolean };
  onFollowQuit?: () => void;
  onGetPetStatus?: () => {
    activePetSlug: string;
    installedSlugs: string[];
    visible: boolean;
    followAntigravity: boolean;
  };
}

export class BridgeServer {
  private server: http.Server | null = null;
  private token = crypto.randomBytes(32).toString('hex');
  private port = 0;
  private eventsReceived = 0;
  private lastEventAt?: number;
  private lastEventKind?: HookKind;

  constructor(
    private readonly onEvent: (event: HookEvent) => void,
    private readonly controls?: BridgeControlHandlers
  ) {}

  async start(): Promise<void> {
    fs.mkdirSync(getAppDataDir(), { recursive: true });

    this.server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/v1/health') {
        const petInfo = this.controls?.onGetPetStatus?.();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            port: this.port,
            eventsReceived: this.eventsReceived,
            ...(petInfo ?? {})
          })
        );
        return;
      }

      if (req.method === 'POST') {
        const headerToken = req.headers['x-agpet-token'];
        if (typeof headerToken !== 'string' || headerToken !== this.token) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end('{"error":"unauthorized"}');
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size <= MAX_BODY_BYTES) chunks.push(chunk);
        });
        req.on('end', () => {
          if (size > MAX_BODY_BYTES) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end('{"error":"payload_too_large"}');
            return;
          }

          const raw = Buffer.concat(chunks).toString('utf8').trim();

          if (req.url === '/v1/events') {
            try {
              const event = JSON.parse(raw) as HookEvent;
              if (!event || !event.kind || !event.conversationId) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end('{"error":"invalid_event"}');
                return;
              }
              this.recordAndEmit(event);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end('{"ok":true}');
            } catch {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end('{"error":"invalid_json"}');
            }
            return;
          }

          if (req.url === '/v1/pet/select' && this.controls?.onSelectPet) {
            try {
              const body = (raw ? JSON.parse(raw) : {}) as { slug?: string };
              const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
              if (!slug) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end('{"error":"missing_slug"}');
                return;
              }
              const result = this.controls.onSelectPet(slug);
              res.writeHead(result.ok ? 200 : 404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end('{"error":"invalid_json"}');
            }
            return;
          }

          if (req.url === '/v1/pet/reload' && this.controls?.onReloadPets) {
            const result = this.controls.onReloadPets();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(result));
            return;
          }

          if (req.url === '/v1/pet/open-gallery' && this.controls?.onOpenGallery) {
            this.controls.onOpenGallery();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"ok":true}');
            return;
          }

          if (req.url === '/v1/pet/visibility' && this.controls?.onSetVisibility) {
            try {
              const body = (raw ? JSON.parse(raw) : {}) as { mode?: string; visible?: boolean };
              const mode: 'show' | 'hide' | 'toggle' =
                body.mode === 'show' || body.mode === 'hide' || body.mode === 'toggle'
                  ? body.mode
                  : typeof body.visible === 'boolean'
                    ? body.visible
                      ? 'show'
                      : 'hide'
                    : 'toggle';
              const result = this.controls.onSetVisibility(mode);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end('{"error":"invalid_json"}');
            }
            return;
          }

          if (req.url === '/v1/follow/quit' && this.controls?.onFollowQuit) {
            res.writeHead(204);
            res.end(() => {
              this.controls?.onFollowQuit?.();
            });
            return;
          }

          res.writeHead(404);
          res.end();
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(0, '127.0.0.1', () => {
        const addr = this.server!.address() as AddressInfo;
        this.port = addr.port;
        resolve();
      });
    });

    this.writeBridgeFile();
  }

  stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    try {
      const file = getBridgeFilePath();
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    } catch {
      // ignore cleanup error
    }
  }

  getInfo(): {
    port: number;
    bridgeFilePath: string;
    eventsReceived: number;
    lastEventAt?: number;
    lastEventKind?: HookKind;
  } {
    return {
      port: this.port,
      bridgeFilePath: getBridgeFilePath(),
      eventsReceived: this.eventsReceived,
      lastEventAt: this.lastEventAt,
      lastEventKind: this.lastEventKind
    };
  }

  private recordAndEmit(event: HookEvent): void {
    this.eventsReceived += 1;
    this.lastEventAt = Date.now();
    this.lastEventKind = event.kind;
    this.onEvent(event);
  }

  private writeBridgeFile(): void {
    const file = getBridgeFilePath();
    const tmp = `${file}.tmp`;
    const payload = JSON.stringify(
      {
        port: this.port,
        token: this.token,
        pid: process.pid,
        startedAt: Date.now()
      },
      null,
      2
    );
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  replaySpool(): void {
    const spoolPath = getSpoolFilePath();
    if (!fs.existsSync(spoolPath)) return;
    try {
      const content = fs.readFileSync(spoolPath, 'utf8');
      fs.writeFileSync(spoolPath, '', 'utf8');
      const cutoff = Date.now() - SPOOL_REPLAY_WINDOW_MS;
      for (const line of content.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line) as HookEvent;
          if (event && event.kind && (event.ts ?? 0) >= cutoff) {
            this.recordAndEmit(event);
          }
        } catch {
          // skip malformed spool line
        }
      }
    } catch {
      // ignore spool replay failure
    }
  }
}
