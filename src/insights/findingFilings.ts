import type { Finding, FindingFiledBy, FindingFiling, FindingLine } from '../types.js';
import { rankFindings } from './findings.js';
import type { Draft } from './findingParts.js';

// → docs/spec/25-insights.md#who-counts-and-who-judges

/** A filing with who filed it, as the page names them. */
export interface NamedFiling extends FindingFiling {
  filedBy: Exclude<FindingFiledBy, 'lubbdubb'>;
  named: { name: string; goal: number | null };
  /** The module a module supervisor's key stands for, where it is one. */
  module: string | null;
}

/**
 * Lays the supervisors' filings over LubbDubb's findings: each filer's latest why on a subject becomes a line
 * under LubbDubb's, and the actions it chose, still offered, become the finding's. A module's filing on its own
 * module with no count tripped is drawn as a look, with LubbDubb's numbers. A filing on anything else that no
 * longer holds is not drawn.
 */
export function applyFilings(
  findings: readonly Finding[],
  filings: readonly NamedFiling[],
  look: (module: string, why: string) => Draft | null,
): Finding[] {
  const latest = new Map<string, NamedFiling>();
  for (const f of filings) latest.set(`${f.subject}\u0000${f.filer}`, f);
  const bySubject = new Map<string, Finding>(findings.map((f) => [f.subject, { ...f, lines: [...f.lines] }]));
  for (const filing of latest.values()) {
    let finding = bySubject.get(filing.subject);
    if (finding === undefined) {
      if (filing.module === null || filing.subject !== `module:${filing.module}`) continue;
      const drawn = look(filing.module, filing.why);
      if (drawn === null) continue;
      finding = { ...drawn, lines: [...drawn.lines], acted: null };
      bySubject.set(filing.subject, finding);
    }
    finding.lines.push(filedLine(finding, filing));
    const chosen = filing.actions.flatMap((id) => finding.actions.filter((a) => a.id === id));
    if (chosen.length > 0) finding.actions = chosen;
  }
  return rankFindings([...bySubject.values()]);
}

function filedLine(finding: Finding, filing: NamedFiling): FindingLine {
  return {
    check: finding.lines[0]?.check ?? 'module_look',
    filedBy: filing.filedBy,
    filer: filing.named,
    sentence: filing.why,
    detail: null,
    goals: [],
  };
}
