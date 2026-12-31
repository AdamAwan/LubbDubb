import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import Database from 'better-sqlite3';
import { defaultSpawner, type Spawner, type StreamChild } from '../src/agents/streamJsonSession.js';
import { loadConfig } from '../src/config/config.js';
import { supervisorMark } from '../src/escalation/context.js';
import { buildSystem, type System } from '../src/system/system.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { FeedRow } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';

// A real supervisor on a fake world: the real brain (a headless `claude` per wake, through the real
// supervisor channel), the fake tracker, and workers faked at the streamSpawner seam. It never touches
// the repository's `.lubbdubb/` or a real tracker: everything lives in a temp directory it removes.
// → docs/spec/development.md#the-supervisor-walk-and-smoke

const { values: flags } = parseArgs({
  options: {
    model: { type: 'string', default: 'haiku' },
    cycles: { type: 'string', default: '6' },
    effort: { type: 'string', default: 'low' },
  },
});
const CYCLES = Number(flags.cycles);
const WORKER_MS = 300;
const SETTLE_LIMIT_MS = 5 * 60_000;

const CLEAR = 101;
const VAGUE = 102;

const WORLD = [
  {
    number: CLEAR,
    title: 'CSV export drops the last column',
    body:
      'Exporting accounts to CSV loses the final column ("region"): the header has it but every row stops one ' +
      'field short. Expected: each row has as many fields as the header. Repro: export any account list with ' +
      'more than one region set. Acceptance: a 3-account export opens in Excel with the region column filled.',
  },
  { number: VAGUE, title: 'Make exports better', body: 'People keep complaining about exports. Please improve them.' },
];

class FakeWorker extends EventEmitter implements StreamChild {
  private readonly out = new EventEmitter();
  stdout = { on: (ev: string, cb: (d: string) => void) => this.out.on(ev, cb) } as unknown as NodeJS.ReadableStream;
  stderr = null;
  stdin = { write: () => true, end: () => {} } as unknown as NodeJS.WritableStream;
  constructor(readonly pid: number) {
    super();
  }
  override on(event: 'exit', cb: (code: number | null) => void): this {
    return super.on(event, cb);
  }
  kill(): void {
    this.emit('exit', 0);
  }
}

function say(line: string): void {
  console.log(line);
}

/** What a worker of each rule would report through its tools, then a clean end. */
async function work(system: System, worker: FakeWorker): Promise<void> {
  const agent = system.store.agents.listAgents().find((a) => a.pid === worker.pid);
  const task = agent ? system.store.tasks.getTask(agent.taskId) : null;
  const session = agent ? system.mcp.session(agent.id) : null;
  if (agent && task && session) {
    const goal = Number(/^issue:(\d+)/.exec(task.originRef ?? '')?.[1]);
    const calls = workerCalls(system, task.rule ?? '', goal);
    for (const [tool, args] of calls) {
      const answer = await session.call(tool, args);
      say(`      worker ${task.rule} #${goal} → ${tool}${answer.isError ? ' (refused)' : ''}`);
    }
    if (task.rule === 'plan-part')
      system.connector.inject({ kind: 'new_pr', number: 500 + goal, title: task.title, branch: `issue/${goal}/whole` });
  }
  worker.emit('exit', 0);
}

function workerCalls(system: System, rule: string, goal: number): [string, Record<string, unknown>][] {
  if (rule === 'issue-appraisal')
    return goal === VAGUE
      ? [
          [
            'appraise_issue',
            {
              status: 'unclear',
              summary: 'The ticket says exports are bad but not which export, what is wrong, or what better means.',
              missing: ['Which export is this about?', 'What goes wrong today?', 'What would "better" look like?'],
            },
          ],
        ]
      : [['appraise_issue', { status: 'workable', summary: 'Every CSV row must carry the region column.' }]];
  if (rule === 'issue-plan')
    return [
      [
        'plan_submit',
        {
          purpose: 'Every exported row carries every column.',
          reason: 'one change',
          parts: [{ slug: 'whole', title: 'Write the last column', scope: 'src/export' }],
        },
      ],
    ];
  if (rule === 'supervisor-run') {
    const plan = system.store.supervisor.newestProofPlan(goal);
    return (plan?.items ?? [{ id: 'reading' }]).map((item) => [
      'evidence_record',
      {
        item: item.id,
        verdict: 'pass',
        seen: 2,
        summary: 'two exports ran with every column',
        detail: 'rows: 3/3 fields',
      },
    ]);
  }
  return [];
}

/** The operator's part, done promptly: plans approved, proof plans accepted, a merge once CI is green. */
async function operate(system: System, cycle: number): Promise<void> {
  for (const proposal of system.store.escalations.listPendingProposals())
    if (proposal.kind === 'plan') {
      await system.proposals.accept(proposal.id, 'approved by the smoke operator');
      say(`  [operator] approved the plan ${proposal.ref}`);
    }
  for (const card of system.store.escalations.listOpenEscalations()) {
    const mark = supervisorMark(card.context);
    if (mark?.kind !== 'proof_plan') continue;
    system.escalations.answer(card.id, 'Accept');
    say(`  [operator] accepted the proof plan for #${mark.goal}`);
  }
  const world = system.store.world.getWorldBaseline();
  for (const pr of world?.pullRequests ?? [])
    if (cycle % 2 === 0) {
      system.connector.inject({ kind: 'ci_passed', prNumber: pr.number });
      system.connector.inject({
        kind: 'pr_closed',
        prNumber: pr.number,
        merged: true,
        mergeCommitSha: `sha${pr.number}`,
      });
      say(`  [world] PR #${pr.number} merged`);
    }
}

