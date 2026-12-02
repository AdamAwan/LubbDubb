import type { StateSection } from '../types.js';

// → docs/spec/17-cockpit.md#one-refresh-per-click

export type RefreshVerdict = 'draw' | 'drop' | 'refetch-whole';

export class RefreshOrder {
  private sent = 0;
  private wholeAt = 0;
  private readonly sectionAt = new Map<StateSection, number>();

  begin(): number {
    this.sent += 1;
    return this.sent;
  }

  /** Records the answer to `seq` when it is drawn; `sections` null is a whole-state answer. */
  accept(seq: number, sections: ReadonlySet<StateSection> | null): RefreshVerdict {
    const verdict = this.judge(seq, sections);
    if (verdict !== 'draw') return verdict;
    if (sections === null) this.wholeAt = seq;
    else for (const section of sections) this.sectionAt.set(section, Math.max(this.sectionAt.get(section) ?? 0, seq));
    return 'draw';
  }

  private judge(seq: number, sections: ReadonlySet<StateSection> | null): RefreshVerdict {
    if (this.wholeAt > seq) return 'drop';
    if (sections === null) {
      for (const at of this.sectionAt.values()) if (at > seq) return 'refetch-whole';
      return 'draw';
    }
    if (sections.size === 0) return 'draw';
    return [...sections].every((section) => (this.sectionAt.get(section) ?? 0) > seq) ? 'drop' : 'draw';
  }
}
