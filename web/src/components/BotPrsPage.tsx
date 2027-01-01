import { useState, type JSX, type ReactNode } from 'react';
import { Text } from '@mantine/core';
import type {
  AssessedBotPr,
  BotPrOutcome,
  BotPrOutcomeKind,
  BotPrRiskLevel,
  BotPrRiskStanding,
  BotPrsPayload,
  UpdateKind,
} from '../types.js';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import { AsyncButton } from './AsyncButton.js';
import { CI_TONE } from './CiMark.js';
import { Card, CardHead } from './kit.js';
import { HeadRow } from './panel.js';
import { ExtLink, relTime } from './util.js';
import { TimeLeft } from './Elapsed.js';
import { Tag, type TagTone } from './tag.js';
import { Page } from './Page.js';

// → docs/spec/bot-prs.md#the-tab

const REFRESH_MS = 60_000;

const GROUPS: readonly { kind: UpdateKind; label: string; note: string }[] = [
  { kind: 'major', label: 'Major', note: 'Breaking by definition — read the changelog before these go in.' },
  { kind: 'minor', label: 'Minor', note: 'New features, nothing removed, if the package keeps to semver.' },
  { kind: 'patch', label: 'Patch', note: 'Fixes only. The ones a green build should be enough for.' },
  { kind: 'unknown', label: 'Unclassified', note: 'Neither the title nor the body named a version to compare.' },
];

const RISK_TONE: Record<BotPrRiskLevel, TagTone> = { low: 'green', medium: 'amber', high: 'red' };

const OUTCOME: Record<BotPrOutcomeKind, { label: string; tone: TagTone }> = {
  adapted: { label: 'Adapted to it', tone: 'green' },
  'upstream-bug': { label: 'Upstream bug', tone: 'red' },
  'intended-break': { label: 'Needs a migration', tone: 'amber' },
  unclear: { label: 'Unclear', tone: 'grey' },
};

export function BotPrsPage({ now }: { now: number }): JSX.Element {
  const { reading, failed, reload } = useBotPrs();

  if (failed && reading === null) {
    return (
      <BotPage>
        <p className="empty">The bot pull requests could not be read. The rest of the cockpit is unaffected.</p>
      </BotPage>
    );
  }
  if (reading === null)
    return (
      <BotPage>
        <p className="empty">Reading bot pull requests…</p>
      </BotPage>
    );

  if (!reading.configured) {
    return (
      <BotPage>
        <p className="empty">
          No bot is named. Set <code>botPrs.authors</code> — regular expressions over the author, such as{' '}
          <code>^Renovate Bot$</code> — in <code>lubbdubb.project.json</code> and restart.
        </p>
      </BotPage>
    );
  }

  const prs = reading.pullRequests;
  return (
    <BotPage
      count={`${String(prs.length)} open`}
      actions={<Summarise standing={reading.risk} now={now} reload={reload} />}
    >
      {reading.error !== null && (
        <p className="bp-error">
          The last read failed: {reading.error}.{' '}
          {reading.readAt === null
            ? 'Nothing has been read yet.'
            : `Showing what was read ${relTime(reading.readAt, now)}.`}
        </p>
      )}
      <Strip prs={prs} now={now} />
      {prs.length === 0 ? (
        <p className="empty">No open pull request is by a named bot.</p>
      ) : (
        GROUPS.map((group) => {
          const rows = prs.filter((pr) => pr.update.kind === group.kind);
          if (rows.length === 0) return null;
          return (
            <Card key={group.kind}>
              <CardHead title={group.label} count={rows.length} note={group.note} />
              {rows.map((pr) => (
                <Row key={pr.number} pr={pr} now={now} reload={reload} />
              ))}
            </Card>
          );
        })
      )}
    </BotPage>
  );
}

function BotPage({
  count,
  actions,
  children,
}: {
  count?: string;
  actions?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <Page
      title="Bot PRs"
      width="reading"
      count={count}
      actions={actions}
      blurb={
        <>
          Open pull requests raised by the bots <code>botPrs.authors</code> names, grouped by how big a jump each one
          is. Add yourself as an optional reviewer to take one on, so nobody else picks it up. An agent can read them
          for risk — advice only: the harness never approves or merges one.
        </>
      }
    >
      {children}
    </Page>
  );
}

function Summarise({
  standing,
  now,
  reload,
}: {
  standing: BotPrRiskStanding;
  now: number;
  reload: () => void;
}): JSX.Element {
  const [said, setSaid] = useState<string | null>(null);
  const { run } = standing;
  const out = run !== null && run.status !== 'done';
  return (
    <>
      {out ? (
        <span className="bp-said">
          Reading {run.prs} now, {run.trigger === 'operator' ? 'as asked' : 'on schedule'} {relTime(run.createdAt, now)}
          .
        </span>
      ) : standing.nextRunAt !== null ? (
        <span className="bp-said">
          Next scheduled read <TimeLeft at={standing.nextRunAt} />.
        </span>
      ) : (
        <span className="bp-said">
          No schedule is set: <code>botPrs.riskSchedule</code> takes a cron expression.
        </span>
      )}
      <AsyncButton
        size="small"
        usage="bot-pr.create"
        disabled={out}
        title="Send one agent to read every classified pull request it has not read on its current head, up to 20, majors first"
        pendingLabel="Gathering…"
        onRefused={setSaid}
        onClick={async () => {
          setSaid(null);
          const { prs } = await api.summariseBotPrs();
          setSaid(`${prs} sent to be read. The verdicts appear here as the agent writes them.`);
          reload();
        }}
      >
        Summarise risk
      </AsyncButton>
      {said !== null && <span className="bp-said">{said}</span>}
    </>
  );
}

