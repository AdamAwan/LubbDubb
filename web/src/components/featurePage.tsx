import type { JSX, ReactNode } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { CockpitView } from '../view/viewModel.js';
import type { FeatureHolds } from '../view/featureHolds.js';
import type { FeatureProgress, FeatureRollup } from '../types.js';
import { featureRoute, featureWaves, type RouteStation } from '../view/featurePage.js';
import { Signals, Why, Working } from './featureEvidence.js';
import { FeatureAccount, FeatureMarks } from './featureAccount.js';
import { Presence, Reach, Standing, wantsYou } from './featureBrief.js';
import { HoldRow } from './featureHoldList.js';
import { held, Sequence } from './featureOrder.js';
import { FleetLine, ProgressDetail, useFeatureProgress } from './featureProgress.js';
import { Children, Delivered, money } from './featureStories.js';
import { Collapsible } from './collapsible.js';
import { Page } from './Page.js';
import { Card, CardHead } from './kit.js';
import { DesktopLink } from './DesktopLink.js';
import { DiscussionPane } from './DiscussionPane.js';
import { featurePrompt } from '../cockpit/desktopLink.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';
import { relAge } from './util.js';

// → docs/spec/cockpit.md#the-feature-page

const SLOW_SHOWN = 3;

/**
 * One Feature, read top to bottom as the answer to "how is it going": the summariser's
 * headline, the stories as a route with you marked on it, what is asked of you, what users
 * will see first, whether what shipped is working, and why the Feature exists at all.
 * Everything else — every story, part and pull request — is folded underneath.
 */
export function FeatureOverview({
  card,
  view,
  actions,
  onAnswered,
}: {
  card: { rollup: FeatureRollup; holds: FeatureHolds };
  view: CockpitView;
  actions: CockpitActions;
  onAnswered: () => void;
}): JSX.Element {
  const { rollup: feature, holds } = card;
  const { progress, failed } = useFeatureProgress(feature.number, view.state.world);
  const stations = featureRoute(
    progress,
    feature.children,
    holds.you.map((h) => h.goal),
  );
  const stories = feature.children.map((c) => c.number);
  return (
    <Page
      width="reading"
      title={feature.title}
      count={
        <span className="cn-fpg-top">
          <i className={`cn-fb-hue f${feature.slot}`} aria-hidden="true" />
          <span className="cn-refs">
            <Ref to={`issue:${feature.number}`} />
          </span>
          {feature.workItemState !== null && <Tag>{feature.workItemState}</Tag>}
          <Presence agents={holds.agents} actions={actions} />
        </span>
      }
      actions={<FeatureMarks feature={feature} onChanged={onAnswered} />}
    >
      <Head feature={feature} view={view} />
      <Route stations={stations} feature={feature} loading={progress === null && !failed} />
      <NeedsYou feature={feature} holds={holds} view={view} actions={actions} onAnswered={onAnswered} />
      <div className="cn-fpg-pair">
        <UsersSee progress={progress} failed={failed} />
        <Slow feature={feature} holds={holds} progress={progress} view={view} actions={actions} />
      </div>
      <Working feature={feature.number} />
      <div className="cn-fpg-pair">
        <Why feature={feature.number} stories={stories} on={view.state.config.outcomes} />
        <Signals feature={feature.number} now={view.now} />
      </div>
      <Detail feature={feature} progress={progress} view={view} actions={actions} onAnswered={onAnswered} />
    </Page>
  );
}

function Head({ feature, view }: { feature: FeatureRollup; view: CockpitView }): JSX.Element {
  const attention = wantsYou(feature, view);
  const headline = feature.summary?.headline ?? null;
  return (
    <div className="cn-fpg-head">
      {headline !== null ? (
        <p className="cn-fpg-headline">{headline}</p>
      ) : (
        <p className="cn-fpg-headline cn-fpg-headline-none">
          {feature.counts.delivered} of {feature.counts.total} stories delivered
        </p>
      )}
      {feature.paused !== null && (
        <p className="cn-fb-restednote">
          Paused {relAge(feature.paused.since, view.now)} — nothing under it is picked up.
        </p>
      )}
      {attention !== null && feature.paused === null && <p className="cn-fb-attn">{attention}</p>}
      <Standing feature={feature} view={view} />
      <FeatureAccount summary={feature.summary} />
    </div>
  );
}