class FeedPrinter {
  private last = 0;
  readonly rows: FeedRow[] = [];
  constructor(private readonly system: System) {}
  flush(): void {
    const fresh = this.system.store.supervisor
      .listFeed({ limit: 200 })
      .filter((r) => r.id > this.last)
      .reverse();
    for (const row of fresh) {
      this.last = row.id;
      this.rows.push(row);
      say(`  ${row.at.slice(11, 19)} #${row.goal ?? '-'} ${row.kind.padEnd(7)} ${row.text}`);
    }
  }
}

function build(dir: string, workers: FakeWorker[]): System {
  const spawner: Spawner = () => {
    const worker = new FakeWorker(9000 + workers.length);
    workers.push(worker);
    return worker;
  };
  const config = loadConfig({
    decider: 'supervisor',
    dbPath: join(dir, 'smoke.sqlite'),
    repoRoot: dir,
    integrations: { sourceControl: 'fake', issues: 'fake', pool: 'fake' },
    selfUpdate: { enabled: false } as never,
    labelPrefix: '',

    heartbeatIntervalMs: 999_999,
  });
  config.supervisor = { ...config.supervisor, model: flags.model!, effort: flags.effort! };
  return buildSystem(config, {
    streamSpawner: spawner,
    supervisorSpawner: defaultSpawner,
    worktrees: new FakeWorktreeManager(join(dir, 'worktrees')),
    gitObserver: new FakeGitObserver(),
    errorMirror: () => {},
  });
}

async function settle(system: System, workers: FakeWorker[], feed: FeedPrinter): Promise<void> {
  const started = Date.now();
  let seen = 0;
  for (;;) {
    while (seen < workers.length) void work(system, workers[seen++]!);
    feed.flush();
    const busy =
      system.store.supervisor.list().some((s) => s.status === 'waking') ||
      system.store.agents.listAgentsByStatus('starting', 'running').length > 0;
    if (!busy || Date.now() - started > SETTLE_LIMIT_MS) break;
    await new Promise((r) => setTimeout(r, WORKER_MS));
  }
  await system.supervisor.desk.settled();
  feed.flush();
}

function summary(dbPath: string, rows: readonly FeedRow[], errors: string[]): void {
  const db = new Database(dbPath, { readonly: true });
  const wakes = db
    .prepare(
      `SELECT goal, outcome, cost_usd AS cost,
         (julianday(ended_at) - julianday(started_at)) * 86400 AS secs FROM supervisor_wakes`,
    )
    .all() as { goal: number; outcome: string | null; cost: number | null; secs: number | null }[];
  db.close();
  const count = (kind: string) => rows.filter((r) => r.kind === kind).length;
  const cost = wakes.reduce((sum, w) => sum + (w.cost ?? 0), 0);
  const longest = Math.max(0, ...wakes.map((w) => w.secs ?? 0));
  say('\n== Summary');
  say(
    `  wakes: ${wakes.length} (${wakes.filter((w) => w.outcome === 'ok').length} ok), longest ${longest.toFixed(0)}s`,
  );
  say(
    `  picks and runs: ${count('action')}, cards and conversations: ${count('asked')}, decisions: ${count('decided')}`,
  );
  say(`  reads: ${count('read')}, refusals: ${count('refused')}, failed wakes: ${count('error')}`);
  say(`  cost: $${cost.toFixed(4)}`);
  say(`  error log: ${errors.length === 0 ? 'empty' : errors.join(' | ')}`);
}

async function main(): Promise<void> {
  const home = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-supervisor-smoke-'));
  process.chdir(dir);
  const workers: FakeWorker[] = [];
  const system = build(dir, workers);
  const feed = new FeedPrinter(system);
  try {
    if (!(await system.supervisor.channel.listen())) throw new Error('the supervisor channel did not listen');
    say(`Supervisor smoke: model ${flags.model}, ${CYCLES} cycles, in ${dir}`);
    for (const issue of WORLD) system.connector.inject({ kind: 'new_issue', ...issue });
    for (let cycle = 1; cycle <= CYCLES; cycle++) {
      say(`\n== Cycle ${cycle}`);
      await system.harness.runCycle('manual');
      await settle(system, workers, feed);
      await operate(system, cycle);
    }
    summary(
      join(dir, 'smoke.sqlite'),
      feed.rows,
      system.store.errors.listErrors(20).map((e) => e.message),
    );
  } finally {
    system.localCycles.stop();
    system.supervisor.desk.stop();
    await system.supervisor.channel.close();
    system.store.close();
    process.chdir(home);
    rmSync(dir, { recursive: true, force: true });
  }
}

await main();
