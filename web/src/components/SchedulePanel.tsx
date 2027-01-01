import { useState } from 'react';
import { Text, Textarea, TextInput } from '@mantine/core';
import { api } from '../api.js';
import type { JobSchedule } from '../types.js';
import { AsyncButton, SubmitButton, useAsyncAction } from './AsyncButton.js';
import { ConfirmButton } from './ConfirmButton.js';
import { relTime } from './util.js';
import { Button } from './button.js';
import { HeadRow } from './panel.js';
import { Card, CardHead } from './kit.js';
import { KindSelect } from './LaunchPanel.js';
import { useNow } from '../hooks.js';

// → docs/spec/cockpit.md

const EXAMPLES = [
  { cron: '0 9 * * 1-5', label: 'weekdays at 09:00' },
  { cron: '0 3 * * *', label: 'every night at 03:00' },
  { cron: '0 9 * * 1', label: 'Mondays at 09:00' },
  { cron: '0 */4 * * *', label: 'every 4 hours' },
];

function untilTime(iso: string, now: number): string {
  const secs = Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000));
  if (secs < 60) return `in ${secs}s`;
  if (secs < 3600) return `in ${Math.round(secs / 60)}m`;
  if (secs < 86_400) return `in ${Math.round(secs / 3600)}h`;
  return `in ${Math.round(secs / 86_400)}d`;
}

function NextRun({ at }: { at: string }) {
  const now = useNow(1000);
  return <>{untilTime(at, now)}</>;
}

function CronField({ cron, onCron }: { cron: string; onCron: (cron: string) => void }) {
  return (
    <>
      <div className="sched-cron">
        <TextInput
          className="sched-cron-input"
          styles={{ input: { fontFamily: 'var(--cn-mono)' } }}
          value={cron}
          spellCheck={false}
          aria-label="cron expression"
          placeholder="minute hour day-of-month month day-of-week"
          onChange={(e) => onCron(e.target.value)}
        />
        <Text span fz="sm" c="dimmed" title="Cron fields are read in the timezone the harness process runs in">
          local time
        </Text>
      </div>
      <ul className="sched-examples">
        {EXAMPLES.map((example) => (
          <li key={example.cron}>
            <Button ghost size="small" usage="schedule.edit" onClick={() => onCron(example.cron)}>
              <code>{example.cron}</code> {example.label}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

function ScheduleList({ schedules, onChanged }: { schedules: JobSchedule[]; onChanged: () => void }) {
  return (
    <ul className="pn-list">
      {schedules.map((schedule) => (
        <li key={schedule.id} className={schedule.enabled ? 'pn-row' : 'pn-row sched-off'}>
          <span className="pn-body">
            <Text span fz="md" fw={600} title={schedule.prompt}>
              {schedule.title}
            </Text>
            <Text span fz="sm" c="dimmed">
              <code title="Read in the harness's own timezone">{schedule.cron}</code> · {schedule.kind} agent ·{' '}
              {/* The two things a standing intention is judged on. A disabled one
                  says so instead of showing a next run it does not have. */}
              <span title={schedule.nextRunAt ?? 'not scheduled'}>
                {!schedule.enabled ? 'paused' : schedule.nextRunAt ? <NextRun at={schedule.nextRunAt} /> : 'never'}
              </span>{' '}
              ·{' '}
              <span title="When it last queued a job">
                {schedule.lastFiredAt ? `ran ${relTime(schedule.lastFiredAt)}` : 'never run'}
              </span>
            </Text>
          </span>
          <span className="pn-acts">
            <AsyncButton
              size="small"
              usage={{ counted: 'job.create' }}
              onClick={() => api.runSchedule(schedule.id).then(onChanged)}
              title="Queue this schedule's job now, without moving its next run"
            >
              Run now
            </AsyncButton>
            <AsyncButton
              ghost
              size="small"
              usage={schedule.enabled ? 'schedule.stop' : 'schedule.undo'}
              onClick={() => api.updateSchedule(schedule.id, { enabled: !schedule.enabled }).then(onChanged)}
              title={schedule.enabled ? 'Stop firing, keep the recurrence' : 'Start firing again from now'}
            >
              {schedule.enabled ? 'Pause' : 'Resume'}
            </AsyncButton>
            <ConfirmButton
              ghost
              size="small"
              usage="schedule.abandon"
              label="Delete"
              confirmLabel="Delete?"
              title="Forget this recurrence — the jobs it already queued are untouched"
              onConfirm={() => api.deleteSchedule(schedule.id).then(onChanged)}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SchedulePanel({ schedules, onChanged }: { schedules: JobSchedule[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [cron, setCron] = useState('0 9 * * 1-5');
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<'code' | 'desk'>('code');
  const [error, setError] = useState<string | null>(null);
  const submit = useAsyncAction();

  const create = async () => {
    const text = prompt.trim();
    if (!text) return;
    try {
      await api.createSchedule({ cron: cron.trim(), prompt: text, kind });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the schedule');
      throw err;
    }
    setPrompt('');
    setError(null);
    onChanged();
  };

  return (
    <Card>
      <CardHead
        title="Schedules"
        note={
          schedules.length > 0
            ? `${schedules.filter((s) => s.enabled).length} running, each queues a brief on a clock`
            : undefined
        }
      >
        <Button
          size="small"
          ghost={open}
          usage={open ? 'schedule.close' : 'schedule.expand'}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Close' : 'New schedule'}
        </Button>
      </CardHead>

      {open && (
        <form
          className="launch-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit.run(create);
          }}
        >
          <CronField cron={cron} onCron={setCron} />
          <Textarea
            aria-label="What should run"
            placeholder="Describe what should run — e.g. “Review the open PRs for anything stale and comment on each.”"
            value={prompt}
            rows={3}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void submit.run(create);
              }
            }}
          />
          {error && (
            <p className="launch-error" role="alert">
              {error}
            </p>
          )}
          <HeadRow>
            <KindSelect kind={kind} onKind={setKind} />
            <SubmitButton phase={submit.phase} tone="primary" usage="schedule.create">
              Save schedule
            </SubmitButton>
          </HeadRow>
        </form>
      )}

      {schedules.length > 0 && <ScheduleList schedules={schedules} onChanged={onChanged} />}
    </Card>
  );
}
