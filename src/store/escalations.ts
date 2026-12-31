import { nanoid } from 'nanoid';
import type { Escalation, EscalationContext, EscalationSpan, Proposal } from '../types.js';
import { labelsById, type StoreContext } from './context.js';
import { RowList, heldRow, type HeldRow, type WithRowid } from './rowList.js';

// → docs/spec/store.md

export class EscalationStore {
  private readonly escalations: RowList<Escalation>;
  private readonly proposals: RowList<Proposal>;

  constructor(private readonly ctx: StoreContext) {
    const newestFirst = <T extends { createdAt: string }>(a: HeldRow<T>, b: HeldRow<T>): boolean =>
      a.value.createdAt > b.value.createdAt || (a.value.createdAt === b.value.createdAt && a.rowid > b.rowid);
    this.escalations = new RowList(ctx.db, {
      all: () =>
        (
          ctx
            .prep(`SELECT rowid, * FROM escalations ORDER BY created_at DESC, rowid DESC`)
            .all() as WithRowid<EscalationRow>[]
        ).map((r) => heldRow(r, rowToEscalation)),
      one: (id) => {
        const row = ctx.prep(`SELECT rowid, * FROM escalations WHERE id=?`).get(id) as
          WithRowid<EscalationRow> | undefined;
        return row === undefined ? undefined : heldRow(row, rowToEscalation);
      },
      before: newestFirst,
    });
    this.proposals = new RowList(ctx.db, {
      all: () =>
        (
          ctx
            .prep(`SELECT rowid, * FROM proposals ORDER BY created_at DESC, rowid DESC`)
            .all() as WithRowid<ProposalRow>[]
        ).map((r) => heldRow(r, rowToProposal)),
      one: (id) => {
        const row = ctx.prep(`SELECT rowid, * FROM proposals WHERE id=?`).get(id) as WithRowid<ProposalRow> | undefined;
        return row === undefined ? undefined : heldRow(row, rowToProposal);
      },
      before: newestFirst,
    });
  }

  createEscalation(input: Omit<Escalation, 'id' | 'status' | 'response' | 'createdAt' | 'answeredAt'>): Escalation {
    const esc: Escalation = {
      id: `esc_${nanoid(10)}`,
      status: 'open',
      response: null,
      createdAt: this.ctx.now(),
      answeredAt: null,
      type: input.type,
      prompt: input.prompt,
      context: input.context,
      agentId: input.agentId,
      taskId: input.taskId,
    };
    this.ctx
      .prep(
        `INSERT INTO escalations (id, type, status, prompt, context, agent_id, task_id, response, created_at, answered_at)
         VALUES (@id, @type, @status, @prompt, @context, @agentId, @taskId, @response, @createdAt, @answeredAt)`,
      )
      .run({ ...esc, context: JSON.stringify(esc.context) });
    this.escalations.changed(esc.id);
    return esc;
  }

  answerEscalation(id: string, response: string): Escalation {
    const existing = this.getEscalation(id);
    if (!existing) throw new Error(`Escalation ${id} not found`);
    const answeredAt = this.ctx.now();
    this.ctx
      .prep(`UPDATE escalations SET status='answered', response=?, answered_at=? WHERE id=?`)
      .run(response, answeredAt, id);
    this.escalations.changed(id);
    return { ...existing, status: 'answered', response, answeredAt };
  }

  dismissEscalation(id: string, context: Record<string, unknown>): Escalation {
    const existing = this.getEscalation(id);
    if (!existing) throw new Error(`Escalation ${id} not found`);
    this.ctx.prep(`UPDATE escalations SET status='dismissed', context=? WHERE id=?`).run(JSON.stringify(context), id);
    this.escalations.changed(id);
    return { ...existing, status: 'dismissed', context };
  }

  restateEscalation(id: string, prompt: string, context: EscalationContext): Escalation {
    const existing = this.getEscalation(id);
    if (!existing) throw new Error(`Escalation ${id} not found`);
    this.ctx.prep(`UPDATE escalations SET prompt=?, context=? WHERE id=?`).run(prompt, JSON.stringify(context), id);
    this.escalations.changed(id);
    return { ...existing, prompt, context };
  }

  /** Moves an open question onto an agent, or off every agent, so that agent's ending no longer dismisses it. */
  reassignEscalation(id: string, agentId: string | null, context: EscalationContext): Escalation {
    const existing = this.getEscalation(id);
    if (!existing) throw new Error(`Escalation ${id} not found`);
    this.ctx.prep(`UPDATE escalations SET agent_id=?, context=? WHERE id=?`).run(agentId, JSON.stringify(context), id);
    this.escalations.changed(id);
    return { ...existing, agentId, context };
  }

