import { useState, type JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { Button } from './button.js';
import { HowToRead } from './insightsGroup.js';

// → docs/spec/insights.md#labels

type LabelAsk = InsightsPagePayload['page']['labels'][number];

/** The overseer's decision on a label: approve it, or fold it into another. */
export type LabelDecideHandler = (label: LabelAsk, into: string | null) => Promise<void>;

export const LABELS_ID = 'cn-ins-labels';
const DAY_MS = 24 * 3_600_000;
const QUESTION_WORDS: Record<LabelAsk['question'], string> = {
  gap: 'Gaps',
  send_back: 'Send-backs',
  review_comment: 'Review comments',
  source: 'Sources',
};

function suggestedFold(label: LabelAsk): string {
  return label.ask === 'provisional' ? (label.foldsInto ?? 'other') : 'other';
}

function LabelAskLine({ label, now }: { label: LabelAsk; now: number }): JSX.Element {
  const suggested = suggestedFold(label);
  const used = label.uses === 1 ? 'used once' : `used ${label.uses} times`;
  return (
    <div>
      <div className="cn-ins-label-what">
        {QUESTION_WORDS[label.question]}:{' '}
        <span className={label.ask === 'provisional' ? 'cn-ins-tag cn-ins-tag-prov' : 'cn-ins-tag'}>{label.name}</span>{' '}
        {label.ask === 'provisional' ? (
          <>
            proposed, {used}. Would fold into <span className="cn-ins-tag">{suggested}</span>.
          </>
        ) : (
          <>
            {label.lastUsedAt === null
              ? 'not used since it was approved'
              : `not used for ${Math.floor((now - Date.parse(label.lastUsedAt)) / DAY_MS)} days`}
            ; proposed for removal.
          </>
        )}
      </div>
      {label.line !== null && (
        <div className="cn-ins-why">
          {label.line}
          {label.proposedBy !== null && ` — ${label.proposedBy}`}
        </div>
      )}
    </div>
  );
}

function LabelDecideControls({ label, onDecide }: { label: LabelAsk; onDecide: LabelDecideHandler }): JSX.Element {
  const [state, setState] = useState<{ busy: boolean; said: string | null }>({ busy: false, said: null });
  const decide = (into: string | null): void => {
    setState({ busy: true, said: null });
    onDecide(label, into).then(
      () => setState({ busy: false, said: null }),
      (err: unknown) => setState({ busy: false, said: err instanceof Error ? err.message : String(err) }),
    );
  };
  const suggested = suggestedFold(label);
  const elsewhere = label.folds.filter((f) => f !== suggested);
  return (
    <div className="hdr cn-ins-acts">
      {label.ask === 'provisional' && (
        <Button
          tone="primary"
          size="small"
          usage={{ counted: 'insights.accept' }}
          disabled={state.busy}
          onClick={() => decide(null)}
        >
          Approve
        </Button>
      )}
      <Button
        tone={label.ask === 'unused' ? 'primary' : undefined}
        size="small"
        usage={{ counted: 'insights.accept' }}
        disabled={state.busy}
        onClick={() => decide(suggested)}
      >
        {label.ask === 'provisional' ? `Reject, fold into ${suggested}` : `Remove, fold into ${suggested}`}
      </Button>
      {elsewhere.length > 0 && (
        <select
          className="cn-ins-fold"
          aria-label={`Fold ${label.name} elsewhere`}
          value=""
          disabled={state.busy}
          onChange={(e) => {
            if (e.target.value !== '') decide(e.target.value);
          }}
        >
          <option value="">Fold elsewhere…</option>
          {elsewhere.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      )}
      {state.said !== null && <span className="cn-ins-quiet">{state.said}</span>}
    </div>
  );
}

function LabelAskView({
  label,
  now,
  onDecide,
}: {
  label: LabelAsk;
  now: number;
  onDecide: LabelDecideHandler;
}): JSX.Element {
  return (
    <div className="cn-ins-label">
      <LabelAskLine label={label} now={now} />
      <LabelDecideControls label={label} onDecide={onDecide} />
    </div>
  );
}

export function LabelsSection({
  labels,
  asked,
  now,
  onDecide,
}: {
  labels: InsightsPagePayload['page']['labels'];
  asked: boolean;
  now: number;
  onDecide: LabelDecideHandler;
}): JSX.Element | null {
  if (labels.length === 0 && !asked) return null;
  return (
    <section id={LABELS_ID}>
      <h3 className="cn-ins-h">
        Labels to decide <small>rejecting one relabels every use of it</small>
      </h3>
      <HowToRead>
        Supervisors sort gaps and review comments into labels so they can be counted. Approve a new label, or fold it
        into one that exists so the counts stay meaningful.
      </HowToRead>
      <div className="cn-ins-card cn-ins-labels">
        {labels.length === 0 && (
          <p className="cn-ins-none">
            No label proposed yet; a supervisor proposes one when other keeps hiding a reason.
          </p>
        )}
        {labels.map((label) => (
          <LabelAskView key={`${label.question}:${label.name}`} label={label} now={now} onDecide={onDecide} />
        ))}
      </div>
    </section>
  );
}
