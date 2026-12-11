import type { TextFiles } from './textFiles.js';

// → docs/spec/13-store-reads.md#the-files

const FLUSH_BYTES = 16384;

export class TranscriptStore {
  private readonly buffers = new Map<string, { chunks: string[]; bytes: number }>();

  constructor(private readonly files: TextFiles) {}

  appendTranscript(agentId: string, chunk: string): void {
    let buf = this.buffers.get(agentId);
    if (!buf) {
      buf = { chunks: [], bytes: 0 };
      this.buffers.set(agentId, buf);
    }
    buf.chunks.push(chunk);
    buf.bytes += Buffer.byteLength(chunk);
    if (buf.bytes >= FLUSH_BYTES) this.flushTranscript(agentId);
  }

  flushTranscript(agentId: string): void {
    const buf = this.buffers.get(agentId);
    if (!buf || buf.chunks.length === 0) return;
    this.buffers.delete(agentId);
    this.files.append(agentId, buf.chunks.join(''));
  }

  flushAll(): void {
    for (const agentId of [...this.buffers.keys()]) this.flushTranscript(agentId);
  }

  /** @returns how many agents' transcripts were removed. */
  deleteTranscripts(agentIds: readonly string[]): number {
    let removed = 0;
    for (const id of agentIds) if (this.files.remove(id)) removed += 1;
    return removed;
  }

  getTranscript(agentId: string): string {
    this.flushTranscript(agentId);
    return this.files.read(agentId) ?? '';
  }
}
