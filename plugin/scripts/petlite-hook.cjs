#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

function getDataDir() {
  if (process.env.AGY_PET_DATA_DIR) return process.env.AGY_PET_DATA_DIR;
  if (process.env.AGPET_LITE_DATA_DIR) return process.env.AGPET_LITE_DATA_DIR;
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'agy-pet');
  }
  return path.join(os.homedir(), '.local', 'share', 'agy-pet');
}

function readInstallMeta() {
  const candidates = [
    path.join(__dirname, '..', 'install.json'),
    path.join(getDataDir(), 'install.json')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const raw = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
        if (raw && typeof raw === 'object') return raw;
      }
    } catch {
      // ignore
    }
  }
  return {};
}

function getTaskName() {
  const meta = readInstallMeta();
  return process.env.AGY_PET_TASK_NAME || meta.taskName || 'AgyPetWatcher';
}

function inferSource(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return 'app';
  const norm = transcriptPath.replace(/\\/g, '/').toLowerCase();
  if (norm.includes('/antigravity-cli/')) return 'cli';
  if (norm.includes('/antigravity-ide/')) return 'ide';
  if (norm.includes('/antigravity/')) return 'app';
  return 'app';
}

function classifyTool(toolName) {
  const name = String(toolName || '').trim();
  if (/^(write_to_file|write_file|edit_file|replace_file_content|multi_replace_file_content|mcp_agy-fast_fast_apply_edits)$/i.test(name)) {
    return 'write';
  }
  if (/^(run_command|manage_task|schedule|mcp_agy-fast_fast_run_checks)$/i.test(name)) {
    return 'command';
  }
  if (/^(view_file|read_file|list_dir|find_by_name|grep_search|search_web|read_url_content|read_resource|list_resources|mcp_agy-fast_fast_batch_search|mcp_agy-fast_fast_read_slices|mcp_agy-fast_fast_quick_outline)$/i.test(name)) {
    return 'read';
  }
  if (/^browser_/i.test(name)) return 'browse';
  if (/^(invoke_subagent|define_subagent|send_message|manage_subagents|swarm|run_workflow)$/i.test(name)) {
    return 'agent';
  }
  if (/^(ask_question|ask_permission)$/i.test(name)) return 'ask';
  return 'other';
}

function extractBrief(args) {
  if (!args || typeof args !== 'object') return undefined;
  for (const key of ['toolSummary', 'CommandLine', 'query', 'TargetFile', 'Path', 'AbsolutePath', 'Url']) {
    const val = args[key];
    if (typeof val === 'string' && val.trim()) {
      const clean = val.trim().replace(/\s+/g, ' ');
      return clean.length > 60 ? `${clean.slice(0, 60)}…` : clean;
    }
  }
  return undefined;
}

function readBridge() {
  try {
    const p = path.join(getDataDir(), 'bridge.json');
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!raw || !raw.port || !raw.token) return null;
    return raw;
  } catch {
    return null;
  }
}

function appendSpool(event) {
  try {
    const dir = getDataDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'spool.jsonl'), `${JSON.stringify(event)}\n`, 'utf8');
  } catch {
    // ignore
  }
}

function tryAutoLaunchOnSessionStart() {
  try {
    const dir = getDataDir();
    fs.mkdirSync(dir, { recursive: true });
    const stampPath = path.join(dir, '.last-autolaunch');
    const now = Date.now();
    if (fs.existsSync(stampPath)) {
      const prev = Number(fs.readFileSync(stampPath, 'utf8').trim()) || 0;
      if (now - prev < 30_000) return;
    }
    fs.writeFileSync(stampPath, String(now), 'utf8');

    const child = spawn('schtasks.exe', ['/run', '/tn', getTaskName()], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
  } catch {
    // ignore
  }
}

function postEvent(bridge, event) {
  return new Promise((resolve) => {
    const body = Buffer.from(JSON.stringify(event), 'utf8');
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(bridge.port),
        path: '/v1/events',
        method: 'POST',
        timeout: 450,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': body.length,
          'X-Agpet-Token': String(bridge.token)
        }
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode >= 200 && res.statusCode < 300));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
    req.end(body);
  });
}

async function main() {
  const kind = process.argv[2] || 'PreInvocation';
  let stdinText = '';
  try {
    stdinText = fs.readFileSync(0, 'utf8');
  } catch {
    stdinText = '';
  }

  let payload = {};
  if (stdinText && stdinText.trim()) {
    try {
      payload = JSON.parse(stdinText);
    } catch {
      payload = {};
    }
  }

  const conversationId = String(payload.conversationId || 'unknown');
  const workspace =
    Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]
      ? String(payload.workspacePaths[0])
      : typeof payload.cwd === 'string'
        ? payload.cwd
        : undefined;

  const event = {
    kind,
    conversationId,
    source: inferSource(payload.transcriptPath),
    model: typeof payload.modelName === 'string' ? payload.modelName : undefined,
    workspace,
    ts: Date.now()
  };

  if (payload.toolCall && typeof payload.toolCall === 'object' && payload.toolCall.name) {
    event.tool = {
      name: String(payload.toolCall.name),
      category: classifyTool(payload.toolCall.name),
      brief: extractBrief(payload.toolCall.args)
    };
  }
  if (typeof payload.error === 'string' && payload.error.trim()) {
    event.error = payload.error.trim().slice(0, 160);
  }
  if (kind === 'Stop') {
    event.stop = {
      reason: String(payload.terminationReason || 'NO_TOOL_CALL'),
      // Protojson omits default `false` booleans, so only an explicit `true` means all background tasks are done
      fullyIdle: payload.fullyIdle === true
    };
  }

  const bridge = readBridge();
  let sent = false;
  if (bridge) {
    sent = await postEvent(bridge, event);
  }
  if (!sent) {
    appendSpool(event);
    if (kind === 'SessionStart') {
      tryAutoLaunchOnSessionStart();
    }
  }

  process.stdout.write('{}\n');
}

main()
  .catch(() => {
    process.stdout.write('{}\n');
  })
  .finally(() => {
    process.exit(0);
  });