  getEscalation(id: string): Escalation | null {
    const row = this.ctx.prep(`SELECT * FROM escalations WHERE id=?`).get(id) as EscalationRow | undefined;
    return row ? rowToEscalation(row) : null;
  }

  escalationLabels(ids: string[]): Map<string, string> {
    return labelsById(this.ctx, 'escalations', ids);
  }

  listEscalations(): Escalation[] {
    return this.escalations.list();
  }

  listOpenEscalations(): Escalation[] {
    const rows = this.ctx
      .prep(`SELECT * FROM escalations WHERE status='open' ORDER BY created_at DESC`)
      .all() as EscalationRow[];
    return rows.map(rowToEscalation);
  }

  /** One agent's escalations, newest first. */
  escalationsOfAgent(agentId: string): Escalation[] {
    const rows = this.ctx
      .prep(`SELECT * FROM escalations WHERE agent_id=? ORDER BY created_at DESC, rowid DESC`)
      .all(agentId) as EscalationRow[];
    return rows.map(rowToEscalation);
  }

  /** The escalations answered at or after `since`, oldest first. */
  listAnsweredEscalationsSince(since: string): Escalation[] {
    const rows = this.ctx
      .prep(`SELECT * FROM escalations WHERE answered_at >= ? ORDER BY answered_at, rowid`)
      .all(since) as EscalationRow[];
    return rows.map(rowToEscalation);
  }

  /** When each answered escalation was answered: two columns, so no prompt or context is read or parsed. */
  answeredEscalationTimes(): { id: string; answeredAt: string }[] {
    const rows = this.ctx.prep(`SELECT id, answered_at FROM escalations WHERE answered_at IS NOT NULL`).all() as {
      id: string;
      answered_at: string;
    }[];
    return rows.map((r) => ({ id: r.id, answeredAt: r.answered_at }));
  }

  listEscalationSpans(): EscalationSpan[] {
    const rows = this.ctx
      .prep(
        `SELECT created_at, answered_at, status,
                json_extract(context, '$.originRef') AS origin_ref,
                json_extract(context, '$.prNumber')  AS pr_number
           FROM escalations`,
      )
      .all() as SpanRow[];
    return rows.map((r) => ({
      createdAt: r.created_at,
      answeredAt: r.answered_at,
      originRef: typeof r.origin_ref === 'string' ? r.origin_ref : null,
      prNumber: typeof r.pr_number === 'number' ? r.pr_number : null,
      open: r.status === 'open',
    }));
  }

  createProposal(input: Omit<Proposal, 'id' | 'status' | 'note' | 'decidedBy' | 'decidedAt' | 'createdAt'>): Proposal {
    const proposal: Proposal = {
      id: `prop_${nanoid(10)}`,
      status: 'pending',
      note: null,
      decidedBy: null,
      decidedAt: null,
      createdAt: this.ctx.now(),
      kind: input.kind,
      ref: input.ref,
      action: input.action,
      escalationId: input.escalationId,
    };
    this.ctx
      .prep(
        `INSERT INTO proposals (id, kind, ref, status, action, note, decided_by, decided_at, escalation_id, created_at)
         VALUES (@id, @kind, @ref, @status, @action, @note, @decidedBy, @decidedAt, @escalationId, @createdAt)`,
      )
      .run({ ...proposal, action: JSON.stringify(proposal.action) });
    this.proposals.changed(proposal.id);
    return proposal;
  }

  decideProposal(
    id: string,
    status: Extract<Proposal['status'], 'accepted' | 'rejected'>,
    note: string | null,
    decidedBy: NonNullable<Proposal['decidedBy']>,
  ): Proposal | null {
    const decidedAt = this.ctx.now();
    const res = this.ctx
      .prep(`UPDATE proposals SET status=?, note=?, decided_by=?, decided_at=? WHERE id=? AND status='pending'`)
      .run(status, note, decidedBy, decidedAt, id);
    this.proposals.changed(id);
    if (res.changes === 0) return null;
    const existing = this.getProposal(id);
    return existing;
  }

  /** Replaces a pending proposal's action, as a goal's supervisor signing its plan off does. */
  setProposalAction(id: string, action: Proposal['action']): void {
    this.ctx.prep(`UPDATE proposals SET action=? WHERE id=? AND status='pending'`).run(JSON.stringify(action), id);
    this.proposals.changed(id);
  }

