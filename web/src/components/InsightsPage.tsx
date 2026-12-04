import { useState, type JSX, type ReactNode } from 'react';
import { api } from '../api.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { usePolled, useNow } from '../hooks.js';
import type { InsightsPagePayload } from '../types.js';
import { Button } from './button.js';
import { FoldToggle } from './collapsible.js';
import { saveCsv } from './csv.js';
import { agentTime, dayAndTime, dayMonth, money, ordinal, share } from './insightsText.js';
import { TrendsSection } from './insightsTrends.js';
import { LABELS_ID, LabelsSection, type LabelDecideHandler } from './insightsLabels.js';
import { Ref } from './refs.js';
import { relTime } from './util.js';

// → docs/spec/25-insights.md#the-page

type Page = InsightsPagePayload['page'];
type Vitals = Page['vitals'];
type Effort = Page['effort'];
type RecordTable = Page['records'][number];
type Finding = Page['findings'][number];
type FindingAction = Finding['actions'][number];

/** What pressing a finding's action does in the cockpit, once the server has recorded it. */
export type FindingActHandler = (finding: Finding, action: FindingAction) => Promise<string | null>;

const REFRESH_MS = 5 * 60_000;
const RECORD_ROWS = 50;

const loadInsights = (): Promise<Page> => api.getInsights().then((payload) => payload.page);

export function InsightsPage({ actions }: { actions: CockpitActions }): JSX.Element {
  const { reading, failed, reload } = usePolled(loadInsights, REFRESH_MS);
  const now = useNow(60_000);
  const onAct: FindingActHandler = async (finding, action) => {
    const done = await api.actOnFinding(finding.subject, action.id);
    reload();
    if (action.kind === 'needs_you') actions.openTab('needs');
    if (action.kind === 'setup') actions.openConfig({ configTab: action.configTab ?? 'values' });
    if (action.kind === 'proof' && action.goal !== null) actions.openGoalPane(`issue:${action.goal}`, 'validate');
    if (action.kind === 'labels') document.getElementById(LABELS_ID)?.scrollIntoView({ behavior: 'smooth' });
    return done.ticketRef === null ? null : `Filed ${done.ticketRef}.`;
  };
  const onDecide: LabelDecideHandler = async (label, into) => {
    await api.decideLabel(label.question, label.name, into);
    reload();
  };
  if (reading !== null) return <InsightsReading page={reading} now={now} onAct={onAct} onDecide={onDecide} />;
  return (
    <div className="cn-ins">
      <p className="empty">{failed ? 'Insights could not be read.' : 'Counting the week…'}</p>
    </div>
  );
}

export function InsightsReading({
  page,
  now,
  onAct,
  onDecide,
}: {
  page: Page;
  now: number;
  onAct: FindingActHandler;
  onDecide: LabelDecideHandler;
}): JSX.Element {
  return (
    <div className="cn-ins cn-plainrefs">
      <header className="cn-ins-head">
        <h2>What should you change?</h2>
        <p>
          {dayMonth(page.window.from)} – {dayMonth(page.window.to)} · against the week before · counted{' '}
          {relTime(page.countedAt, now)}
        </p>
      </header>
      <VitalTiles vitals={page.vitals} />
      <FindingsSection findings={page.findings} now={now} onAct={onAct} />
      <LabelsSection
        labels={page.labels}
        asked={page.findings.some((f) => f.actions.some((a) => a.kind === 'labels'))}
        now={now}
        onDecide={onDecide}
      />
      <EffortSection effort={page.effort} />
      <TrendsSection trends={page.trends} />
      <FineSection fine={page.fine} />
      <RecordsSection records={page.records} />
    </div>
  );
}

function Tile({
  label,
  value,
  worse,
  was,
}: {
  label: string;
  value: string;
  worse: boolean;
  was: ReactNode;
}): JSX.Element {
  return (
    <div className="cn-ins-card cn-ins-vital">
      <div className="cn-ins-lb">
        {label}
        {worse && <span className="cn-ins-worse">worse</span>}
      </div>
      <div className={worse ? 'cn-ins-vl cn-ins-attn' : 'cn-ins-vl'}>{value}</div>
      <div className="cn-ins-was">{was}</div>
    </div>
  );
}

