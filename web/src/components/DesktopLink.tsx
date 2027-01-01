import type { JSX } from 'react';
import { desktopDeepLink, listenPrompt } from '../cockpit/desktopLink.js';
import { Button, BareButton, BareLink, LinkButton, type OpenUsage } from './button.js';
import { CONTROL_CLASS, useInControlRow } from './controls.js';
import { Icon } from './icons.js';
import { flashClass, useAsyncAction } from './AsyncButton.js';
import { classes } from './classes.js';
import { useListenRoute } from './listenRoute.js';
import type { ListenItem } from '../types.js';
import { heldByChat } from '../view/needsYouPage.js';

// → docs/spec/cockpit.md, docs/spec/needs-you.md#every-claude-button

interface DesktopLinkProps {
  folder: string;
  prompt: string;
  explain: string;
  ready?: string;
  label?: string;
  control?: boolean;
  /** Beside a full-size press, at its size rather than the small one a link usually wears. */
  fullSize?: boolean;
  usage: OpenUsage;
  /** Fired by the click and not awaited by it, so the deep link opens inside the click's own gesture. */
  onOpen?: () => Promise<unknown>;
  /** A look the surface owns, on top of the link's own. */
  className?: string;
  /** Opens its own chat on `prompt` even when the listen loop could take it: the loop's own links, and setup. */
  direct?: boolean;
}

interface Drawn {
  usage: OpenUsage;
  label: string;
  title: string;
  asControl: boolean;
  fullSize: boolean;
  className: string | undefined;
  act: (() => Promise<unknown>) | undefined;
  press: ReturnType<typeof useAsyncAction>;
}

export function DesktopLink(props: DesktopLinkProps): JSX.Element {
  const { folder, prompt, explain, ready = 'ready to send', label = 'Open in Claude Code', onOpen } = props;
  const inControlRow = useInControlRow();
  const route = useListenRoute();
  const press = useAsyncAction();
  const listens = props.direct !== true && route !== null;
  const drawn = {
    usage: props.usage,
    label,
    asControl: props.control ?? inControlRow,
    fullSize: props.fullSize ?? false,
    className: props.className,
    press,
  };
  if (!listens) {
    const title = `Opens your own Claude Code with "${prompt.trim()}" ${ready}, ${explain}`;
    return <OpenLink {...drawn} href={desktopDeepLink(folder, prompt)} title={title} act={onOpen} />;
  }
  const item = { kind: 'prompt', prompt, title: promptTitle(label, prompt) } as const;
  const held = heldByChat(route.listener, item);
  if (held !== null) return <HeldMark held={held} item={item} folder={folder} />;
  const send = (): Promise<unknown> => route.send(item).then(() => onOpen?.());
  if (route.listener.state === 'off') {
    const title = `Opens a listening Claude chat, which takes "${prompt.trim()}" first, ${explain}`;
    return <OpenLink {...drawn} href={desktopDeepLink(folder, listenPrompt())} title={title} act={send} />;
  }
  const behind = route.listener.state === 'busy' ? ', behind the one it is on' : '';
  const title = `Sends "${prompt.trim()}" to your listening Claude chat${behind}, ${explain}`;
  return <SendButton {...drawn} title={title} act={send} />;
}

function OpenLink({ href, ...d }: Drawn & { href: string }): JSX.Element {
  const { phase, refusal, run } = d.press;
  const act = d.act;
  const link = {
    usage: d.usage,
    href,
    title: refusal ?? d.title,
    ...(act === undefined ? {} : { onClick: () => void run(act) }),
    children: (
      <>
        <Icon name="chat" />
        {d.label} ↗
      </>
    ),
  };
  return d.asControl ? (
    <BareLink className={classes(CONTROL_CLASS, flashClass(phase), d.className)} {...link} />
  ) : (
    <LinkButton
      {...link}
      className={classes(flashClass(phase), d.className)}
      ghost
      size={d.fullSize ? undefined : 'small'}
    />
  );
}

function SendButton(d: Drawn): JSX.Element {
  const { phase, refusal, run } = d.press;
  const act = d.act;
  const press = {
    usage: d.usage,
    title: refusal ?? d.title,
    disabled: phase === 'pending',
    onClick: () => void (act === undefined ? undefined : run(act)),
  };
  const label = (
    <>
      <Icon name="chat" />
      {d.label}
    </>
  );
  const flash = classes(flashClass(phase), d.className);
  return d.asControl ? (
    <BareButton {...press} className={classes(CONTROL_CLASS, flash)}>
      {label}
    </BareButton>
  ) : (
    <Button {...press} ghost size={d.fullSize ? undefined : 'small'} className={flash}>
      {label}
    </Button>
  );
}

/** The session title the listening chat gives a sent prompt: the button's words, or the prompt's first line. */
function promptTitle(label: string, prompt: string): string {
  const line = prompt.trim().split('\n')[0] ?? '';
  const words = label === 'Open in Claude Code' ? line : `${label} · ${line}`;
  return words.length > 120 ? `${words.slice(0, 119)}…` : words;
}

/**
 * Drawn in place of a Claude button whose item the chat is on or has queued, so it is not sent twice.
 * On the item being worked it offers **Send again**, for a chat closed mid-item.
 */
export function HeldMark({
  held,
  item,
  folder,
}: {
  held: 'on' | 'queued';
  item: ListenItem;
  folder: string | undefined;
}): JSX.Element {
  const route = useListenRoute();
  return (
    <span className="cn-ny-held" title="Your Claude chat already has this — no need to send it again">
      <Icon name="chat" />
      {held === 'on' ? 'Claude is on this' : 'Queued for your Claude chat'}
      {held === 'on' && route !== null && folder && (
        <BareLink
          usage="listen.open"
          className="cn-ny-held-again"
          href={desktopDeepLink(folder, listenPrompt())}
          title="If the chat working this was closed, open a new listening chat and hand it this again"
          onClick={() => void route.send(item, true)}
        >
          Not there? Send again ↗
        </BareLink>
      )}
    </span>
  );
}
