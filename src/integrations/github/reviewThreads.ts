import type { PrReviewThread } from '../../types.js';
import { replyKey, threadState } from '../../pr/prThreads.js';
import type { GhReviewComment, GhReviewThread } from './githubApi.js';

// → docs/spec/37-github-provider.md

export function buildReviewThreads(
  comments: GhReviewComment[],
  threads: GhReviewThread[] = [],
  ourReplies: ReadonlySet<string> = new Set(),
): PrReviewThread[] {
  const resolved = new Set(threads.filter((t) => t.isResolved).map((t) => t.rootCommentId));
  const roots: GhReviewComment[] = [];
  const repliesByRoot = new Map<number, GhReviewComment[]>();
  for (const c of comments) {
    if (c.inReplyToId === null) {
      roots.push(c);
      continue;
    }
    const siblings = repliesByRoot.get(c.inReplyToId);
    if (siblings === undefined) repliesByRoot.set(c.inReplyToId, [c]);
    else siblings.push(c);
  }
  return roots.map((root) => {
    const replies = repliesByRoot.get(root.id) ?? [];
    const newest = replies[replies.length - 1];
    const threadId = String(root.id);
    const thread: PrReviewThread = {
      id: threadId,
      author: root.authorLogin,
      body: root.body,
      state: threadState({
        resolved: resolved.has(root.id),
        answered: newest !== undefined && ourReplies.has(replyKey(threadId, String(newest.id))),
      }),
      replies: replies.map((r) => ({
        id: String(r.id),
        author: r.authorLogin,
        body: r.body,
        ours: ourReplies.has(replyKey(threadId, String(r.id))),
      })),
    };
    if (root.authorIsBot !== undefined) thread.authorIsBot = root.authorIsBot;
    if (root.path !== undefined) thread.path = root.path;
    if (root.line !== undefined && root.line !== null) thread.line = root.line;
    return thread;
  });
}