function parts(...items: (string | null | false)[]): string {
  return items.filter((s): s is string => typeof s === 'string' && s !== '').join(' · ');
}

function askTile(v: Vitals['askWaitMs']): JSX.Element {
  return (
    <Tile
      label="Asks wait on you"
      value={v.now === null ? 'none answered' : agentTime(v.now)}
      worse={v.worse}
      was={parts(
        v.now !== null && `median of ${v.answered}`,
        v.before !== null && `was ${agentTime(v.before)}`,
        v.oldestOpenMs !== null && `oldest open ${agentTime(v.oldestOpenMs)}`,
      )}
    />
  );
}

function runOut(at: string | null, beforeReset: boolean | null): string {
  if (at === null || beforeReset === false) return 'after the reset';
  return dayAndTime(at);
}

function allowanceTile(v: Vitals['allowanceRunsOut']): JSX.Element {
  const value = v.now === null && v.beforeReset === null ? 'no reading' : runOut(v.now, v.beforeReset);
  return (
    <Tile
      label="Allowance runs out"
      value={value.charAt(0).toUpperCase() + value.slice(1)}
      worse={v.worse}
      was={parts(v.resetsAt !== null && `resets ${dayAndTime(v.resetsAt)}`, `was ${runOut(v.before, null)}`)}
    />
  );
}

function mergedTile(v: Vitals['mergedClean']): JSX.Element {
  return (
    <Tile
      label="Merged without a send-back"
      value={v.merged === 0 ? 'nothing merged' : `${v.clean} of ${v.merged}`}
      worse={v.worse}
      was={parts(v.now !== null && share(v.now), v.before !== null && `was ${share(v.before)}`)}
    />
  );
}

function goalTimeTile(v: Vitals['agentMsPerShippedGoal']): JSX.Element {
  return (
    <Tile
      label="Agent time per shipped goal"
      value={v.now === null || v.shipped === 0 ? 'nothing merged' : agentTime(v.now)}
      worse={v.worse}
      was={parts(
        v.now !== null && `median of ${v.shipped}`,
        v.before !== null && `was ${agentTime(v.before)}`,
        v.costUsd !== null && `${money(v.costUsd)} each`,
      )}
    />
  );
}

function VitalTiles({ vitals }: { vitals: Vitals }): JSX.Element {
  return (
    <div className="cn-ins-vitals">
      {askTile(vitals.askWaitMs)}
      {allowanceTile(vitals.allowanceRunsOut)}
      {mergedTile(vitals.mergedClean)}
      {goalTimeTile(vitals.agentMsPerShippedGoal)}
    </div>
  );
}

interface Bar {
  key: string;
  name: ReactNode;
  agentMs: number;
  costUsd: number | null;
  tone: number;
}

