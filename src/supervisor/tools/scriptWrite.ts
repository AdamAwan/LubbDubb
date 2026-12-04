import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { SCRIPT_NAME, scriptArgSchema } from '../../sources/library.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/26-source-reads.md#scripts

const CODE_MAX = 64 * 1024;

const schema = z.object({
  name: z.string().regex(SCRIPT_NAME).max(64).describe('Kebab-case; how every supervisor names it.'),
  description: z.string().trim().min(1).max(500).describe('What it answers, for the supervisor choosing it.'),
  kind: z
    .enum(['check', 'lookup'])
    .describe(
      'check: prints { callId, verdict, seen, summary, rows }. lookup: prints { callId, seen, summary, rows }.',
    ),
  args: z.array(scriptArgSchema).max(10).describe('Each argument it reads, as LUBBDUBB_ARG_<NAME>.'),
  personal: z.boolean().describe('True when it may return a person’s details: a lookup only, its rows never kept.'),
  freshMinutes: z.number().int().min(0).max(1440).describe('How long an answer may be reused; 0 never.'),
  code: z
    .string()
    .min(1)
    .max(CODE_MAX)
    .describe(
      'A Node ES module, run with node in the repository. It reads its arguments from LUBBDUBB_ARG_<NAME>, the ' +
        'period from LUBBDUBB_SINCE and LUBBDUBB_UNTIL, echoes LUBBDUBB_CALL_ID as "callId", prints one JSON ' +
        'object and exits 0, within 30 seconds. "seen" says how much it looked at: 0 is unknown.',
    ),
  reason: reasonField,
});

export const scriptWrite: SupervisorToolFactory = (ctx) => ({
  description:
    'Save a script to this harness’s library, for what one query cannot say. Every supervisor here may then run ' +
    'it with read_try or a standing read; it runs only through those, and every run is recorded. Try it with ' +
    'read_try before relying on it.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'script_write', schema, args);
    if (!parsed.ok) return parsed.result;
    const draft = parsed.value;
    const { deps, caller } = ctx;
    const library = deps.reads.library;
    if (library.isProject(draft.name))
      return refuse(ctx, 'script_write', `${draft.name} is the project's script; a local one may not take its name`);
    if (draft.personal && draft.kind !== 'lookup') return refuse(ctx, 'script_write', 'a personal script is a lookup');
    const names = draft.args.map((a) => a.name);
    if (new Set(names).size !== names.length) return refuse(ctx, 'script_write', 'an argument is named twice');
    const script = library.write({ ...draft, author: caller.goal }, deps.now().toISOString());
    feedRow(ctx, 'decided', `script_write ${draft.name} (${draft.kind}): ${draft.description} — ${draft.reason}`);
    return done({ script: script.name, kind: script.kind, path: script.path });
  },
});
