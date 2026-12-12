# CLAUDE.md — `src/sequence/`

Sharp edges for work under this directory, loaded when you read or edit a file here. It holds the
same genre as the root [`CLAUDE.md`](../../CLAUDE.md) — what breaks **silently** — which keeps the
documentation rule, the conventions and the edges that can be tripped from anywhere.

## Story sequencing

- **A sequence hold must fail open, on every arm but one.** `sequenceReadiness` is the one mechanism
  in the book that _withholds_ work, and its failure is the quietest there is: a story held behind one
  that never lands simply never starts, with nothing red. No order, a declined one, an edge naming an
  issue the world does not hold, a cycle, `issueSequencing` below `full` for an unanswered order, or
  off — every one leaves every story eligible. The one hold on a guess, an unanswered order at
  `full`, is an ask on Needs you, so it is never silent. → [story-sequencing](../../docs/spec/story-sequencing.md#fail-open)
- **The sequence key digests membership, never movement.** Filtering the settled children out of it
  re-proposes an order on every merge and asks an operator to re-accept the same sequence eight
  times. → [story-sequencing](../../docs/spec/story-sequencing.md#the-record)
