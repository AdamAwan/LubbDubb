import { useState, type CSSProperties } from 'react';
import { NativeSelect, Switch, Text, Textarea, TextInput } from '@mantine/core';
import { isStateColour } from '../stateColour.js';
import { ColourField } from './ColourField.js';
import type { RunningConfigEntry } from '../types.js';
import { Button } from './button.js';
import { HeadRow } from './panel.js';
import { Tag } from './tag.js';
import { rawOf, readColourMap } from './configEntries.js';

export interface Draft {
  raw: string;
  error: string | null;
}

export function Row({
  entry,
  draft,
  staged,
  states,
  required,
  onEdit,
  onReset,
  onUndo,
}: {
  entry: RunningConfigEntry;
  draft: Draft | undefined;
  staged: 'set' | 'cleared' | null;
  states: readonly string[];
  required: boolean;
  onEdit: (raw: string) => void;
  onReset: () => void;
  onUndo: () => void;
}): React.JSX.Element {
  const locked = entry.env !== null || entry.access === 'fileOnly';
  const raw = draft?.raw ?? rawOf(entry.value);

  return (
    <div className="cfg-row">
      <div className="pn-body">
        <span className="cfg-name">
          <code className="cfg-key">{entry.path}</code>
          {required && (
            <Tag tone="red" fill>
              Needed
            </Tag>
          )}
        </span>
        <Text span fz="sm" c="dimmed">
          {entry.why}
        </Text>
      </div>

      <RowInput
        entry={entry}
        draft={draft}
        staged={staged}
        states={states}
        required={required}
        raw={raw}
        locked={locked}
        onEdit={onEdit}
      />

      <RowSource entry={entry} staged={staged !== null} />

      <div className="cfg-act">
        {staged ? (
          <Button ghost size="small" usage="config.undo" onClick={onUndo}>
            Undo
          </Button>
        ) : (
          !entry.isDefault &&
          !locked && (
            <Button ghost size="small" usage="config.undo" onClick={onReset}>
              Reset
            </Button>
          )
        )}
      </div>
    </div>
  );
}

function RowInput({
  entry,
  draft,
  staged,
  states,
  required,
  raw,
  locked,
  onEdit,
}: {
  entry: RunningConfigEntry;
  draft: Draft | undefined;
  staged: 'set' | 'cleared' | null;
  states: readonly string[];
  required: boolean;
  raw: string;
  locked: boolean;
  onEdit: (raw: string) => void;
}): React.JSX.Element {
  return (
    <div className="cfg-inwrap">
      {staged === 'cleared' ? (
        <Text span fz="sm" c="dimmed">
          {entry.fromProject ? 'will fall back to the project’s value' : 'will fall back to its default'}
        </Text>
      ) : (
        <Widget entry={entry} raw={raw} locked={locked} states={states} onEdit={onEdit} />
      )}
      {/* The suggestion is a button and never a value the form fills in: the
          whole point of an address nobody else writes to is that its owner
          typed it. Offered while the field is empty, whether or not anything
          requires it yet. */}
      {entry.suggestion !== undefined && raw === '' && !locked && staged !== 'cleared' && (
        <Button
          ghost
          size="small"
          usage="config.accept"
          className="cfg-suggest"
          onClick={() => onEdit(entry.suggestion ?? '')}
        >
          Use <code>{entry.suggestion}</code>
        </Button>
      )}
      <RowNotes entry={entry} draft={draft} staged={staged} required={required} raw={raw} />
    </div>
  );
}

function RowNotes({
  entry,
  draft,
  staged,
  required,
  raw,
}: {
  entry: RunningConfigEntry;
  draft: Draft | undefined;
  staged: 'set' | 'cleared' | null;
  required: boolean;
  raw: string;
}): React.JSX.Element {
  return (
    <>
      {required && (
        <span className="cfg-bad">
          {entry.requiredWhen?.path} is not “{entry.requiredWhen?.unless}”, so this one has to be set
        </span>
      )}
      {draft?.error && <span className="cfg-bad">{draft.error}</span>}
      {entry.ms && !draft?.error && staged !== 'cleared' && Number.isFinite(Number(raw)) && (
        <Text span fz="sm" c="dimmed">
          {humanizeMs(Number(raw))}
        </Text>
      )}
    </>
  );
}

/** Where the value came from, and when a change to it takes effect. Only a value somebody set is a tag. */
function RowSource({ entry, staged }: { entry: RunningConfigEntry; staged: boolean }): React.JSX.Element {
  const inherited = !staged && entry.env === null && entry.isDefault;
  const effect =
    entry.access === 'fileOnly' ? 'file only' : entry.env !== null ? 'locked' : entry.live ? 'now' : 'at restart';
  return (
    <div className="cfg-from">
      {staged ? (
        <Tag tone="amber" fill>
          Staged
        </Tag>
      ) : entry.env !== null ? (
        <Tag>env {entry.env}</Tag>
      ) : (
        !entry.isDefault && <Tag tone="blue">File</Tag>
      )}
      <span>{inherited ? `${entry.fromProject ? 'Project' : 'Default'} · ${effect}` : effect}</span>
    </div>
  );
}