  withdrawProposal(id: string, note: string): Proposal | null {
    const res = this.ctx
      .prep(`UPDATE proposals SET status='withdrawn', note=?, decided_at=? WHERE id=? AND status='pending'`)
      .run(note, this.ctx.now(), id);
    this.proposals.changed(id);
    if (res.changes === 0) return null;
    return this.getProposal(id);
  }

  getProposal(id: string): Proposal | null {
    const row = this.ctx.prep(`SELECT * FROM proposals WHERE id=?`).get(id) as ProposalRow | undefined;
    return row ? rowToProposal(row) : null;
  }

  listPendingProposals(): Proposal[] {
    const rows = this.ctx
      .prep(`SELECT * FROM proposals WHERE status='pending' ORDER BY created_at DESC, rowid DESC`)
      .all() as ProposalRow[];
    return rows.map(rowToProposal);
  }

  pendingProposalFor(kind: Proposal['kind'], ref: string): Proposal | null {
    const row = this.ctx
      .prep(
        `SELECT * FROM proposals WHERE ref=? AND kind=? AND status='pending' ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(ref, kind) as ProposalRow | undefined;
    return row ? rowToProposal(row) : null;
  }

  pendingProposalForEscalation(escalationId: string): Proposal | null {
    const row = this.ctx
      .prep(
        `SELECT * FROM proposals WHERE escalation_id=? AND status='pending' ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(escalationId) as ProposalRow | undefined;
    return row ? rowToProposal(row) : null;
  }

  /** Accepted plan proposals on a ref, newest first. → docs/spec/planning.md#a-release-is-news */
  acceptedPlanProposals(ref: string): Proposal[] {
    const rows = this.ctx
      .prep(
        `SELECT * FROM proposals WHERE ref=? AND kind='plan' AND status='accepted' AND decided_at IS NOT NULL
         ORDER BY decided_at DESC, rowid DESC`,
      )
      .all(ref) as ProposalRow[];
    return rows.map(rowToProposal);
  }

  /** Whether this card asked the operator to accept or refuse something the harness proposed. */
  hasProposal(escalationId: string): boolean {
    return this.ctx.prep(`SELECT 1 FROM proposals WHERE escalation_id = ? LIMIT 1`).get(escalationId) !== undefined;
  }

  /** Plan proposals the operator rejected, decided at or after `since`, newest first. → docs/spec/insights.md#from-a-declined-plan */
  rejectedPlanProposals(since: string): Proposal[] {
    const rows = this.ctx
      .prep(
        `SELECT * FROM proposals WHERE kind='plan' AND status='rejected' AND decided_at >= ?
         ORDER BY decided_at DESC, rowid DESC`,
      )
      .all(since) as ProposalRow[];
    return rows.map(rowToProposal);
  }

  listProposals(): Proposal[] {
    return this.proposals.list();
  }
}

interface SpanRow {
  created_at: string;
  answered_at: string | null;
  status: string;
  origin_ref: unknown;
  pr_number: unknown;
}

interface EscalationRow {
  id: string;
  type: string;
  status: string;
  prompt: string;
  context: string;
  agent_id: string | null;
  task_id: string | null;
  response: string | null;
  created_at: string;
  answered_at: string | null;
}
interface ProposalRow {
  id: string;
  kind: string;
  ref: string;
  status: string;
  action: string;
  note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  escalation_id: string | null;
  created_at: string;
}

function rowToEscalation(r: EscalationRow): Escalation {
  return {
    id: r.id,
    type: r.type as Escalation['type'],
    status: r.status as Escalation['status'],
    prompt: r.prompt,
    context: JSON.parse(r.context) as EscalationContext,
    agentId: r.agent_id,
    taskId: r.task_id,
    response: r.response,
    createdAt: r.created_at,
    answeredAt: r.answered_at,
  };
}
function rowToProposal(r: ProposalRow): Proposal {
  return {
    id: r.id,
    kind: r.kind as Proposal['kind'],
    ref: r.ref,
    status: r.status as Proposal['status'],
    action: JSON.parse(r.action) as Proposal['action'],
    note: r.note,
    decidedBy: r.decided_by as Proposal['decidedBy'],
    decidedAt: r.decided_at,
    escalationId: r.escalation_id,
    createdAt: r.created_at,
  };
}
