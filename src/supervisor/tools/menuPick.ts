import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import type { MenuItem } from '../../types.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';
import { pickRoomRefusal } from './picks.js';

// → docs/spec/03-moves.md#picking

const schema = z.object({
  key: z.string().trim().min(1).describe('The key of a move on your goal’s menu now, as goal_read lists it.'),
  note: z
    .string()
    .optional()
    .describe(
      'Guidance for the worker the move dispatches, appended to its prompt under a heading naming it as yours.',
    ),
  reason: reasonField,
});

export const menuPick: SupervisorToolFactory = (ctx) => ({
  description:
    'Choose a move the harness offers for your goal. It stands until it is executed, rejected, skipped or leaves ' +
    'the menu, and you are told which.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'menu_pick', schema, args);
    if (!parsed.ok) return parsed.result;
    const { key, note, reason } = parsed.value;
    const { goal } = ctx.caller;
    const { store } = ctx.deps;
    const menu = ctx.deps.menu.menuFor(goal);
    const item = menu.find((m) => m.key === key);
    if (item === undefined) return refuse(ctx, 'menu_pick', notOffered(goal, key, menu));
    if (store.supervisor.pendingPicks(goal).some((p) => p.key === key))
      return refuse(ctx, 'menu_pick', `${key} is already chosen and waiting`);
    const full = pickRoomRefusal(ctx);
    if (full !== null) return refuse(ctx, 'menu_pick', full);
    const kept = note !== undefined && note.trim() !== '' ? note.trim() : null;
    const pick = store.supervisor.addPick({ goal, key, action: null, note: kept, reason, wakeId: ctx.caller.wakeId });
    feedRow(ctx, 'action', `${item.summary} — ${reason}`);
    ctx.deps.triggerCycle();
    return done({ picked: pick.id, key, summary: item.summary });
  },
});

function notOffered(goal: number, key: string, menu: readonly MenuItem[]): string {
  if (menu.length === 0) return `${key} is not on the menu for #${goal}; nothing is offered now`;
  return `${key} is not on the menu for #${goal}. Offered now: ${menu.map((m) => m.key).join(', ')}`;
}
