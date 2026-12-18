import { useEffect, useRef, useState, type JSX } from 'react';
import { BareButton, type Usage } from './button.js';
import { copyText } from './util.js';

type Said = 'idle' | 'copied' | 'failed';

/**
 * A press that copies `text()` and says **Copied** for a moment, or **Copy failed** when the text
 * could not be built or the browser refused. The text is built only on the press.
 */
export function CopyButton({
  text,
  usage,
  className,
  title,
  label = 'Copy',
}: Usage & {
  text: () => string | Promise<string>;
  className: string;
  title: string;
  label?: string;
}): JSX.Element {
  const [said, setSaid] = useState<Said>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say = (next: Said): void => {
    clearTimeout(timer.current);
    setSaid(next);
    timer.current = setTimeout(() => setSaid('idle'), 1400);
  };
  return (
    <BareButton
      usage={usage}
      className={className}
      title={title}
      onClick={() => {
        void Promise.resolve()
          .then(text)
          .then(copyText)
          .then(
            () => say('copied'),
            () => say('failed'),
          );
      }}
    >
      {said === 'copied' ? 'Copied' : said === 'failed' ? 'Copy failed' : label}
    </BareButton>
  );
}