const STATION_WORD: Record<RouteStation['state'], string> = {
  done: 'Done',
  here: 'Being worked',
  stuck: 'Stuck',
  ahead: 'Not started',
};

function Route({
  stations,
  feature,
  loading,
}: {
  stations: readonly RouteStation[];
  feature: FeatureRollup;
  loading: boolean;
}): JSX.Element {
  const waves = featureWaves(stations);
  return (
    <Card>
      <CardHead title="The route to done" />
      <div className="cn-fpg-body">
        {waves.length === 0 ? (
          <p className="cn-fb-quiet">{loading ? 'Reading the order of work…' : 'No stories under this Feature yet.'}</p>
        ) : (
          <ol className="cn-fr-line">
            {waves.map((w) => (
              <li key={w.wave} className={`cn-fr-wave cn-fr-${w.state}`}>
                <span className="cn-fr-dot" aria-hidden="true" />
                <div className="cn-fr-head">
                  <span className="cn-fr-label">{waves.length > 1 ? `Wave ${w.wave + 1}` : 'Stories'}</span>
                  <span className="cn-fr-count">
                    {w.done} of {w.stations.length} done
                  </span>
                </div>
                <ul className="cn-fr-stories">
                  {w.stations.map((s) => (
                    <li key={s.number} className={`cn-fr-story cn-fr-${s.state}`}>
                      <span className="cn-fr-pip" aria-hidden="true" />
                      <span className="cn-refs">
                        <Ref to={`issue:${s.number}`} />
                      </span>
                      <span className="cn-fr-name">{s.title}</span>
                      {s.usersSee && <Tag tone="blue">Users see it here</Tag>}
                      {s.asks.map((n) => (
                        <span key={n} className="cn-fr-mark" title="Waiting on you — see Needs you">
                          {n}
                        </span>
                      ))}
                      <span className="cn-fr-state">{STATION_WORD[s.state]}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            <li className="cn-fr-wave cn-fr-end">
              <span className="cn-fr-dot" aria-hidden="true" />
              <div className="cn-fr-head">
                <span className="cn-fr-label">Done</span>
              </div>
            </li>
          </ol>
        )}
      </div>
      <div className="cn-fr-foot">
        <Reach reach={feature.reach} />
        <span>{money(feature.costUsd)}</span>
      </div>
    </Card>
  );
}

function NeedsYou({
  feature,
  holds,
  view,
  actions,
  onAnswered,
}: {
  feature: FeatureRollup;
  holds: FeatureHolds;
  view: CockpitView;
  actions: CockpitActions;
  onAnswered: () => void;
}): JSX.Element {
  const proposed = feature.sequence?.status === 'proposed';
  const count = holds.you.length + (proposed ? 1 : 0);
  return (
    <Card>
      <CardHead title="Needs you" count={count} />
      {count === 0 && <p className="cn-fpg-body cn-fb-quiet">Nothing here is waiting on you.</p>}
      {holds.you.map((hold, i) => (
        <HoldRow
          key={`${hold.kind}:${hold.ref ?? ''}:${hold.needId ?? hold.title}`}
          hold={hold}
          story={feature.children.find((s) => s.number === hold.goal) ?? null}
          now={view.now}
          actions={actions}
          mark={i + 1}
        />
      ))}
      {proposed && <Sequence feature={feature} view={view} onAnswered={onAnswered} lead={holds.you.length === 0} />}
    </Card>
  );
}

function UsersSee({ progress, failed }: { progress: FeatureProgress | null; failed: boolean }): JSX.Element {
  const first = progress?.firstVisible ?? null;
  return (
    <Card>
      <CardHead title="What users see first" />
      <div className="cn-fpg-body">
        {progress === null ? (
          <p className="cn-fb-quiet">
            {failed ? 'The order of work could not be read.' : 'Reading the order of work…'}
          </p>
        ) : first === null ? (
          <p className="cn-fb-quiet">No part is marked as one users can see, so the page cannot say when they will.</p>
        ) : (
          <>
            <p className="cn-fpg-big">{first.visible}</p>
            <p className="cn-fb-quiet">
              <Ref to={`issue:${first.story}`} /> {first.title}
              {first.flag !== null && <> · behind {first.flag}</>} ·{' '}
              {first.state === 'merged'
                ? 'already merged'
                : first.ahead === 0
                  ? 'nothing unfinished in front of it'
                  : `${first.ahead} unfinished ${first.ahead === 1 ? 'part' : 'parts'} to go`}
            </p>
          </>
        )}
      </div>
    </Card>
  );
}

function Slow({
  feature,
  holds,
  progress,
  view,
  actions,
}: {
  feature: FeatureRollup;
  holds: FeatureHolds;
  progress: FeatureProgress | null;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const rows = [...holds.fleet, ...holds.world];
  const shown = rows.slice(0, SLOW_SHOWN);
  return (
    <Card>
      <CardHead title="Slow, nothing for you to do" count={rows.length} />
      {progress !== null && <FleetLine fleet={progress.fleet} />}
      {rows.length === 0 ? (
        <p className="cn-fpg-body cn-fb-quiet">Nothing else is in the way.</p>
      ) : (
        shown.map((hold) => (
          <HoldRow
            key={`${hold.court}:${hold.kind}:${hold.ref ?? ''}:${hold.needId ?? hold.title}`}
            hold={hold}
            story={feature.children.find((s) => s.number === hold.goal) ?? null}
            now={view.now}
            actions={actions}
          />
        ))
      )}
      {rows.length > shown.length && (
        <p className="cn-fpg-body cn-fb-quiet">
          And {rows.length - shown.length} more, each on its story under Stories and pull requests
        </p>
      )}
    </Card>
  );
}

function Detail({
  feature,
  progress,
  view,
  actions,
  onAnswered,
}: {
  feature: FeatureRollup;
  progress: FeatureProgress | null;
  view: CockpitView;
  actions: CockpitActions;
  onAnswered: () => void;
}): JSX.Element {
  const answered = feature.sequence !== null && feature.sequence.status !== 'proposed';
  return (
    <div className="cn-fpg-more">
      <Fold title={`Stories and pull requests · ${feature.counts.total}`} open>
        <Children
          rows={feature.children}
          total={feature.counts.total}
          view={view}
          actions={actions}
          sequence={held(feature)}
        />
      </Fold>
      {(answered || feature.briefing.delivered.length > 0) && (
        <Fold title="Its order, and what landed">
          {answered && <Sequence feature={feature} view={view} onAnswered={onAnswered} />}
          {held(feature) === null && (
            <Delivered
              rows={feature.briefing.delivered}
              total={feature.briefing.deliveredTotal}
              now={view.now}
              actions={actions}
            />
          )}
        </Fold>
      )}
      {progress !== null && (
        <Fold title="Part by part">
          {progress.noAccount !== null && <p className="cn-fb-quiet">No account: {progress.noAccount}</p>}
          <ProgressDetail progress={progress} />
        </Fold>
      )}
      <Fold title="Discussion">
        <DiscussionPane number={feature.number} view={view} actions={actions} />
      </Fold>
      {view.state.config.desktopFolder !== '' && (
        <DesktopLink
          usage="feature.open"
          folder={view.state.config.desktopFolder}
          prompt={featurePrompt(feature.number)}
          ready="ready for your question"
          explain="answered from what the harness holds about this Feature — its account, its order, and where every story under it is up to."
        />
      )}
    </div>
  );
}

function Fold({ title, open, children }: { title: string; open?: boolean; children: ReactNode }): JSX.Element {
  return (
    <Collapsible subject="feature" look="panel" className="cn-fpg-fold" title={title} defaultOpen={open === true}>
      {children}
    </Collapsible>
  );
}
