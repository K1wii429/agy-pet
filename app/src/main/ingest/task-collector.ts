import fs from 'node:fs';
import path from 'node:path';
import { parseTranscriptChunk } from '@core/transcript-parser';
import type { AgSource, ConversationMeta, TranscriptLiveTail } from '@core/types';
import { discoverAntigravitySources } from '../paths';
import { readConversationSummariesDb } from './summaries-db';

interface FileCursor {
  offset: number;
  size: number;
  mtimeMs: number;
  conversationId: string;
  source: AgSource;
}

export class AntigravityTaskCollector {
  private cursors = new Map<string, FileCursor>();
  private fallbackTitles = new Map<string, string>();
  private metas = new Map<string, ConversationMeta>();
  private initialScanDone = false;

  async refresh(includeDb = true): Promise<{
    metas: ConversationMeta[];
    tails: TranscriptLiveTail[];
    isInitialScan: boolean;
  }> {
    const sources = discoverAntigravitySources().filter((s) => s.exists);
    const isInitialScan = !this.initialScanDone;

    const freshMetas: ConversationMeta[] = [];
    if (includeDb) {
      for (const src of sources) {
        const dbPath = path.join(src.path, 'conversation_summaries.db');
        if (fs.existsSync(dbPath)) {
          const res = await readConversationSummariesDb(dbPath, src.source);
          for (const r of res.rows) {
            freshMetas.push(r);
            this.metas.set(r.conversationId, r);
          }
        }
      }
    }

    const freshTails: TranscriptLiveTail[] = [];
    for (const src of sources) {
      const brainDir = path.join(src.path, 'brain');
      if (!fs.existsSync(brainDir)) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(brainDir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const conversationId = entry.name;
        const logPath = path.join(
          brainDir,
          conversationId,
          '.system_generated',
          'logs',
          'transcript.jsonl'
        );
        if (!fs.existsSync(logPath)) continue;

        let stat: fs.Stats;
        try {
          stat = fs.statSync(logPath);
        } catch {
          continue;
        }

        const prev = this.cursors.get(logPath);
        if (prev && prev.size === stat.size && prev.mtimeMs === stat.mtimeMs) {
          continue;
        }

        // On initial scan, only inspect recent transcripts (< 2 hours) to keep startup instant
        if (isInitialScan && Date.now() - stat.mtimeMs > 2 * 60 * 60 * 1000) {
          this.cursors.set(logPath, {
            offset: stat.size,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            conversationId,
            source: src.source
          });
          continue;
        }

        const startOffset = prev && stat.size >= prev.offset ? prev.offset : 0;
        const toRead = stat.size - startOffset;
        if (toRead <= 0) continue;

        try {
          const fd = fs.openSync(logPath, 'r');
          const buf = Buffer.allocUnsafe(toRead);
          const bytesRead = fs.readSync(fd, buf, 0, toRead, startOffset);
          fs.closeSync(fd);

          const parsed = parseTranscriptChunk(
            buf.subarray(0, bytesRead),
            conversationId,
            src.source
          );

          if (parsed.fallbackTitle && !this.fallbackTitles.has(conversationId)) {
            this.fallbackTitles.set(conversationId, parsed.fallbackTitle);
          }
          if (parsed.latestTail) {
            freshTails.push(parsed.latestTail);
          }

          this.cursors.set(logPath, {
            offset: startOffset + parsed.consumedBytes,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            conversationId,
            source: src.source
          });
        } catch {
          // ignore concurrent write errors
        }
      }
    }

    this.initialScanDone = true;

    for (const [convId, fallbackTitle] of this.fallbackTitles.entries()) {
      const existing = this.metas.get(convId);
      if (!existing) {
        this.metas.set(convId, {
          conversationId: convId,
          title: fallbackTitle,
          source: 'app',
          status: 'CASCADE_RUN_STATUS_IDLE',
          notFullyIdle: false,
          lastModifiedAt: Date.now()
        });
      } else if (!existing.title) {
        existing.title = fallbackTitle;
      }
    }

    return { metas: freshMetas, tails: freshTails, isInitialScan };
  }

  getConversationMeta(conversationId: string): ConversationMeta | undefined {
    return this.metas.get(conversationId);
  }
}
