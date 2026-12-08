// LubbDubb MCP bridge.
//
// `claude` spawns this as a stdio MCP server. It implements none of MCP's
// decisions: it hands its stdin to the harness over a Unix domain socket (a
// named pipe on Windows) and writes whatever comes back to stdout. Every
// protocol decision — initialize, tools/list, tools/call, validation — lives in
// the harness, where it is unit-testable without a live `claude`.
//
// Identity rides on the socket, not on the frames: the first line written is a
// handshake carrying the token, and the harness resolves the caller from that.
//
// Fail open: a problem before the first connection (no env, no credential,
// refused connection) exits quietly, and `claude` reports one unavailable MCP
// server. A spawned agent's bridge also exits when its socket drops.
//
// `--desktop` is the operator's own Claude Code. It reads the socket and token
// from a credential file the harness rewrites at every start, and once it has
// connected it outlives the harness: `claude` never respawns a stdio server that
// exited, so a bridge that died with a harness restart would take the desktop
// tools away for the rest of the session. → docs/spec/05-reaching-the-operator.md
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

const desktop = process.argv.includes('--desktop');
const credentialPath = process.env.LUBBDUBB_DESKTOP_CREDENTIAL || join(homedir(), '.lubbdubb', 'desktop.json');
const QUEUE_WAIT_MS = 60_000;
const RETRY_MS = [250, 500, 1000, 2000, 5000];

function credential() {
  if (!desktop) return { socket: process.env.LUBBDUBB_MCP_SOCKET, token: process.env.LUBBDUBB_MCP_TOKEN };
  try {
    const parsed = JSON.parse(readFileSync(credentialPath, 'utf8'));
    return { socket: parsed.socket, token: parsed.token };
  } catch {
    return { socket: undefined, token: undefined };
  }
}

let socket = null;
let everConnected = false;
let retries = 0;
const inFlight = new Map();
const queued = [];

function out(frame) {
  process.stdout.write(JSON.stringify(frame) + '\n');
}

function frameOf(line) {
  try {
    const frame = JSON.parse(line);
    return frame && typeof frame === 'object' ? frame : null;
  } catch {
    return null;
  }
}

function isRequest(frame) {
  return frame !== null && frame.id !== undefined && frame.id !== null && typeof frame.method === 'string';
}

function refuse(frame, message) {
  if (frame.method === 'tools/call') {
    out({ jsonrpc: '2.0', id: frame.id, result: { content: [{ type: 'text', text: message }], isError: true } });
  } else {
    out({ jsonrpc: '2.0', id: frame.id, error: { code: -32603, message } });
  }
}

function send(line) {
  const frame = frameOf(line);
  if (isRequest(frame)) inFlight.set(frame.id, frame);
  socket.write(line + '\n');
}

function fromClient(line) {
  if (!line.trim()) return;
  if (socket !== null) return send(line);
  const frame = frameOf(line);
  if (frame?.method === 'ping' && isRequest(frame)) return out({ jsonrpc: '2.0', id: frame.id, result: {} });
  if (!isRequest(frame)) return;
  const entry = { line, frame };
  entry.timer = setTimeout(() => {
    queued.splice(queued.indexOf(entry), 1);
    refuse(frame, 'The LubbDubb harness is not running. Call again once it is back.');
  }, QUEUE_WAIT_MS);
  queued.push(entry);
}

function fromHarness(line) {
  if (!line.trim()) return;
  const frame = frameOf(line);
  if (frame !== null && frame.id !== undefined && frame.method === undefined) inFlight.delete(frame.id);
  process.stdout.write(line + '\n');
}

function lines(onLine) {
  let buffer = '';
  return (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      onLine(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
    }
  };
}

function dropped() {
  socket = null;
  if (!desktop || !everConnected) process.exit(0);
  for (const frame of inFlight.values()) {
    refuse(frame, 'The LubbDubb harness restarted while this call was waiting. Call it again.');
  }
  inFlight.clear();
  reconnectLater();
}

function reconnectLater() {
  const wait = RETRY_MS[Math.min(retries, RETRY_MS.length - 1)];
  retries += 1;
  setTimeout(open, wait);
}

function open() {
  const { socket: path, token } = credential();
  if (!path || !token) {
    if (!everConnected) process.exit(0);
    return reconnectLater();
  }
  const candidate = connect(path, () => {
    candidate.write(JSON.stringify({ lubbdubb: 1, token }) + '\n');
    socket = candidate;
    retries = 0;
    const reconnected = everConnected;
    everConnected = true;
    if (reconnected) out({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
    for (const entry of queued.splice(0)) {
      clearTimeout(entry.timer);
      send(entry.line);
    }
    process.stdin.resume();
  });
  candidate.setEncoding('utf8');
  candidate.on('data', lines(fromHarness));
  let settled = false;
  const fail = () => {
    if (settled) return;
    settled = true;
    if (socket === candidate) return dropped();
    if (!everConnected) process.exit(0);
    reconnectLater();
  };
  candidate.on('error', fail);
  candidate.on('close', fail);
}

process.stdin.pause();
process.stdin.setEncoding('utf8');
process.stdin.on('data', lines(fromClient));
process.stdin.on('end', () => process.exit(0));
process.stdin.on('error', () => process.exit(0));
open();