function Bars({ title, bars }: { title: string; bars: readonly Bar[] }): JSX.Element {
  const max = Math.max(1, ...bars.map((b) => b.agentMs));
  return (
    <div className="cn-ins-card cn-ins-bars">
      <h4>{title}</h4>
      {bars.length === 0 && <p className="cn-ins-quiet">No agent time this week.</p>}
      {bars.map((bar) => (
        <div key={bar.key} className="cn-ins-row">
          <span className="cn-ins-nm">{bar.name}</span>
          <div className="cn-ins-track">
            <div className={`cn-ins-fill cn-ins-s${bar.tone}`} style={{ width: `${(bar.agentMs / max) * 100}%` }} />
          </div>
          <span className="cn-ins-n">
            {agentTime(bar.agentMs)}
            <small>{money(bar.costUsd)}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

function goalBars(effort: Effort): Bar[] {
  const bars: Bar[] = effort.byGoal.map((g) => ({
    key: g.goal === null ? 'none' : String(g.goal),
    name:
      g.goal === null ? (
        'No goal'
      ) : (
        <>
          <Ref to={`issue:${g.goal}`} /> {g.title}
          {g.rank !== null && (
            <span className="cn-ins-rk" title={g.flagged ? 'You put it first' : 'Its place in the ranking'}>
              {ordinal(g.rank)}
              {g.flagged && ' ★'}
            </span>
          )}
        </>
      ),
    agentMs: g.agentMs,
    costUsd: g.costUsd,
    tone: 0,
  }));
  if (effort.rest !== null)
    bars.push({
      key: 'rest',
      name: `${effort.rest.goals} more`,
      agentMs: effort.rest.agentMs,
      costUsd: effort.rest.costUsd,
      tone: 3,
    });
  return bars;
}

const KIND_NAMES = { feature: 'New features', bug: 'Bug fixes', rework: 'Rework' } as const;
const KIND_TONES = { feature: 0, bug: 1, rework: 2 } as const;

function EffortSection({ effort }: { effort: Effort }): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">
        Where the effort went{' '}
        <small>
          {parts(`${agentTime(effort.total.agentMs)} agent time`, money(effort.total.costUsd))}
          {effort.fallbackMs > 0 &&
            ` · ${agentTime(effort.fallbackMs)} of it counted from start to end, before running time was recorded`}
        </small>
      </h3>
      <div className={effort.byModule === null ? 'cn-ins-grid2' : 'cn-ins-grid3'}>
        <Bars title="By goal" bars={goalBars(effort)} />
        {effort.byModule !== null && (
          <Bars
            title="By module"
            bars={effort.byModule.map((m) => ({
              key: m.module ?? 'none',
              name: m.module ?? 'no module',
              agentMs: m.agentMs,
              costUsd: m.costUsd,
              tone: 1,
            }))}
          />
        )}
        <Bars
          title="By kind of work"
          bars={effort.byKind.map((k) => ({
            key: k.kind,
            name: KIND_NAMES[k.kind],
            agentMs: k.agentMs,
            costUsd: k.costUsd,
            tone: KIND_TONES[k.kind],
          }))}
        />
      </div>
    </section>
  );
}

const COST_WORDS = { agent: 'agent time', parked: 'parked', at_risk: 'at risk' } as const;

function FindingCostView({ cost }: { cost: Finding['cost'] }): JSX.Element {
  const small = cost.costUsd !== null ? money(cost.costUsd) : cost.note;
  if (cost.agentMs === 0 && cost.note !== null)
    return (
      <div className="cn-ins-cost">
        <div className="cn-ins-cost-t">{cost.note}</div>
      </div>
    );
  return (
    <div className="cn-ins-cost">
      <div className="cn-ins-cost-t">
        {agentTime(cost.agentMs)} {COST_WORDS[cost.kind]}
      </div>
      {small !== null && small !== '' && <div className="cn-ins-cost-m">{small}</div>}
    </div>
  );
}

function FindingActionButton({
  finding,
  action,
  primary,
  onAct,
}: {
  finding: Finding;
  action: FindingAction;
  primary: boolean;
  onAct: FindingActHandler;
}): JSX.Element {
  const [state, setState] = useState<{ busy: boolean; said: string | null }>({ busy: false, said: null });
  const press = (): void => {
    setState({ busy: true, said: null });
    onAct(finding, action).then(
      (said) => setState({ busy: false, said }),
      (err: unknown) => setState({ busy: false, said: err instanceof Error ? err.message : String(err) }),
    );
  };
  return (
    <span className="cn-ins-act">
      <Button
        tone={primary ? 'primary' : undefined}
        size="small"
        usage={{ counted: 'insights.accept' }}
        disabled={state.busy}
        title={action.ticket === null ? undefined : `Files “${action.ticket.title}” for the fleet to pick up`}
        onClick={press}
      >
        {action.label}
      </Button>
      {action.goal !== null && (
        <span className="cn-refs">
          <Ref to={`issue:${action.goal}`} />
        </span>
      )}
      {state.said !== null && <span className="cn-ins-quiet">{state.said}</span>}
    </span>
  );
}

function FindingView({
  finding,
  now,
  onAct,
}: {
  finding: Finding;
  now: number;
  onAct: FindingActHandler;
}): JSX.Element {
  return (
    <div className="cn-ins-finding">
      <div>
        {finding.lines.map((line, i) => (
          <div key={`${line.check}-${i}`} className="cn-ins-finding-line">
            <div className="cn-ins-what">
              {i === 0 && finding.goal !== null && (
                <>
                  <Ref to={`issue:${finding.goal}`} />{' '}
                </>
              )}
              {line.sentence}
            </div>
            {line.filer !== null && (
              <div className="cn-ins-why">
                filed by {line.filer.name}
                {line.filer.goal !== null && (
                  <span className="cn-refs">
                    <Ref to={`issue:${line.filer.goal}`} />
                  </span>
                )}
              </div>
            )}
            {(line.detail !== null || line.goals.length > 0) && (
              <div className="cn-ins-why">
                {line.detail}
                {line.goals.length > 0 && (
                  <span className="cn-refs">
                    {line.goals.map((goal) => (
                      <Ref key={goal} to={`issue:${goal}`} />
                    ))}
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <FindingCostView cost={finding.cost} />
      <div className="cn-ins-acts">
        {finding.actions.map((action, i) => (
          <FindingActionButton key={action.id} finding={finding} action={action} primary={i === 0} onAct={onAct} />
        ))}
        <span className="cn-ins-by">
          {finding.acted !== null && `acted ${relTime(finding.acted.at, now)} · `}filed by{' '}
          {[...new Set(['LubbDubb', ...finding.lines.flatMap((l) => (l.filer === null ? [] : [l.filer.name]))])].join(
            ' · ',
          )}
        </span>
      </div>
    </div>
  );
}

function FindingsSection({
  findings,
  now,
  onAct,
}: {
  findings: Page['findings'];
  now: number;
  onAct: FindingActHandler;
}): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">
        Findings <small>ranked by the agent time they cost</small>
      </h3>
      <div className="cn-ins-card cn-ins-findings">
        {findings.length === 0 && <p className="cn-ins-none">Nothing to change this week.</p>}
        {findings.map((finding) => (
          <FindingView key={finding.subject} finding={finding} now={now} onAct={onAct} />
        ))}
      </div>
    </section>
  );
}

function FineSection({ fine }: { fine: Page['fine'] }): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">Checked and fine</h3>
      <div className="cn-ins-card cn-ins-fine">
        {fine.length === 0 && <div>Nothing was checked this week.</div>}
        {fine.map((check) => (
          <div key={check.key}>
            <b aria-hidden="true">✓</b>
            {check.line}
          </div>
        ))}
      </div>
    </section>
  );
}

function RecordsSection({ records }: { records: readonly RecordTable[] }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <div className="cn-ins-card cn-ins-records">
        <FoldToggle subject="insights" open={open} onToggle={setOpen} label="Records" logClose={false} />
        {open && (
          <div className="cn-ins-recs">
            {records.length === 0 && <p className="cn-ins-quiet">No records this week.</p>}
            {records.map((table) => (
              <RecordView key={table.key} table={table} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function RecordView({ table }: { table: RecordTable }): JSX.Element {
  const shown = table.rows.slice(0, RECORD_ROWS);
  return (
    <div className="cn-ins-rec">
      <div className="cn-ins-rec-head">
        <h4>{table.title}</h4>
        <span className="cn-ins-quiet">
          {table.rows.length > shown.length
            ? `the first ${shown.length} of ${table.rows.length} rows`
            : `${table.rows.length} rows`}
        </span>
        <Button
          ghost
          size="small"
          usage="insights.send"
          title={`Every row of ${table.title.toLowerCase()} as CSV`}
          onClick={() => saveCsv(`lubbdubb-${table.key}`, [table.columns, ...table.rows])}
        >
          .csv
        </Button>
      </div>
      <div className="cn-ins-scroll">
        <table className="cn-ins-table">
          <thead>
            <tr>
              {table.columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j} className={typeof cell === 'number' ? 'num' : undefined}>
                    {cell ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
