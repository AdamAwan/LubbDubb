import type { Config } from '../config/config.js';
import type { SourceReads } from '../sources/reads.js';
import type { Store } from '../store/store.js';
import type { Reading } from '../types.js';
import type { OutcomesPage } from '../wire.js';
import { drawOutcomes } from './outline.js';
import { parseResearchRows } from './rows.js';

// → docs/spec/outcomes.md#the-read

/** The project script the Outcomes tab reads. The name is the contract. */
const RESEARCH_SCRIPT = 'research-tree';
const SINCE_MINUTES = 60 * 24 * 365;

interface OutcomesDeps {
  reads: SourceReads;
  store: Store;
  config: Pick<Config, 'issueContainerTypes'>;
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
    const drawn = drawOutcomes(parsed.nodes, {
      items: this.deps.store.tickets.listTrackerItems(),
      containerTypes: this.deps.config.issueContainerTypes,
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

function empty(status: OutcomesPage['status'], detail: string): OutcomesPage {
  return { status, detail, readAt: null, seen: null, dropped: 0, nodes: [], trees: [], loose: [], gaps: [] };
}
