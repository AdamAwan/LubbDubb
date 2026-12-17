import type { Config } from '../config/config.js';
import type { SourceReads } from '../sources/reads.js';
import type { Store } from '../store/store.js';
import type { Reading } from '../types.js';
import type { OutcomeModule, OutcomesPage } from '../wire.js';
import type { MirroredTicket } from '../store/tickets.js';
import { drawOutcomes, tracedTickets } from './outline.js';
import { parseResearchRows } from './rows.js';

// → docs/spec/outcomes.md#the-read

/** The project script the Outcomes tab reads. The name is the contract. */
const RESEARCH_SCRIPT = 'research-tree';
const SINCE_MINUTES = 60 * 24 * 365;

interface OutcomesDeps {
  reads: SourceReads;
  store: Store;
  config: Pick<Config, 'issueContainerTypes' | 'supervisor'>;
  now?: () => Date;
}

/** One reading of the script, parsed once. */
interface Kept {
  at: Date;
  reading: Reading;
  parsed: ReturnType<typeof parseResearchRows> | null;
}

/** Reads the `research-tree` script at most once per its `freshMinutes`, one run at a time, and draws the last answer. */
export class OutcomesDesk {
  private last: Kept | null = null;
  private running: Promise<Kept> | null = null;
  private readonly now: () => Date;

  constructor(private readonly deps: OutcomesDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  async page(opts: { fresh?: boolean } = {}): Promise<OutcomesPage> {
    const script = this.deps.reads.library.get(RESEARCH_SCRIPT);
    if (script === null || script.origin !== 'project')
      return empty('missing', `The project lists no \`${RESEARCH_SCRIPT}\` script in its sources.json.`);
    const now = this.now();
    const kept = script.personal ? null : this.last;
    const stale =
      opts.fresh === true || kept === null || now.getTime() - kept.at.getTime() >= script.freshMinutes * 60_000;
    const { at, reading, parsed } = stale ? await this.read(now, !script.personal) : kept;
    if (parsed === null)
      return { ...empty('unknown', reading.detail ?? reading.summary), readAt: at.toISOString(), seen: reading.seen };
    const items = this.deps.store.tickets.listTrackerItems();
    const drawn = drawOutcomes(parsed.nodes, {
      items,
      containerTypes: this.deps.config.issueContainerTypes,
      ...(this.deps.config.supervisor.moduleExtension ? { placed: placer(this.deps.store, items) } : {}),
    });
    return {
      status: 'answered',
      detail: null,
      readAt: at.toISOString(),
      seen: reading.seen,
      dropped: parsed.dropped,
      ...drawn,
    };
  }

  /** The goals the last kept reading traces to an opportunity, and when it was taken; null with none kept. Never runs the script. → docs/spec/outcomes.md#in-insights */
  traced(): { readAt: string; goals: Set<number> } | null {
    const kept = this.last;
    if (kept?.parsed == null) return null;
    return {
      readAt: kept.at.toISOString(),
      goals: tracedTickets(kept.parsed.nodes, this.deps.store.tickets.listTrackerItems()),
    };
  }

  private read(now: Date, keep: boolean): Promise<Kept> {
    this.running ??= this.deps.reads
      .runUnrecorded({ kind: 'script', script: RESEARCH_SCRIPT, args: {}, sinceMinutes: SINCE_MINUTES })
      .then((reading) => {
        const answered = reading.status === 'answered' && reading.rows !== null;
        const kept = { at: now, reading, parsed: answered ? parseResearchRows(reading.rows ?? []) : null };
        this.last = keep ? kept : null;
        return kept;
      })
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }
}

/** Reads the placements `ModuleDesk` recorded, never asks: a ticket's own, else its Feature's, else a goal's. → docs/spec/outcomes.md#in-the-cockpit */
function placer(store: Store, items: readonly MirroredTicket[]): (ticket: number) => OutcomeModule {
  const { modules, features } = store;
  const parentOf = new Map(items.flatMap((t) => (t.parent == null ? [] : [[t.number, t.parent.number] as const])));
  const asFeature = (id: number | null): OutcomeModule => {
    if (id === null) return { known: true, name: null };
    const m = modules.get(id);
    return m === null ? { known: false } : { known: true, name: m.name };
  };
  const seen = new Map<number, OutcomeModule>();
  const place = (ticket: number): OutcomeModule => {
    const own = modules.moduleOf(ticket);
    if (own !== undefined) return asFeature(own.module);
    const ups = [parentOf.get(ticket), features.featureOf(ticket)?.feature ?? undefined];
    for (const up of ups) {
      const held = up === undefined ? undefined : modules.moduleOf(up);
      if (held !== undefined) return asFeature(held.module);
    }
    const goal = ups.every((up) => up === undefined) ? modules.goalModuleOf(ticket) : undefined;
    return goal === undefined ? { known: false } : { known: true, name: goal.module };
  };
  return (ticket) => {
    const held = seen.get(ticket) ?? place(ticket);
    seen.set(ticket, held);
    return held;
  };
}

function empty(status: OutcomesPage['status'], detail: string): OutcomesPage {
  return { status, detail, readAt: null, seen: null, dropped: 0, nodes: [], trees: [], loose: [], gaps: [] };
}
