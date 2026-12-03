// → docs/spec/06-feed.md#the-trace

/** Who acted at a step of the trace: a rule, a goal's supervisor, the executor or the worker. */
export type TraceActor = 'rules' | 'supervisor' | 'executor' | 'worker';

/** How a step stands: it happened, it is still to come, it was refused or dropped, or it is only context. */
export type TraceTone = 'done' | 'waiting' | 'refused' | 'context';

export interface TraceStep {
  actor: TraceActor;
  /** Null where the step's time is not recorded. */
  at: string | null;
  title: string;
  detail: string | null;
  /** The supervisor's own words, where the step is its decision. */
  said: string | null;
  tone: TraceTone;
}

/** `GET /api/trace?of=<task:id|decision:id|pick:id>`: why a worker, a decision or a pick happened. */
export interface TracePayload {
  of: string;
  goal: number | null;
  taskId: string | null;
  decisionId: string | null;
  pickId: number | null;
  steps: TraceStep[];
}