function Strip({ prs, now }: { prs: AssessedBotPr[]; now: number }): JSX.Element {
  const failing = prs.filter((pr) => pr.ciStatus === 'failing').length;
  const majors = prs.filter((pr) => pr.update.kind === 'major').length;
  const unclaimed = prs.filter((pr) => pr.reviewers.length === 0).length;
  const decide = prs.filter((pr) => awaitsDecision(pr)).length;
  const mine = prs.filter((pr) => pr.viewerReviewing).length;
  const oldest = prs
    .map((pr) => pr.createdAt)
    .filter((at): at is string => at !== null)
    .sort()[0];
  const facts = [
    ...(majors > 0 ? [`${String(majors)} major`] : []),
    ...(unclaimed > 0 ? [`${String(unclaimed)} nobody has taken`] : []),
    ...(mine > 0 ? [`${String(mine)} yours`] : []),
    ...(oldest !== undefined ? [`oldest opened ${relTime(oldest, now)}`] : []),
  ];
  return (
    <HeadRow className="bp-sum">
      {failing > 0 && <Tag tone="red">{failing} failing CI</Tag>}
      {decide > 0 && <Tag tone="red">{decide} to close or take on</Tag>}
      {failing === 0 && majors === 0 && prs.length > 0 && <Tag tone="green">Nothing needs you</Tag>}
      <span>{facts.join(' · ')}</span>
    </HeadRow>
  );
}

function Row({ pr, now, reload }: { pr: AssessedBotPr; now: number; reload: () => void }): JSX.Element {
  const { from, to } = pr.update;
  const [refusal, setRefusal] = useState<string | null>(null);
  return (
    <div className="bp-row">
      <div className="bp-main">
        <Text span fz="md" fw={600} className="bp-title">
          {pr.url === null ? pr.title : <ExtLink href={pr.url}>{pr.title}</ExtLink>}
        </Text>
        <Text span fz="sm" c="dimmed">
          PR {pr.number} · {pr.author}
          {to !== null && ` · ${from === null ? `→ ${to}` : `${from} → ${to}`}`}
          {pr.createdAt !== null && ` · opened ${relTime(pr.createdAt, now)}`}
        </Text>
        <Text span fz="sm" c="dimmed">
          Optional reviewers:{' '}
          {pr.reviewers.length === 0 ? 'nobody yet' : pr.reviewers.map((person) => person.name).join(', ')}
        </Text>
        {refusal !== null && <span className="bp-refusal">{refusal}</span>}
      </div>
      <span className="bp-acts">
        <Tag tone={CI_TONE[pr.ciStatus]} title="CI on the pull request's head">
          CI {pr.ciStatus}
        </Tag>
        {pr.viewerReviewing ? (
          <Tag tone="blue">You’re on it</Tag>
        ) : (
          <AsyncButton
            size="small"
            usage="pr.edit"
            title="Add yourself as an optional reviewer, so the others can see it is taken"
            pendingLabel="Adding…"
            onRefused={setRefusal}
            onClick={async () => {
              setRefusal(null);
              await api.claimBotPr(pr.number);
              reload();
            }}
          >
            Add me
          </AsyncButton>
        )}
      </span>
      {pr.risk !== null && (
        <div className="bp-read">
          <Tag tone={RISK_TONE[pr.risk.risk]} title="An agent's reading of this head: advice, not approval">
            {pr.risk.risk} risk
          </Tag>
          <span>{pr.risk.summary}</span>
        </div>
      )}
      {pr.outcome !== null && <Outcome pr={pr} outcome={pr.outcome} reload={reload} />}
    </div>
  );
}

function awaitsDecision(pr: AssessedBotPr): boolean {
  return pr.outcome !== null && pr.outcome.outcome !== 'adapted' && pr.outcome.headSha === pr.headSha;
}

function Outcome({
  pr,
  outcome,
  reload,
}: {
  pr: AssessedBotPr;
  outcome: BotPrOutcome;
  reload: () => void;
}): JSX.Element {
  const [refusal, setRefusal] = useState<string | null>(null);
  const { label, tone } = OUTCOME[outcome.outcome];
  const current = outcome.headSha === pr.headSha;
  return (
    <div className="bp-read">
      <Tag tone={current ? tone : 'grey'} title="What the agent fixing CI on this pull request found">
        {label}
      </Tag>
      <span>
        {outcome.summary}
        {outcome.fixedIn !== null && ` Fixed in ${outcome.fixedIn}.`}
        {!current && ' (on an earlier head)'}
        {outcome.upstreamUrl !== null && (
          <>
            {' '}
            <ExtLink href={outcome.upstreamUrl}>Upstream</ExtLink>
          </>
        )}
      </span>
      {awaitsDecision(pr) && (
        <AsyncButton
          size="small"
          usage="pr.edit"
          title="Close this pull request (abandon it on Azure DevOps). The bot leaves this version alone and raises the next one"
          pendingLabel="Closing…"
          onRefused={setRefusal}
          onClick={async () => {
            setRefusal(null);
            await api.closeBotPr(pr.number);
            reload();
          }}
        >
          Close and wait for the next
        </AsyncButton>
      )}
      {refusal !== null && <span className="bp-refusal">{refusal}</span>}
    </div>
  );
}

function useBotPrs(): { reading: BotPrsPayload | null; failed: boolean; reload: () => void } {
  return usePolled(api.getBotPrs, REFRESH_MS);
}
