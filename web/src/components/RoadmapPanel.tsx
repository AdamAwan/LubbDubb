import { useState, type JSX } from 'react';
import { BareButton } from './button.js';
import { Card, CardHead } from './kit.js';
import { Tag, type TagTone } from './tag.js';
import { ROADMAP, STATUS_LABEL, currentStage, type RoadmapFeature, type RoadmapStage } from '../console/roadmap.js';

// → docs/spec/roadmap.md

export function RoadmapPanel(): JSX.Element {
  const here = currentStage(ROADMAP);
  const [picked, setPicked] = useState(here);
  const stage = ROADMAP.find((s) => s.n === picked) ?? ROADMAP[0];
  return (
    <div className="cn-rm">
      <p className="cn-rm-lede">
        From working through a list someone else wrote, towards deciding what belongs on it. Pick a stage to see what it
        holds and why it exists.
      </p>
      <ol className="cn-rm-track">
        {ROADMAP.map((s) => (
          <li key={s.n} className={`cn-rm-stop cn-rm-${s.status} ${s.n === picked ? 'cn-on' : ''}`}>
            <BareButton
              usage="roadmap.expand"
              aria-pressed={s.n === picked}
              title={`${s.n} — ${s.title}: ${STATUS_LABEL[s.status]}`}
              onClick={() => setPicked(s.n)}
            >
              <i className="cn-rm-dot" aria-hidden="true">
                {s.status === 'done' ? '✓' : s.n}
              </i>
              <span className="cn-rm-name">{s.title}</span>
              <em className="cn-rm-state">{s.n === here ? 'You are here' : STATUS_LABEL[s.status]}</em>
            </BareButton>
          </li>
        ))}
      </ol>
      {stage !== undefined && <StageDetail stage={stage} />}
    </div>
  );
}

const STATUS_TONE: Record<RoadmapStage['status'], TagTone> = {
  done: 'green',
  started: 'blue',
  proposed: 'amber',
  later: 'grey',
};

function StageDetail({ stage }: { stage: RoadmapStage }): JSX.Element {
  const done = stage.features.filter((f) => f.status === 'done').length;
  return (
    <Card>
      <CardHead title={`${stage.n} — ${stage.title}`} note={`${done} of ${stage.features.length} built`}>
        <Tag tone={STATUS_TONE[stage.status]}>{STATUS_LABEL[stage.status]}</Tag>
      </CardHead>
      <p className="cn-rm-line">The harness {stage.line}.</p>
      <p className="cn-rm-why">
        <b>Why</b> {stage.why}
      </p>
      <ul className="cn-rm-features">
        {stage.features.map((f) => (
          <Feature key={`${stage.n}-${f.name}`} feature={f} />
        ))}
      </ul>
    </Card>
  );
}

function Feature({ feature }: { feature: RoadmapFeature }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <li className={`cn-rm-feature cn-rm-${feature.status} ${open ? 'cn-on' : ''}`}>
      <BareButton usage="roadmap.expand" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        <i className="cn-rm-pip" aria-hidden="true" />
        <span className="cn-rm-fname">{feature.name}</span>
        <em className="cn-rm-state">{STATUS_LABEL[feature.status]}</em>
        <i className="cn-chev" aria-hidden="true">
          {open ? '−' : '+'}
        </i>
      </BareButton>
      {open && (
        <dl className="cn-rm-body">
          <dt>What</dt>
          <dd>{feature.what}</dd>
          <dt>Why</dt>
          <dd>{feature.why}</dd>
          {feature.spec !== null && (
            <>
              <dt>Spec</dt>
              <dd className="cn-rm-spec">{`docs/spec/ ${feature.spec}`}</dd>
            </>
          )}
        </dl>
      )}
    </li>
  );
}
