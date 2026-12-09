// → docs/spec/42-previews.md#the-decision

export interface Preview {
  id: number;
  goal: number;
  pr: number;
  /** The pull request's head commit when it was decided, where the harness knew it. */
  head: string | null;
  worth: boolean;
  why: string;
  show: string | null;
  /** The local queue entry a yes asked for. */
  entry: string | null;
  /** Why a yes was not run. */
  skipped: string | null;
  decidedAt: string;
}
