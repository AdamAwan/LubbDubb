import { useState } from 'react';
import type { JSX, RefObject } from 'react';
import { nextPulseIn, type CockpitView } from '../view/viewModel.js';
import type { CockpitActions, ConsoleTab } from '../cockpit/actions.js';
import { BareButton } from '../components/button.js';
import { FleetControl } from '../components/FleetControl.js';
import { Icon } from '../components/icons.js';
import { Tip, useTip } from '../components/tip.js';
import { PulseTipBody } from './PulseTip.js';
import { Logo } from '../components/Logo.js';
import { ExtLink } from '../components/util.js';
import { ControlButton } from '../components/controls.js';
import { RaiseIssueModal } from '../components/RaiseIssueModal.js';
import { DesktopLink } from '../components/DesktopLink.js';
import { questionPrompt } from '../cockpit/desktopLink.js';
import { untriagedCount } from '../worldBuckets.js';
import { prsOnYou } from '../view/prsOnYou.js';
import { tabUsage } from '../cockpit/usage.js';
import { useNow, useThemeUnsaved } from '../hooks.js';
import { ListenPill } from './listenControls.js';
import { environmentsReading, menuEntries, usageReading } from './topBarReadings.js';
import type { LocalQueueGlance } from '../types.js';

// → docs/spec/cockpit.md

export const NAV_TABS: readonly ConsoleTab[] = [
  'home',
  'needs',
  'prs',
  'feed',
  'tickets',
  'watch',
  'local',
  'inbox',
  'insights',
];

const NEW_ISSUE_URL = 'https://github.com/AdamAwan/LubbDubb/issues/new';

export const TAB_LABEL: Record<ConsoleTab, string> = {
  home: 'Home',
  needs: 'Needs you',
  prs: 'PRs',
  tickets: 'Tickets',
  features: 'Features',
  bots: 'Bot PRs',
  handled: 'Handled for you',
  inbox: 'Sources',
  errors: 'Errors',
  insights: 'Insights',
  watch: 'Watch',
  local: 'Local',
  pets: 'Pets',
  config: 'Config',
  feed: 'Orchestrator',
};

