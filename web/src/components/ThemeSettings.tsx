import { useEffect, useMemo, useState } from 'react';
import { Checkbox, Input } from '@mantine/core';
import {
  applyTheme,
  applyToken,
  isTokenValue,
  loadThemePrefs,
  PRESET_GROUPS,
  PRESETS,
  saveThemePrefs,
  setThemeUnsaved,
  type PresetId,
  type ThemePrefs,
} from '../cockpit/theme.js';
import { THEME_TOKENS, TOKEN_GROUPS, type ThemeToken, type TokenGroup } from '../cockpit/tokens.js';
import { ColourField } from './ColourField.js';
import { BareButton, Button } from './button.js';
import { Card, CardHead } from './kit.js';

// → docs/spec/cockpit.md

const SEARCH_HINT = 'Search by name, by what it is called, or by what it does';

function shownValue(token: ThemeToken, draft: Readonly<Record<string, string>>): string {
  const override = draft[token.name];
  if (override !== undefined) return override;
  if (typeof getComputedStyle !== 'function') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(token.name).trim();
}

function PresetPicker({ preset, onChoose }: { preset: PresetId; onChoose: (id: PresetId) => void }) {
  return (
    <>
      <div className="th-presets" role="radiogroup" aria-label="Theme">
        {PRESET_GROUPS.map((g) => (
          <div className="th-preset-group" key={g.ground}>
            <span className="th-preset-groupn">{g.label}</span>
            <div className="th-preset-tiles">
              {PRESETS.filter((p) => p.ground === g.ground).map((p) => (
                <BareButton
                  key={p.id}
                  usage="theme.edit"
                  role="radio"
                  aria-checked={preset === p.id}
                  className={`th-preset${preset === p.id ? ' on' : ''}`}
                  onClick={() => onChoose(p.id)}
                  title={p.blurb}
                >
                  {/* The swatches read their colours through the same declaration block
                      as the theme itself — `theme.css` gives every preset a
                      `[data-theme-swatch]` selector beside its `html[data-theme]` one —
                      so a card cannot show a palette its preset does not have. */}
                  <span className="th-sws" data-theme-swatch={p.id}>
                    <i className="th-sw" style={{ background: 'var(--bg)' }} />
                    <i className="th-sw" style={{ background: 'var(--panel)' }} />
                    <i className="th-sw" style={{ background: 'var(--text)' }} />
                    <i className="th-sw" style={{ background: 'var(--accent)' }} />
                  </span>
                  <b className="th-presetn">{p.label}</b>
                </BareButton>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="th-presetb">{PRESETS.find((p) => p.id === preset)?.blurb}</p>
    </>
  );
}

function TokenRow({
  token,
  draft,
  presetLabel,
  onSet,
  onReset,
}: {
  token: ThemeToken;
  draft: Readonly<Record<string, string>>;
  presetLabel: string;
  onSet: (value: string) => void;
  onReset: () => void;
}) {
  const value = shownValue(token, draft);
  const set = draft[token.name] !== undefined;
  return (
    <div className={`th-row${set ? ' set' : ''}`}>
      <span className="th-label">{token.label}</span>
      <span className="th-why">{token.why}</span>
      <code className="th-name">{token.name}</code>
      <span className="th-pick">
        {token.kind === 'colour' ? (
          <ColourField
            value={value}
            label={token.label}
            valid={!set || isTokenValue(token.name, value)}
            onChange={onSet}
          />
        ) : (
          <Input
            size="xs"
            className="th-text"
            error={set && !isTokenValue(token.name, value)}
            aria-label={token.label}
            value={value}
            spellCheck={false}
            onChange={(e) => onSet(e.target.value)}
          />
        )}
      </span>
      {/* Drawn only when the row is overridden: a hundred disabled
          buttons is furniture, not an affordance. */}
      {set ? (
        <BareButton
          usage="theme.undo"
          className="th-reset"
          title={`Back to ${presetLabel}`}
          aria-label={`Reset ${token.label} to ${presetLabel}`}
          onClick={onReset}
        >
          ↺
        </BareButton>
      ) : (
        <span className="th-reset" />
      )}
    </div>
  );
}

function SaveBar({
  dirty,
  changed,
  justSaved,
  presetLabel,
  onRevert,
  onSave,
}: {
  dirty: boolean;
  changed: number;
  justSaved: boolean;
  presetLabel: string;
  onRevert: () => void;
  onSave: () => void;
}) {
  return (
    <div className="th-bar">
      <span>
        {dirty ? (
          changed === 0 ? (
            <>
              Preset <b>{presetLabel}</b>, unsaved — a reload drops it
            </>
          ) : (
            <>
              <b>{changed}</b> token{changed === 1 ? '' : 's'} changed · unsaved, and a reload drops them
            </>
          )
        ) : justSaved ? (
          <>Saved · this browser only</>
        ) : (
          <>
            {changed > 0 ? (
              <>
                <b>{changed}</b> token{changed === 1 ? '' : 's'} off {presetLabel}
              </>
            ) : (
              <>{presetLabel}, unmodified</>
            )}
          </>
        )}
      </span>
      <span className="pn-acts">
        <Button ghost size="small" usage="theme.undo" onClick={onRevert} disabled={!dirty}>
          Revert unsaved
        </Button>
        <Button tone="primary" size="small" usage="theme.accept" onClick={onSave} disabled={!dirty}>
          Save
        </Button>
      </span>
    </div>
  );
}

function useThemeEditor() {
  const [saved, setSaved] = useState<ThemePrefs>(() => loadThemePrefs());
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>(() => loadThemePrefs().overrides);
  const [preset, setPreset] = useState<PresetId>(() => loadThemePrefs().preset);
  const [query, setQuery] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const root = typeof document === 'undefined' ? null : document.documentElement;

  const dirty = preset !== saved.preset || THEME_TOKENS.some((t) => draft[t.name] !== saved.overrides[t.name]);

  useEffect(() => setThemeUnsaved(dirty), [dirty]);

  const choosePreset = (id: PresetId): void => {
    setPreset(id);
    setJustSaved(false);
    if (root) applyTheme({ preset: id, overrides: draft }, root);
  };

  const setToken = (token: ThemeToken, value: string): void => {
    setJustSaved(false);
    setDraft((prev) => ({ ...prev, [token.name]: value }));
    if (root) applyToken(token.name, value, root);
  };

  const resetToken = (token: ThemeToken): void => {
    setJustSaved(false);
    setDraft((prev) => {
      const next = { ...prev };
      delete next[token.name];
      return next;
    });
    if (root) applyToken(token.name, null, root);
  };

  const revert = (): void => {
    setPreset(saved.preset);
    setDraft(saved.overrides);
    setJustSaved(false);
    if (root) applyTheme(saved, root);
  };

  const resetAll = (): void => {
    setDraft({});
    setJustSaved(false);
    if (root) applyTheme({ preset, overrides: {} }, root);
  };

  const save = (): void => {
    const next: ThemePrefs = { preset, overrides: draft };
    saveThemePrefs(next);
    setSaved(next);
    setJustSaved(true);
  };

  return {
    draft,
    preset,
    query,
    setQuery,
    onlyChanged,
    setOnlyChanged,
    advanced,
    setAdvanced,
    justSaved,
    dirty,
    choosePreset,
    setToken,
    resetToken,
    revert,
    resetAll,
    save,
  };
}

function useVisibleTokens(
  draft: Readonly<Record<string, string>>,
  query: string,
  onlyChanged: boolean,
  advanced: boolean,
): { visible: ThemeToken[]; groups: TokenGroup[] } {
  const needle = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      THEME_TOKENS.filter((t) => {
        if (onlyChanged && draft[t.name] === undefined) return false;
        if (!advanced && TOKEN_GROUPS[t.group].advanced && !needle && !onlyChanged) return false;
        if (!needle) return true;
        return (
          t.name.includes(needle) || t.label.toLowerCase().includes(needle) || t.why.toLowerCase().includes(needle)
        );
      }),
    [needle, onlyChanged, advanced, draft],
  );
  const groups = (Object.keys(TOKEN_GROUPS) as TokenGroup[]).filter((g) => visible.some((t) => t.group === g));
  return { visible, groups };
}

function TokenTools({
  query,
  onQuery,
  onlyChanged,
  onOnlyChanged,
  advanced,
  onAdvanced,
}: {
  query: string;
  onQuery: (query: string) => void;
  onlyChanged: boolean;
  onOnlyChanged: (on: boolean) => void;
  advanced: boolean;
  onAdvanced: (on: boolean) => void;
}): React.JSX.Element {
  return (
    <div className="th-tools">
      <Input
        className="th-search"
        type="search"
        value={query}
        placeholder={SEARCH_HINT}
        aria-label={SEARCH_HINT}
        onChange={(e) => onQuery(e.target.value)}
      />
      <Checkbox
        size="xs"
        color="blue"
        radius="var(--r-xs)"
        label="Only what I have changed"
        checked={onlyChanged}
        onChange={(e) => onOnlyChanged(e.target.checked)}
      />
      <Checkbox
        size="xs"
        color="blue"
        radius="var(--r-xs)"
        label="Show every token"
        checked={advanced}
        onChange={(e) => onAdvanced(e.target.checked)}
      />
    </div>
  );
}

export function ThemeSettings() {
  const {
    draft,
    preset,
    query,
    onlyChanged,
    advanced,
    dirty,
    justSaved,
    choosePreset,
    setQuery,
    setOnlyChanged,
    setAdvanced,
    resetAll,
    setToken,
    resetToken,
    revert,
    save,
  } = useThemeEditor();

  const { visible, groups } = useVisibleTokens(draft, query, onlyChanged, advanced);

  const changed = THEME_TOKENS.filter((t) => draft[t.name] !== undefined).length;
  const presetLabel = PRESETS.find((p) => p.id === preset)?.label ?? preset;

  return (
    <>
      <Card>
        <CardHead title="Theme">
          {changed > 0 && (
            <Button ghost size="small" usage="theme.undo" onClick={resetAll}>
              Reset to {presetLabel}
            </Button>
          )}
        </CardHead>
        {/* Tiles carry the swatches and a name only, in a Dark row and a Light row;
            the blurb is drawn once, beneath, for the preset that is on. Seventeen
            blurbs is a page, and the question the picker answers is "which one". */}
        <PresetPicker preset={preset} onChoose={choosePreset} />
        <TokenTools
          query={query}
          onQuery={setQuery}
          onlyChanged={onlyChanged}
          onOnlyChanged={setOnlyChanged}
          advanced={advanced}
          onAdvanced={setAdvanced}
        />
        {groups.length === 0 && <p className="pn-note">Nothing matches “{query}”.</p>}
      </Card>

      {groups.map((g) => (
        <Card key={g}>
          <CardHead title={TOKEN_GROUPS[g].label} note={TOKEN_GROUPS[g].blurb} />
          {visible
            .filter((t) => t.group === g)
            .map((token) => (
              <TokenRow
                key={token.name}
                token={token}
                draft={draft}
                presetLabel={presetLabel}
                onSet={(next) => setToken(token, next)}
                onReset={() => resetToken(token)}
              />
            ))}
        </Card>
      ))}

      <SaveBar
        dirty={dirty}
        changed={changed}
        justSaved={justSaved}
        presetLabel={presetLabel}
        onRevert={revert}
        onSave={save}
      />
    </>
  );
}
