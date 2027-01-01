import { useEffect, useState, type JSX } from 'react';
import { fleetLookApi } from '../apiFleetLook.js';
import type { UpstreamSuggestionPayload } from '../types.js';
import { Button, ButtonRow } from './button.js';
import { Modal } from './Modal.js';
import { copyText, ExtLink } from './util.js';

// → docs/spec/insights.md#raising-it-on-lubbdubb

type Suggestion = NonNullable<UpstreamSuggestionPayload['suggestion']>;

export function UpstreamSuggestionModal({ subject, onClose }: { subject: string; onClose: () => void }): JSX.Element {
  const [reading, setReading] = useState<UpstreamSuggestionPayload | null>(null);

  useEffect(() => {
    let live = true;
    void fleetLookApi.upstreamSuggestion(subject).then(
      (answer) => {
        if (live) setReading(answer);
      },
      (err: Error) => {
        if (live) setReading({ suggestion: null, unavailable: err.message });
      },
    );
    return () => {
      live = false;
    };
  }, [subject]);

  const suggestion = reading?.suggestion ?? null;
  return (
    <Modal face="modal" title="Raise on LubbDubb" closeUsage="upstream.close" onClose={onClose}>
      <p className="rb-intro">
        This goes to LubbDubb’s own tracker, not your project’s. The numbers are LubbDubb’s counts, and the reason is
        cut to words from LubbDubb’s source and docs: your project, repo, issues, people and hosts are removed, and a
        reason that still mentions any of them is left out. Read it before you send it.
      </p>
      {reading === null && <p className="cn-empty">Composing…</p>}
      {reading?.unavailable != null && (
        <p className="launch-error" role="alert">
          {reading.unavailable}
        </p>
      )}
      {suggestion?.withheld != null && <p className="cn-empty">Withheld: {suggestion.withheld}.</p>}
      {suggestion !== null && suggestion.withheld === null && <SuggestionView suggestion={suggestion} />}
    </Modal>
  );
}

function SuggestionView({ suggestion }: { suggestion: Suggestion }): JSX.Element {
  const comment = suggestion.issue;
  return (
    <div className="cn-row">
      <span className="cn-grow">
        {comment !== null && <p className="cn-sub">A comment on LubbDubb #{comment}, which already covers this.</p>}
        {suggestion.reasonLeftOut && (
          <p className="cn-sub">The supervisor’s reason named something of this project, so it was left out.</p>
        )}
        {comment === null && <b className="cn-name">{suggestion.title}</b>}
        <pre className="cn-sub cn-wrap">{suggestion.body}</pre>
        <SendButtons suggestion={suggestion} />
      </span>
    </div>
  );
}

function SendButtons({ suggestion }: { suggestion: Suggestion }): JSX.Element {
  const comment = suggestion.issue;
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState<{ busy: boolean; said: string | null; url: string | null }>({
    busy: false,
    said: null,
    url: null,
  });
  const copy = (): void => {
    const text = comment === null ? `${suggestion.title}\n\n${suggestion.body}` : suggestion.body;
    void copyText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  const send = (): void => {
    setSent({ busy: true, said: null, url: null });
    fleetLookApi.sendUpstreamSuggestion(suggestion.subject).then(
      (done) => setSent({ busy: false, said: comment === null ? 'Filed.' : 'Commented.', url: done.url }),
      (err: unknown) => setSent({ busy: false, said: err instanceof Error ? err.message : String(err), url: null }),
    );
  };
  return (
    <>
      <ButtonRow>
        {suggestion.url !== null && (
          <ExtLink href={suggestion.url} look={{ size: 'small', tone: 'primary' }} usage="upstream.open">
            {comment === null ? 'Open as a GitHub issue' : `Open #${comment} on GitHub`}
          </ExtLink>
        )}
        <Button size="small" ghost usage="upstream.copy" onClick={copy}>
          {copied ? 'Copied' : comment === null ? 'Copy the issue' : 'Copy the comment'}
        </Button>
        <Button size="small" ghost usage="upstream.send" disabled={sent.busy || sent.url !== null} onClick={send}>
          {comment === null ? 'File it now' : 'Post the comment now'}
        </Button>
      </ButtonRow>
      {sent.said !== null && (
        <p className="cn-sub">
          {sent.said} {sent.url !== null && <ExtLink href={sent.url}>{sent.url}</ExtLink>}
        </p>
      )}
    </>
  );
}
