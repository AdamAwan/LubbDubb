import type { FindingAct, FindingActInput } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/25-insights.md#acting-on-a-finding

export class FindingStore {
  constructor(private readonly ctx: StoreContext) {}

  recordAct(input: FindingActInput): FindingAct {
    const actedAt = this.ctx.now();
    this.ctx
      .prep(`INSERT INTO findings (subject, checks, sentence, action, acted_at) VALUES (?, ?, ?, ?, ?)`)
      .run(input.subject, JSON.stringify(input.checks), input.sentence, input.action, actedAt);
    return { ...input, actedAt };
  }

  /** The latest act on each subject. */
  latestActs(): Map<string, FindingAct> {
    const rows = this.ctx
      .prep(`SELECT subject, checks, sentence, action, acted_at FROM findings ORDER BY acted_at ASC, id ASC`)
      .all() as Row[];
    return new Map(rows.map((row) => [row.subject, hydrate(row)]));
  }
}

interface Row {
  subject: string;
  checks: string;
  sentence: string;
  action: string;
  acted_at: string;
}

function hydrate(row: Row): FindingAct {
  return {
    subject: row.subject,
    checks: JSON.parse(row.checks) as FindingAct['checks'],
    sentence: row.sentence,
    action: row.action,
    actedAt: row.acted_at,
  };
}
