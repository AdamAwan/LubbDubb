import { useEffect, useRef, useState, type JSX } from 'react';
import { BareButton, type Usage } from './button.js';
import { copyText } from './util.js';

/** A press that copies `text()` and says **Copied** for a moment. The text is built only on the press. */
export function CopyButton({
  text,
  usage,
  className,
  title,
  label = 'Copy',
}: Usage & { text: () => string; className: string; title: string; label?: string }): JSX.Element {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <BareButton
      usage={usage}
      className={className}
      title={title}
      onClick={() => {
        void copyText(text()).then(
          () => {
            clearTimeout(timer.current);
            setCopied(true);
            timer.current = setTimeout(() => setCopied(false), 1400);
          },
          () => setCopied(false),
        );
      }}
    >
      {copied ? 'Copied' : label}
    </BareButton>
  );
}