function Nav({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const goal = view.goalPage;
  const go = (tab: ConsoleTab) => () => {
    actions.selectGoal(null);
    actions.openTab(tab);
  };

  return (
    <nav className="cn-nav">
      {NAV_TABS.map((tab) => {
        const badge = navBadge(tab, view);
        return (
          <BareButton
            key={tab}
            usage={tabUsage(tab)}
            className={goal === null && view.tab === tab ? 'cn-on' : ''}
            onClick={go(tab)}
            {...(badge === null ? {} : { title: badge.title })}
          >
            {TAB_LABEL[tab]}
            {badge !== null && (
              <i className={badge.urgent === true ? 'cn-badge cn-badge-urgent' : 'cn-badge'}>
                {badge.urgent === true ? `${String(badge.count)} urgent` : badge.count}
              </i>
            )}
          </BareButton>
        );
      })}
    </nav>
  );
}

function navBadge(tab: ConsoleTab, view: CockpitView): { count: number; title: string; urgent?: boolean } | null {
  if (tab === 'tickets') {
    const count = untriagedCount(view.state.world.issues, view.state.config.watchLabel);
    return count === 0 ? null : { count, title: `${count} untriaged — nothing has said whether the fleet works these` };
  }
  if (tab === 'needs') {
    const count = view.needsYou.filter((r) => r.priority !== undefined).length;
    return count === 0 ? null : { count, title: `${count} urgent — handle these first`, urgent: true };
  }
  if (tab === 'prs') {
    const count = prsOnYou(view.state.world.pullRequests).length;
    return count === 0 ? null : { count, title: `${count} waiting on you` };
  }
  return null;
}

function Ident({ view }: { view: CockpitView }): JSX.Element {
  return (
    <div className="cn-ident" title={view.connected ? 'LubbDubb — connected' : 'LubbDubb — the link is down'}>
      <Logo alive={view.connected} />
      <span className="cn-wordmark">
        Lubb<b>Dubb</b>
      </span>
    </div>
  );
}

function Asks({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const [composing, setComposing] = useState(false);

  const canCompose = view.connected;

  return (
    <div className="cn-asks">
      {canCompose ? (
        <ControlButton
          icon="bug"
          usage="ticket.expand"
          title="Write an issue about LubbDubb and file it on its own tracker, without leaving the cockpit"
          onClick={() => setComposing(true)}
        >
          Issue!
        </ControlButton>
      ) : (
        <ExtLink href={NEW_ISSUE_URL} control usage="ticket.open" title="Raise an issue on the LubbDubb repo">
          <Icon name="bug" />
          Issue! ↗
        </ExtLink>
      )}
      {/* The bar's second way out, and the one that answers rather than files.
          Most of what arrives as an issue about the fleet is not a fault in it —
          it is "why has this not moved", which the harness's own record answers in
          a sentence and which nobody asks because asking meant opening a client,
          finding the checkout and remembering the skill. This is that, as a
          control: a `DesktopLink` onto the repository the fleet works, with
          `/lubbdubb ` in the composer and the question left to the operator.

          The one deep link that says `Question?` rather than `Open in Claude
          Code`. The other five are drawn beside the thing they open and are named
          for the destination for that reason; this one addresses nothing, and the
          destination is not the offer — named for it, it read as a developer's
          control parked between `Issue!` and the usage meters rather than as the
          invitation to ask. The questions it is for are in the title, which is the
          only place a label of one word can put them.

          Unconditional, like every other deep link: it reaches only the machine
          the browser is on, and `DesktopLink` puts the command in the title for
          exactly the operator it cannot reach. */}
      <DesktopLink
        usage="fleet.open"
        control
        folder={view.state.config.desktopFolder}
        prompt={questionPrompt()}
        label="Question?"
        ready="waiting for your question"
        explain="so you can ask why something has not been picked up, what a goal is doing or what any of this means — answered from the harness’s own record of the work, and said so when the record is silent."
      />
      {composing && (
        <RaiseIssueModal
          probe={actions.probeFilingTarget}
          fallbackUrl={NEW_ISSUE_URL}
          onSubmit={actions.raiseIssue}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}

function Environments({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element | null {
  const readings = view.state.environmentHealth ?? [];
  if (readings.length === 0) return null;
  const reading = environmentsReading(readings, view.now);
  if (reading.quiet) return null;
  const title = `${reading.title} Open the readings.`;
  return (
    <BareButton
      usage={{ counted: 'environment.view' }}
      className={`cn-read cn-act cn-env-${reading.tone ?? 'watch'}`}
      onClick={() => actions.openPanel('environments')}
      title={title}
      aria-label={title}
    >
      <span>Env</span>
      <b>{reading.value}</b>
      <i className="cn-chev">›</i>
    </BareButton>
  );
}

function Scan({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const now = useNow(1000);
  const tip = useTip();
  const next = nextPulseIn(view.state.config.heartbeatIntervalMs, view.lastPulseAt, now);
  const stopped = view.pulseHeld || view.state.control.paused;
  const reading = view.pulseHeld ? 'held' : view.state.control.paused ? 'paused' : `${next}s`;
  const title = view.pulseHeld
    ? 'Scan held: agents from the previous run need a recovery decision — press to try one anyway'
    : view.state.control.paused
      ? 'Scan paused — press to run one now'
      : `Next scan in about ${next} seconds — press to run one now`;
  return (
    <BareButton
      usage="scan.create"
      className={`cn-countdown ${stopped ? 'cn-quiet' : ''}`}
      onClick={() => void actions.pulse()}
      buttonRef={tip.anchor as RefObject<HTMLButtonElement | null>}
      onMouseEnter={tip.open}
      onFocus={tip.open}
      onMouseLeave={tip.close}
      onBlur={tip.close}
      aria-label={title}
    >
      {reading}
      {tip.at !== null && (
        <Tip at={tip.at}>
          <PulseTipBody pulse={view.state.pulse} heading={title} now={now} />
        </Tip>
      )}
    </BareButton>
  );
}

/* With the local queue on, the chip is the queue's and opens its tab. → docs/spec/local-queue.md#in-the-cockpit */
function LocalChip({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const queue = view.state.localQueue;
  return queue === null ? (
    <LocalRun view={view} actions={actions} />
  ) : (
    <LocalQueueChip queue={queue} actions={actions} />
  );
}

function LocalRun({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const run = view.state.localRun;
  const live = run !== null && run.live;
  const number = run === null ? null : originIssueNumber(run.originRef);
  const stale = live && run.freshness !== null && run.freshness.behindTip !== null && run.freshness.behindTip > 0;
  const title = live
    ? `Goal #${String(number)} is running locally${run.url === null ? '' : ` on ${run.url}`}${stale ? ' · behind the branch tip' : ''} — open to stop it or swap goals`
    : run === null
      ? 'Nothing has been run locally — open to start a goal on this machine'
      : `Nothing is running locally; the last attempt ${run.status === 'failed' ? 'did not start' : 'was stopped'} — open for the reason`;
  return (
    <BareButton
      usage={{ counted: 'local-run.view' }}
      className={`cn-sub cn-act ${live ? '' : 'cn-quiet'} ${stale ? 'cn-stale' : ''}`}
      onClick={() => actions.openPanel('localRun')}
      title={title}
      aria-label={title}
    >
      <span>Local</span>
      <b>{live && number !== null ? `#${String(number)}` : 'off'}</b>
    </BareButton>
  );
}

function LocalQueueChip({ queue, actions }: { queue: LocalQueueGlance; actions: CockpitActions }): JSX.Element {
  const running = queue.running === null ? 'nothing running' : `#${String(queue.running)}`;
  const title = `Local queue: ${queue.running === null ? 'nothing running' : `goal #${String(queue.running)} is running`} · ${String(queue.waiting)} waiting${queue.paused ? ' · paused' : ''} — open the Local tab`;
  return (
    <BareButton
      usage={{ counted: 'local-run.view' }}
      className={`cn-sub cn-act ${queue.running === null ? 'cn-quiet' : ''}`}
      onClick={() => actions.openTab('local')}
      title={title}
      aria-label={title}
    >
      <span>Local</span>
      <b>
        {queue.paused ? 'paused' : running}
        {queue.waiting > 0 ? ` · ${String(queue.waiting)} waiting` : ''}
      </b>
    </BareButton>
  );
}

/* Present whenever an environment declares a tenant command, so what is configured
   is one click away; it reads as running only while one is. The live output is
   in the panel. → docs/spec/remote-validation.md#what-the-gate-shows-while-it-runs */
function Tenants({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element | null {
  const commands = view.state.tenantCommands;
  if (commands.length === 0) return null;
  const running = commands.filter((c) => c.preparation !== null && c.preparation.finishedAt === null);
  const one = running.length === 1 ? running[0]!.preparation! : null;
  const failed = running.length === 0 && commands.some((c) => c.preparation !== null && c.preparation.ok !== true);
  const mins = one === null ? 0 : Math.floor(Math.max(0, view.now - new Date(one.startedAt).getTime()) / 60_000);
  const label = one === null ? 'Tenants' : one.call === 'ensure' ? 'Provision' : 'Reseed';
  const value =
    one !== null
      ? `${one.environment} · ${String(mins)}m`
      : running.length > 1
        ? `${String(running.length)} running`
        : String(commands.length);
  const title =
    running.length > 0
      ? `${running.map((c) => c.environment).join(', ')}: a tenant command is running — open to watch its output`
      : `Tenant commands on ${commands.map((c) => c.environment).join(', ')}${failed ? ' · the last run on one failed or ended unknown' : ''} — open to see what is configured and how the last run ended`;
  return (
    <>
      <i className="cn-pill-sep" />
      <BareButton
        usage={{ counted: 'environment.view' }}
        className={`cn-sub cn-act ${running.length > 0 ? '' : 'cn-quiet'} ${failed ? 'cn-stale' : ''}`}
        onClick={() => actions.openPanel('tenants')}
        title={title}
        aria-label={title}
      >
        <span>{label}</span>
        <b>{value}</b>
      </BareButton>
    </>
  );
}

function Usage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const reading = usageReading(view.state.usage, view.now);
  const tone = reading.tone === 'quiet' ? 'cn-quiet' : reading.tone === 'plain' ? '' : `cn-usage-${reading.tone}`;
  const stale = reading.age === null ? '' : 'cn-usage-old';
  const title = `${reading.title} Open for what spent it.`;
  return (
    <BareButton
      usage={{ counted: 'insights.view' }}
      className={`cn-sub cn-act ${tone} ${stale}`}
      onClick={() => actions.openInsights()}
      title={title}
      aria-label={title}
    >
      {/* The chip's own name is gone — `62%` on this bar is the account, and nothing
          else here is a percentage — but each window keeps a two-character tag.
          Position alone was tried and is not enough: the pair is always five-hour
          then weekly, but an operator glancing at one number cannot tell which they
          landed on, and "which window is that" is the whole question the chip
          answers. The tag is the smallest thing that settles it — 9px, faint, and
          set as a superscript so it costs the strip no width. */}
      {reading.cost === null ? (
        <i className="cn-usage-pair">
          {reading.slots.map((slot, i) => (
            <i key={slot.label} className={`cn-usage-win ${slot.binds ? 'cn-binds' : ''}`}>
              {i > 0 && (
                <i className="cn-usage-sep" aria-hidden="true">
                  /
                </i>
              )}
              <b>{slot.value}</b>
              <em>{slot.label}</em>
            </i>
          ))}
        </i>
      ) : (
        <b>{reading.cost}</b>
      )}
      {/* A stale reading is said in the *weight*, not in a second figure beside the
          first. `11m ago` beside `62% / 30%` is three numbers where the chip has two
          measurements, and the one an operator does not want is the one that changes
          every minute. The sentence is still in the `title`. */}
    </BareButton>
  );
}

function originIssueNumber(originRef: string): number | null {
  const m = /^issue:(\d+)$/.exec(originRef);
  return m ? Number(m[1]) : null;
}

function BarMenu({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const [open, setOpen] = useState(false);
  const entries = menuEntries(view, actions, useThemeUnsaved());
  const flagged = entries.some((entry) => entry.tone !== null || entry.pending === true);
  const title = flagged ? 'More — something in here wants a look' : 'More — faults, launch, build, record and config';
  return (
    <div
      className="cn-menu-wrap"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <BareButton
        usage={open ? 'menu.close' : 'menu.expand'}
        className={`cn-read cn-act cn-icon ${flagged ? 'cn-menu-flag' : ''} ${open ? 'cn-on' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        title={title}
        aria-label={title}
      >
        <Icon name="menu" size={15} />
      </BareButton>
      {open && (
        <div className="cn-menu" role="menu">
          {entries.map((entry) => (
            <BareButton
              key={entry.key}
              usage={entry.usage}
              role="menuitem"
              className={`cn-menu-row ${entry.quiet ? 'cn-quiet' : ''} ${entry.pending === true ? 'cn-pending' : ''} ${
                entry.tone === null ? '' : `cn-tone-${entry.tone}`
              }`}
              title={entry.title}
              onClick={() => {
                setOpen(false);
                entry.onPick();
              }}
            >
              <Icon name={entry.icon} size={14} />
              <span>{entry.label}</span>
              {entry.value !== null && <b>{entry.value}</b>}
              <i className="cn-chev">›</i>
            </BareButton>
          ))}
        </div>
      )}
    </div>
  );
}

export function TopBar({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { state } = view;
  const [more, setMore] = useState(false);
  const health = state.environmentHealth ?? [];
  const flagged =
    menuEntries(view, actions, useThemeUnsaved()).some((entry) => entry.tone !== null || entry.pending === true) ||
    (health.length > 0 && !environmentsReading(health, view.now).quiet);

  if (!view.connected) {
    return (
      <div className="cn-bar">
        <Ident view={view} />
        <div className="cn-read">
          <span>Link</span>
          <b>offline</b>
        </div>
        {/* The offline bar keeps them, and the socket being down is the moment they
            matter most: `Asks` falls back to the tracker's own form when it cannot
            compose, which is the whole reason that fallback exists. */}
        <div className="cn-reads">
          <Asks view={view} actions={actions} />
        </div>
      </div>
    );
  }

  return (
    <div className={`cn-bar ${more ? 'cn-bar-open' : ''}`}>
      <Ident view={view} />
      <BareButton
        usage={more ? 'menu.close' : 'menu.expand'}
        className={`cn-read cn-act cn-bar-more ${more ? 'cn-on' : ''} ${flagged && !more ? 'cn-menu-flag' : ''}`}
        aria-expanded={more}
        onClick={() => setMore((was) => !was)}
        title={more ? 'Hide the fleet controls and readings' : 'Show the fleet controls and readings'}
      >
        <span>Fleet</span>
        <b>{state.control.paused ? 'paused' : `${view.live.length}/${state.control.cap}`}</b>
        <i className="cn-chev">{more ? '⌃' : '⌄'}</i>
      </BareButton>
      <div className="cn-sep" />

      <Nav view={view} actions={actions} />

      <div className="cn-sep" />

      {/* One gauge read left to right: what the fleet is allowed to do, and when it
          next gets to decide. The countdown is inside this reading rather than a chip
          of its own because Pause is the control that stops the thing it is counting
          down to — see {@link Scan}. */}
      <div className="cn-read cn-cap">
        <span>Fleet</span>
        <FleetControl live={view.live.length} cap={state.control.cap} paused={state.control.paused} />
        <Scan view={view} actions={actions} />
      </div>

      {/* Only when it has something to say — see {@link Environments}. */}
      <Environments view={view} actions={actions} />

      <div className="cn-reads">
        <ListenPill view={view} />
        <Asks view={view} actions={actions} />
        {/* One pill, two readings — three where an environment declares a tenant
            command. Each is a gauge of *this machine and this account* rather than
            of the work — what the allowance has left, whether anything is up
            locally, and whether a tenant command is running — and each is short. Two boxes around six characters was more chrome than reading; one
            box with a rule down the middle is the same two ways-in at half the
            width. Each half still opens its own surface, which is why they are two
            buttons and not one. */}
        <div className="cn-read cn-pill">
          <Usage view={view} actions={actions} />
          <i className="cn-pill-sep" />
          <LocalChip view={view} actions={actions} />
          <Tenants view={view} actions={actions} />
        </div>
        {/* Everything that is not a gauge, behind one button. Usage and Local stay
            on the strip because each is a number that moves on its own and is
            glanced at; the six inside are counts that are usually zero and ways-in
            that are aimed at, and a strip carrying all eight wrapped to two rows on
            a laptop. See {@link menuEntries}. */}
        <BarMenu view={view} actions={actions} />
      </div>
    </div>
  );
}
