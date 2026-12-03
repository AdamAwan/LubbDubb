import { validateModelArgs } from '../agents/agentProtocol.js';

// → docs/spec/16-inbox.md#sorting-a-drop

export interface InboxPolicy {
  model: string;
  effort: string;
}

export const DEFAULT_INBOX: InboxPolicy = {
  model: 'sonnet',
  effort: 'low',
};

/** → docs/spec/16-inbox.md#teams */
export interface InboxTeamsConfig {
  /** An MCP config file (`{ "mcpServers": … }`) naming the Teams server; relative to repoRoot. */
  mcpConfig?: string;
  /** The Teams server's tools the scan may call — reading ones only. */
  readTools?: string[];
  /** The chats and channels to read, by name. */
  chats?: string[];
  everyMinutes?: number;
  /** The scan's model; default sonnet. */
  model?: string;
  /** The scan's effort; default low, empty for no `--effort`. */
  effort?: string;
}

export function validateInboxPolicy(policy: InboxPolicy): void {
  validateModelArgs('inbox', policy);
}
