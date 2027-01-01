import type { AgSource, TranscriptLiveTail } from './types';

export interface ParsedTranscriptChunk {
  fallbackTitle?: string;
  latestTail?: TranscriptLiveTail;
  consumedBytes: number;
}

function cleanUserPromptToTitle(content: string): string | undefined {
  const cleaned = content
    .replace(/<USER_REQUEST>/gi, '')
    .replace(/<\/USER_REQUEST>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > 36 ? cleaned.slice(0, 36) + '…' : cleaned;
}

function extractBriefFromArgs(args: unknown): string | undefined {
  if (!args || typeof args !== 'object') return undefined;
  const a = args as Record<string, unknown>;
  for (const key of ['toolSummary', 'CommandLine', 'query', 'TargetFile', 'Path', 'AbsolutePath', 'Url']) {
    const v = a[key];
    if (typeof v === 'string' && v.trim()) {
      const clean = v.trim().replace(/\s+/g, ' ');
      return clean.length > 60 ? clean.slice(0, 60) + '…' : clean;
    }
  }
  return undefined;
}

export function parseTranscriptChunk(
  buffer: Buffer,
  conversationId: string,
  source: AgSource
): ParsedTranscriptChunk {
  const lastNewline = buffer.lastIndexOf(0x0a);
  if (lastNewline < 0) {
    return { consumedBytes: 0 };
  }

  const completeSlice = buffer.subarray(0, lastNewline + 1).toString('utf8');
  const lines = completeSlice.split(/\r?\n/);
  let fallbackTitle: string | undefined;
  let latestTail: TranscriptLiveTail | undefined;
  let lastToolInChunk: { toolName: string; toolBrief?: string } | undefined;
  let hasRunningBackgroundStep = false;
  let fallbackStepIdx = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      continue;
    }

    const stepType = typeof obj.type === 'string' ? obj.type : '';
    const status = typeof obj.status === 'string' ? obj.status : '';
    const stepIndex =
      typeof obj.step_index === 'number' && Number.isFinite(obj.step_index)
        ? obj.step_index
        : fallbackStepIdx++;
    const createdAt =
      typeof obj.created_at === 'string' && !Number.isNaN(Date.parse(obj.created_at))
        ? Date.parse(obj.created_at)
        : Date.now();

    if (!fallbackTitle && stepType === 'USER_INPUT' && typeof obj.content === 'string') {
      fallbackTitle = cleanUserPromptToTitle(obj.content);
    }

    if (
      stepType === 'USER_INPUT' ||
      stepType === 'PLANNER_RESPONSE' ||
      stepType === 'GENERIC' ||
      stepType === 'ERROR_MESSAGE'
    ) {
      const rawTools = Array.isArray(obj.tool_calls) ? obj.tool_calls : [];
      const META_TOOLS = new Set(['update_focus', 'update_steps']);
      const validTools = rawTools.filter(
        (t): t is { name: string; args?: unknown } =>
          Boolean(t && typeof t === 'object' && typeof (t as { name?: unknown }).name === 'string')
      );
      const pickedTool =
        validTools.find((t) => !META_TOOLS.has(t.name.trim().toLowerCase())) ?? validTools[0];
      const toolName = pickedTool ? pickedTool.name : undefined;
      const toolBrief = pickedTool ? extractBriefFromArgs(pickedTool.args) : undefined;
      const errText =
        typeof obj.error === 'string' && obj.error.trim()
          ? obj.error.trim().slice(0, 140)
          : undefined;

      if (stepType === 'USER_INPUT') {
        lastToolInChunk = undefined;
        hasRunningBackgroundStep = false;
      } else if (stepType === 'PLANNER_RESPONSE' && toolName) {
        lastToolInChunk = { toolName, toolBrief };
        const hasBgTool = validTools.some((t) =>
          /^(schedule|invoke_subagent|run_workflow)$/i.test(t.name.trim())
        );
        if (hasBgTool) {
          hasRunningBackgroundStep = true;
        }
      } else if (
        stepType === 'ERROR_MESSAGE' ||
        (stepType === 'PLANNER_RESPONSE' && !toolName)
      ) {
        lastToolInChunk = undefined;
      } else if (stepType === 'GENERIC' && status === 'RUNNING') {
        hasRunningBackgroundStep = true;
      }

      const effectiveToolName =
        stepType === 'GENERIC' && !toolName ? lastToolInChunk?.toolName : toolName;
      const effectiveToolBrief =
        stepType === 'GENERIC' && !toolName ? lastToolInChunk?.toolBrief : toolBrief;

      latestTail = {
        conversationId,
        source,
        stepIndex,
        stepType,
        status,
        model: typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : undefined,
        toolName: effectiveToolName,
        toolBrief: effectiveToolBrief,
        hasRunningBackgroundStep,
        error: errText,
        ts: createdAt
      };
    }
  }

  return {
    fallbackTitle,
    latestTail,
    consumedBytes: lastNewline + 1
  };
}
