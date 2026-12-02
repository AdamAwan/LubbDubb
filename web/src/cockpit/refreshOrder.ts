import type { StateSection } from '../types.js';

// → docs/spec/17-cockpit.md#one-refresh-per-click

/**
 * Numbers each `/api/state` request as it is sent, and refuses a response that every section it
 * carries has since been answered by a newer one — an older reply landing last would otherwise
 * overwrite what the newer one already drew.
 */
export class RefreshOrder {
  private sent = 0;
  private wholeAt = 0;
  private readonly sectionAt = new Map<StateSection, number>();

  begin(): number {
    this.sent += 1;
    return this.sent;
  }

  /** Whether the response to request `seq` for `sections` (null: all of them) may be drawn; records it if so. */
  accept(seq: number, sections: ReadonlySet<StateSection> | null): boolean {
    if (this.stale(seq, sections)) return false;
    if (sections === null) this.wholeAt = Math.max(this.wholeAt, seq);
    else for (const section of sections) this.sectionAt.set(section, Math.max(this.sectionAt.get(section) ?? 0, seq));
    return true;
  }

  private stale(seq: number, sections: ReadonlySet<StateSection> | null): boolean {
    if (this.wholeAt > seq) return true;
    if (sections === null || sections.size === 0) return false;
    return [...sections].every((section) => (this.sectionAt.get(section) ?? 0) > seq);
  }
}