const MULTILINE: ReadonlySet<string> = new Set(['stringList', 'json', 'colourMap', 'text']);

function Widget({
  entry,
  raw,
  locked,
  states,
  onEdit,
}: {
  entry: RunningConfigEntry;
  raw: string;
  locked: boolean;
  states: readonly string[];
  onEdit: (raw: string) => void;
}): React.JSX.Element {
  const mono = { input: { fontFamily: 'var(--cn-mono)' } };
  if (locked)
    return (
      <TextInput
        className="cfg-in"
        variant="unstyled"
        styles={MULTILINE.has(entry.type) ? mono : undefined}
        aria-label={entry.path}
        value={raw}
        readOnly
      />
    );
  if (entry.type === 'colourMap') {
    const map = readColourMap(raw);
    if (map) return <ColourMap map={map} states={states} onEdit={onEdit} />;
  }
  if (entry.type === 'boolean') {
    return (
      <Switch
        color="blue"
        aria-label={entry.path}
        label={raw === 'true' ? 'On' : 'Off'}
        checked={raw === 'true'}
        onChange={(e) => onEdit(String(e.target.checked))}
      />
    );
  }
  if (entry.type === 'enum') {
    return (
      <NativeSelect
        className="cfg-in"
        aria-label={entry.path}
        value={raw}
        data={entry.options ?? []}
        onChange={(e) => onEdit(e.target.value)}
      />
    );
  }
  if (MULTILINE.has(entry.type)) {
    return (
      <Textarea
        className="cfg-in-tall"
        styles={mono}
        aria-label={entry.path}
        value={raw}
        rows={entry.type === 'json' || entry.type === 'text' ? 4 : 3}
        onChange={(e) => onEdit(e.target.value)}
      />
    );
  }
  return (
    <TextInput
      className="cfg-in"
      aria-label={entry.path}
      inputMode={entry.type === 'number' ? 'numeric' : 'text'}
      value={raw}
      placeholder={entry.suggestion ?? ''}
      onChange={(e) => onEdit(e.target.value)}
    />
  );
}

const NEW_COLOUR = '#7fb3ff';

function ColourMap({
  map,
  states,
  onEdit,
}: {
  map: Readonly<Record<string, string>>;
  states: readonly string[];
  onEdit: (raw: string) => void;
}): React.JSX.Element {
  const [adding, setAdding] = useState('');
  const write = (next: Record<string, string>): void => onEdit(JSON.stringify(next, null, 2));

  const add = (): void => {
    const state = adding.trim();
    if (state === '' || Object.hasOwn(map, state)) return;
    setAdding('');
    write({ ...map, [state]: NEW_COLOUR });
  };

  const known = states.filter((state) => !Object.hasOwn(map, state));

  return (
    <div className="cfg-colours">
      {Object.entries(map).map(([state, colour]) => (
        <HeadRow key={state}>
          <ColourField
            value={colour}
            label={`Colour for ${state}`}
            valid={isStateColour(colour)}
            onChange={(next) => write({ ...map, [state]: next })}
          />
          <span className="cfg-state" style={{ '--tone': colour } as CSSProperties}>
            <Tag>{state}</Tag>
          </span>
          <Button
            ghost
            size="small"
            usage="config.edit"
            title={`Stop colouring "${state}" — it goes back to the reading it had before`}
            onClick={() => {
              const { [state]: _dropped, ...rest } = map;
              write(rest);
            }}
          >
            Remove
          </Button>
        </HeadRow>
      ))}

      <HeadRow className="cfg-colouradd">
        <TextInput
          className="cfg-in"
          aria-label="A state to colour"
          list="cfg-states"
          placeholder={known.length > 0 ? 'A state to colour…' : 'A state to colour'}
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
        />
        <datalist id="cfg-states">
          {known.map((state) => (
            <option key={state} value={state} />
          ))}
        </datalist>
        <Button size="small" usage="config.edit" disabled={adding.trim() === ''} onClick={add}>
          Add
        </Button>
        {Object.keys(map).length === 0 && (
          <Text span fz="sm" c="dimmed">
            Nothing is coloured — every state draws as it always has.
          </Text>
        )}
      </HeadRow>
    </div>
  );
}

function humanizeMs(ms: number): string {
  if (ms === 0) return 'off';
  for (const [unit, size] of [
    ['d', 86_400_000],
    ['h', 3_600_000],
    ['m', 60_000],
    ['s', 1000],
  ] as const) {
    if (ms >= size) return `${String(Math.round((ms / size) * 10) / 10)}${unit}`;
  }
  return `${ms}ms`;
}
