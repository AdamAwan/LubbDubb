import { useMemo, useState } from 'react';
import type { CaveatAnswerInput, PlanCaveat } from '../types.js';
import { isNote, isOutstanding, isPick, isTick, picksAgainst } from '../planCaveats.js';
import { capitalise } from '../view/capitalise.js';
import { breakWall, renderMarkdown } from './markdown.js';

// → docs/spec/cockpit.md

export function CaveatChecklist({
  caveats: raised,
  ticked,
  answers,
  onToggle,
  onAnswer,
  refUrls,
  notes = false,
}: {
  caveats: PlanCaveat[];
  ticked: ReadonlySet<string>;
  answers: Readonly<Record<string, string>>;
  onToggle: (id: string) => void;
  onAnswer: (id: string, answer: string) => void;
  refUrls: Record<string, string>;
  /** Draw what holds nothing too, under the boxes, with somewhere to write back. */
  notes?: boolean;
}) {
  const caveats = raised.filter((c) => isTick(c) || (notes && isNote(c)));
  const boxes = caveats.filter(isTick);
  if (caveats.length === 0) return null;
  return (
    <div className="caveat-ack">
      <div className="muted small caveat-ack-label">
        {boxes.length > 0 ? 'Tick to approve' : 'Worth knowing'}
        {boxes.length > 0 && (
          <span className="caveat-ack-count">
            {boxes.filter((c) => ticked.has(c.id)).length}/{boxes.length}
          </span>
        )}
      </div>
      {caveats.map((c) => (
        <div key={c.id} className={`caveat-ack-item${ticked.has(c.id) ? ' done' : ''}`}>
          <label className="caveat-ack-tick">
            {isTick(c) && <input type="checkbox" checked={ticked.has(c.id)} onChange={() => onToggle(c.id)} />}
            <span className="caveat-ack-body">
              <span className="caveat-ack-text">{c.label}</span>
              {/* What the label is about — the planner's own words, or the stored
                  reason. Drawn, not folded behind a disclosure: a box you tick without
                  the thing it is about being on the page is the paragraph again. The
                  label carries the weight and this is quiet, so a list of several is
                  scanned by its titles and read by the one that matters. */}
              {c.detail ? (
                <span className="caveat-ack-detail">{renderMarkdown(breakWall(c.detail), refUrls)}</span>
              ) : null}
            </span>
          </label>
          {/* Outside the label, or a click meant for the field would tick the box.
              Half of what a plan raises is a question or a choice between two things
              the planner named, and the only answer the card had was the one that
              sends the whole plan back to a planner. */}
          <input
            className="caveat-ack-answer"
            placeholder="Optional — answer it, or ask your question"
            title="Goes on the plan for whoever works it. It does not send the plan back for a replan."
            value={answers[c.id] ?? ''}
            onChange={(e) => onAnswer(c.id, e.target.value)}
          />
        </div>
      ))}
    </div>
  );
}

export function useAcknowledgements(caveats: PlanCaveat[]): {
  ticked: ReadonlySet<string>;
  toggle: (id: string) => void;
  written: Readonly<Record<string, string>>;
  answer: (id: string, text: string) => void;
  answers: CaveatAnswerInput[];
  acknowledged: string[];
  outstanding: PlanCaveat[];
  /** Whether a pick goes against the plan, so the accept sends it back to be written again. */
  against: boolean;
} {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const [written, setWritten] = useState<Readonly<Record<string, string>>>({});
  const outstanding = useMemo(
    () => caveats.filter((c) => isOutstanding(c, ticked.has(c.id), written[c.id])),
    [caveats, ticked, written],
  );
  const acknowledged = useMemo(() => caveats.filter((c) => ticked.has(c.id)).map((c) => c.id), [caveats, ticked]);
  // Every caveat that carries words, ticked or not: the accept is gated on the ticks
  // alone, and an answer typed against a box is the operator's either way.
  const answers = useMemo(
    () =>
      caveats.flatMap((c) => {
        const words = (written[c.id] ?? '').trim();
        return words === '' ? [] : [{ id: c.id, answer: words }];
      }),
    [caveats, written],
  );
  return {
    ticked,
    toggle: (id) =>
      setTicked((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    written,
    answer: (id, text) => setWritten((prev) => ({ ...prev, [id]: text })),
    answers,
    acknowledged,
    outstanding,
    against: caveats.some((c) => picksAgainst(c, written[c.id])),
  };
}

const left = (n: number, one: string, many: string): string[] =>
  n === 0 ? [] : [n === 1 ? `one ${one}` : `${n} ${many}`];

export function heldTitle(outstanding: PlanCaveat[]): string {
  const picks = outstanding.filter(isPick).length;
  const words = [
    ...left(picks, 'choice left to make', 'choices left to make'),
    ...left(outstanding.length - picks, 'box left to tick', 'boxes left to tick'),
  ].join(' and ');
  return `${capitalise(words)} before this plan can be released`;
}
