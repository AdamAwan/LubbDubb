import { z } from 'zod';
import type { McpTool, ToolCallResult } from '../../mcp/protocol.js';
import { toolError, toolJson } from '../../mcp/protocol.js';
import type { FeedKind } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import type { FeatureToolName } from '../feature/featureTools.js';
import type { FleetToolName } from '../fleetTools.js';
import type { EnvironmentToolName } from '../environmentTools.js';
import type { ModuleToolName } from '../module/moduleTools.js';
import type { SupervisorToolName } from '../tools.js';

type ToolName = SupervisorToolName | FleetToolName | FeatureToolName | ModuleToolName | EnvironmentToolName;

// → docs/spec/02-supervisor.md#tools

export interface SupervisorCaller {
  goal: number;
  wakeId: string;
}

export interface SupervisorToolContext {
  deps: SupervisorDeps;
  caller: SupervisorCaller;
}

export type SupervisorToolFactory = (ctx: SupervisorToolContext) => Omit<McpTool, 'name'>;

export const reasonField = z
  .string()
  .trim()
  .min(1)
  .describe('Required. One line, written for the operator, saying why. It is what the feed shows for this call.');

export function feedRow(ctx: SupervisorToolContext, kind: FeedKind, text: string): void {
  ctx.deps.feed.append({ goal: ctx.caller.goal, wakeId: ctx.caller.wakeId, kind, text });
}

export function refuse(ctx: SupervisorToolContext, tool: ToolName, why: string): ToolCallResult {
  feedRow(ctx, 'refused', `${tool}: ${why}`);
  return toolError(`${tool} refused: ${why}`);
}

export function done(payload: unknown): ToolCallResult {
  return toolJson(payload);
}

function issueText(issue: z.core.$ZodIssue): string {
  const field = issue.path.join('.') || 'arguments';
  if (issue.code === 'invalid_type' && /received undefined/.test(issue.message)) return `${field} is missing`;
  return `${field}: ${issue.message}`;
}

export function parseArgs<T extends z.ZodType>(
  ctx: SupervisorToolContext,
  tool: ToolName,
  schema: T,
  args: Record<string, unknown>,
): { ok: true; value: z.output<T> } | { ok: false; result: ToolCallResult } {
  const parsed = schema.safeParse(args);
  if (parsed.success) return { ok: true, value: parsed.data };
  const why = parsed.error.issues.map(issueText).join('; ');
  return { ok: false, result: refuse(ctx, tool, `${why}. Call ${tool} again with every required field`) };
}
