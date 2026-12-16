// → docs/spec/dispatch.md#pushing-one-item-through

const PR_KEY = /^pr:\d+$/;

/** Whether a push covers an origin: the origin itself, or, for a `pr:<n>` push, every `pr:<n>:…` origin. */
export function pushCovers(push: string, origin: string): boolean {
  return origin === push || (PR_KEY.test(push) && origin.startsWith(`${push}:`));
}

export function pushedOrigins(pushes: readonly string[]): (origin: string) => boolean {
  return (origin) => pushes.some((p) => pushCovers(p, origin));
}

/** One start over the cap per push per pulse: true once for the first origin a push covers, then false. */
export function pushStarts(pushes: readonly string[]): (origin: string) => boolean {
  const used = new Set<string>();
  return (origin) => {
    const push = pushes.find((p) => pushCovers(p, origin));
    if (push === undefined || used.has(push)) return false;
    used.add(push);
    return true;
  };
}
