import type { ConfigField } from './configFields.js';

export const DEPLOYMENT_FIELDS: readonly ConfigField[] = [
  {
    path: 'repoRoot',
    type: 'string',
    access: 'advanced',
    env: 'LUBBDUBB_REPO_ROOT',
    why: 'The git repository worktrees are cut from.',
  },
  {
    path: 'defaultBranch',
    type: 'string',
    access: 'advanced',
    why: 'The integration branch. Not auto-detected.',
  },
  { path: 'worktreeRoot', type: 'string', access: 'advanced', why: 'Root for the pool of worktree slot directories.' },
  {
    path: 'prewarmWorktrees',
    type: 'boolean',
    access: 'advanced',
    why: 'Ready one pool slot between cycles, so a dispatch finds it already wiped and checked out instead of paying for that on the serial executor loop. Off means every dispatch prepares its own slot.',
  },
  { path: 'deskRoot', type: 'string', access: 'advanced', why: 'Scratch root for desk agents.' },
  { path: 'attachmentRoot', type: 'string', access: 'advanced', why: 'Where brief attachments are written.' },
  { path: 'validationRoot', type: 'string', access: 'advanced', why: 'Where validation resources are written.' },
  {
    path: 'localRunRoot',
    type: 'string',
    access: 'advanced',
    why: 'The local run’s own checkout. Must not be under worktreeRoot — the pool would claim it as a slot.',
  },
  {
    path: 'discussionsDir',
    type: 'string',
    access: 'advanced',
    why: 'The folder discussion files are kept in, one per story or feature — may be inside an Obsidian vault. Unset turns discussions off.',
  },
  {
    path: 'inboxTeams.mcpConfig',
    type: 'string',
    access: 'fileOnly',
    why: 'An MCP config file naming the Teams MCP server the inbox reads chats through. Unset leaves Teams off.',
  },
  {
    path: 'inboxTeams.readTools',
    type: 'stringList',
    access: 'fileOnly',
    why: 'The Teams server’s reading tools the scan may call, as mcp__<server>__<tool>. Every other tool is refused, so the scan can never post.',
  },
  {
    path: 'inboxTeams.chats',
    type: 'stringList',
    access: 'advanced',
    why: 'The Teams chats and channels the inbox reads, by name.',
  },
  {
    path: 'inboxTeams.everyMinutes',
    type: 'number',
    access: 'advanced',
    why: 'How often the Teams chats are read for the inbox. Default 30.',
  },
  { path: 'promptTemplatesDir', type: 'string', access: 'advanced', why: 'Where prompt-book overrides are read from.' },
  {
    path: 'extensions',
    type: 'stringList',
    access: 'fileOnly',
    why: 'Project code the harness loads at boot to fill its extension slots. Each entry is a module that runs inside the harness.',
  },
  {
    path: 'docsFolderPrefix',
    type: 'json',
    access: 'advanced',
    why: 'Path prefixes an agent’s artifacts may be read from.',
  },
  {
    path: 'dbPath',
    type: 'string',
    access: 'advanced',
    env: 'LUBBDUBB_DB',
    why: 'SQLite file.',
  },

  { path: 'port', type: 'number', access: 'advanced', env: 'PORT', why: 'HTTP/WS port.' },
  {
    path: 'host',
    type: 'string',
    access: 'advanced',
    env: 'LUBBDUBB_HOST',
    why: 'Bind address. Anything off-loopback requires auth.enabled.',
  },
  {
    path: 'auth.enabled',
    type: 'boolean',
    access: 'advanced',
    why: 'Require a bearer token on /api/* and /ws.',
  },
  {
    path: 'auth.tokenFile',
    type: 'string',
    access: 'advanced',
    why: 'Where a minted token is persisted. Ignored when LUBBDUBB_TOKEN is set.',
  },
];
