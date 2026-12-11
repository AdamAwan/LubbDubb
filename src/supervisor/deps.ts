import type { LocalQueueDesk } from '../localQueue/desk.js';
import type { Config } from '../config/config.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { Listener } from '../listen/listener.js';
import type { ReadQuestions } from './readQuestions.js';
import type { SourceReads } from '../sources/reads.js';
import type { Store } from '../store/store.js';
import type { MenuItem, ReviewRound } from '../types.js';
import type { AppErrorsPayload } from '../wire.js';
import type { IssueField } from '../sink/actionSink.js';
import type { SupervisorEvents } from './events.js';
import type { SupervisorFeed } from './feed.js';
import type { ShelfAgents } from './shelves.js';
import type { SlotReading } from '../worktree/slots.js';
import type { ProjectSkills } from '../skills/projectSkills.js';

// → docs/spec/02-supervisor.md#tools

export interface MenuReader {
  menuFor(goal: number): MenuItem[];
  roundFor(goal: number): ReviewRound | null;
}

export interface SupervisorDeps {
  store: Store;
  config: Config;
  feed: SupervisorFeed;
  events: SupervisorEvents;
  now: () => Date;
  menu: MenuReader;
  triggerCycle: () => void;
  escalations: EscalationInbox;
  listener: Listener;
  goalView: (goal: number) => unknown;
  agents: ShelfAgents;
  /** The linked app errors, as the Errors tab reads them; what the fleet supervisor reads. */
  appErrors: { read(now: number): Promise<AppErrorsPayload> };
  /** Reads the project's sources for a supervisor, guarded and recorded. → docs/spec/26-source-reads.md */
  reads: SourceReads;
  questions: ReadQuestions;
  /** Whether the tracker can write this part of a ticket, so a change it cannot make is never put to the operator. */
  canSetIssueField: (field: IssueField) => boolean;
  /** The worktree pool as a dispatch would find it now. → docs/spec/02-supervisor.md#the-wake */
  slots: () => Promise<SlotReading>;
  /** The local queue's desk, built after the supervisor and bound in by `buildSystem`. → docs/spec/37-the-local-queue.md */
  localQueue: () => LocalQueueDesk;
  /** The project's skills, its own folders and its declared plugin's. → docs/spec/07-project-knowledge.md#where-a-skill-lives */
  skills: ProjectSkills;
}
