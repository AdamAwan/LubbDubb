import type { JSX } from 'react';

// → docs/spec/needs-you.md#priority-goals

/** A priority goal's class, or nothing for any other. */
export const gold = (priority: boolean | undefined, name: string): string | false => priority === true && name;

/** The ★ beside a priority goal's name. */
export function Star({ on }: { on: boolean }): JSX.Element | null {
  if (!on) return null;
  return (
    <em className="cn-gl-priority" title="Marked a priority — the queue takes its work first">
      ★
    </em>
  );
}

const BLADE = 'M9 2 C6 -0.5 2 0 2 2 C2 4 6 4.5 9 2 C12 -0.5 16 0 16 2 C16 4 12 4.5 9 2Z';

/**
 * What an agent on a priority goal flies with: a flame and embers behind it, and a propeller on top —
 * on the hat its job already gives it (`hatted`), else on a beanie.
 */
export function Rocket({ on, hatted = false }: { on: boolean; hatted?: boolean }): JSX.Element | null {
  if (!on) return null;
  return (
    <>
      <svg className="cn-gl-flame" aria-hidden="true" width="50" height="22" viewBox="0 0 50 22">
        <path d="M50 2 C30 0 18 7 0 11 C18 15 30 22 50 20 Q44 11 50 2Z" />
        <path d="M48 6 C36 5 28 9 16 11 C28 13 36 17 48 16 Q46 11 48 6Z" />
      </svg>
      <i className="cn-gl-ember" />
      <i className="cn-gl-ember" />
      <i className="cn-gl-ember" />
      <svg
        className={hatted ? 'cn-gl-hat cn-gl-hat-mounted' : 'cn-gl-hat'}
        aria-hidden="true"
        width="18"
        height="15"
        viewBox="0 0 18 15"
      >
        {!hatted && <path className="cn-gl-hat-dome" d="M2 13 C2 3 16 3 16 13Z" />}
        <path
          className="cn-gl-hat-trim"
          d={
            hatted
              ? 'M8.2 2 H9.8 V8 H8.2Z'
              : 'M7 13 C7 8 8 5.5 9 5.5 C10 5.5 11 8 11 13Z M1 12 H17 V14.5 H1Z M8.4 2 H9.6 V6 H8.4Z'
          }
        />
        <path className="cn-gl-hat-blade" d={BLADE} />
      </svg>
    </>
  );
}
