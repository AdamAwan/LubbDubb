import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ErrorRecorder } from '../errorLog.js';
import type { SupervisorDeps } from '../supervisor/deps.js';
import type { SupervisorCaller } from '../supervisor/tools/context.js';
import { toolsFor } from '../supervisor/tools.js';
import {
  handleRequest,
  toolError,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type ToolCallResult,
} from './protocol.js';
import { MCP_SERVER_ID } from './names.js';
import { BRIDGE_PATH } from './server.js';
import { SocketChannel } from './socketChannel.js';

// → docs/spec/02-supervisor.md#tools

interface SupervisorChannelOptions {
  socketPath: string;
  configDir: string;
  deps: () => SupervisorDeps;
  errors?: ErrorRecorder;
}

export type SupervisorCredential =
  { token: string; configPath: string; why: null } | { token: string; configPath: null; why: string };

export class SupervisorChannel {
  private readonly channel: SocketChannel;
  private readonly callers = new Map<string, SupervisorCaller>();
  private listening = false;

  constructor(private readonly opts: SupervisorChannelOptions) {
    this.channel = new SocketChannel({
      socketPath: opts.socketPath,
      label: 'Supervisor tool channel (supervisor wakes fail until it is up)',
      exclusive: false,
      dispatch: (token, _connectionId, frame) => this.dispatch(token, frame),
      errors: opts.errors,
    });
  }

  async listen(): Promise<boolean> {
    if (this.listening) return true;
    mkdirSync(this.opts.configDir, { recursive: true });
    this.listening = await this.channel.listen();
    return this.listening;
  }

  async close(): Promise<void> {
    this.listening = false;
    await this.channel.close();
  }

  open(caller: SupervisorCaller): SupervisorCredential {
    const token = randomUUID();
    this.callers.set(token, { goal: caller.goal, wakeId: caller.wakeId });
    if (!this.listening) return { token, configPath: null, why: 'the supervisor tool channel is not listening' };
    const configPath = join(this.opts.configDir, `${token}.json`);
    try {
      mkdirSync(this.opts.configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify(this.launchConfig(token)), { mode: 0o600 });
    } catch (err) {
      const message = (err as Error).message;
      this.opts.errors?.record({
        source: 'agent',
        message: `Could not write the supervisor's MCP launch config for #${caller.goal}: ${message}`,
      });
      return { token, configPath: null, why: `could not write the supervisor's MCP launch config: ${message}` };
    }
    return { token, configPath, why: null };
  }

  release(token: string): void {
    this.callers.delete(token);
    try {
      rmSync(join(this.opts.configDir, `${token}.json`), { force: true });
    } catch (err) {
      this.opts.errors?.record({
        source: 'agent',
        message: `Could not remove a supervisor MCP launch config: ${(err as Error).message}`,
      });
    }
  }

  async call(token: string, name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
    const response = await this.dispatch(token, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    });
    const result = response?.result as ToolCallResult | undefined;
    if (result) return result;
    return { content: [{ type: 'text', text: response?.error?.message ?? 'no response' }], isError: true };
  }

  private launchConfig(token: string): unknown {
    return {
      mcpServers: {
        [MCP_SERVER_ID]: {
          type: 'stdio',
          command: process.execPath,
          args: [BRIDGE_PATH],
          env: { LUBBDUBB_MCP_SOCKET: this.opts.socketPath, LUBBDUBB_MCP_TOKEN: token },
        },
      },
    };
  }

  private async dispatch(token: string, frame: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const caller = this.callers.get(token);
    if (caller === undefined) {
      if (frame.method === 'tools/call') {
        return {
          jsonrpc: '2.0',
          id: frame.id ?? null,
          result: toolError('unknown or released supervisor credential: this wake has ended'),
        };
      }
      return await handleRequest(frame, []);
    }
    return await handleRequest(frame, toolsFor(this.opts.deps(), caller));
  }
}

export function defaultSupervisorSocketPath(
  pid: number = process.pid,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === 'win32') return `\\\\.\\pipe\\lubbdubb-supervisor-${pid}`;
  return join(tmpdir(), 'lubbdubb', `supervisor-${pid}.sock`);
}

export function defaultSupervisorConfigDir(): string {
  return join(tmpdir(), 'lubbdubb', 'supervisor');
}
