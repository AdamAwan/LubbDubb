# CLAUDE.md — `web/`

Sharp edges for work under this directory, loaded when you read or edit a file here. It holds the
same genre as the root [`CLAUDE.md`](../CLAUDE.md) — what breaks **silently** — which keeps the
documentation rule, the conventions and the edges that can be tripped from anywhere.

## Cockpit

- **Before drawing a card, button, tag, dialog, tabs or choice, use the one that exists:
  [What to draw with](../docs/spec/look.md#what-to-draw-with).** Lint refuses the library's own button or badge; a
  `<div>` with a new class that looks like a card passes every check and drifts from the rest.
- **A library component needs its stylesheet imported in `web/src/main.tsx`**, before `styles.css`. Without it the
  component renders with no styling and no error. → [look](../docs/spec/look.md#the-component-library)
- **A new colour is a `:root` token registered in `web/src/cockpit/tokens.ts`** (a derived tint in `tokenTints.ts`);
  `test/cockpitTheme.test.ts` refuses a literal anywhere else. → [look](../docs/spec/look.md#palette), [cockpit](../docs/spec/cockpit.md#tokens)
- **Look at the page before calling it done.** `npm run check` measures only a few edges
  (`test/cockpitAlignment.test.ts`), so a gap or a ragged column elsewhere passes it. Run `npm run demo`, screenshot what you changed at 1440px and 390px,
  and compare it with the mockup. → [look](../docs/spec/look.md#alignment)
- **A reference is drawn with `<Ref to={ref}/>` (`web/src/components/refs.tsx`), never as text.** A
  surface that names a goal or PR with no way there is a dead end that renders correctly. A
  reference **never goes inside a button**: draw the name as the control and the refs beside it in a
  `cn-refs` group. → [cockpit](../docs/spec/cockpit.md#links)
- **A dispatch origin is read through `standsFor` before it is drawn or routed on.** A crash
  recovery's requeue is dispatched at `job:<id>` and keeps the work it redoes on `Job.originRef`, so a
  surface reading `task.originRef` literally draws an opaque job id — and, silently, `goalOfOrigin`
  answers null, which leaves the goal whose work is out on the fleet reading as unstaffed.
  → [cockpit](../docs/spec/cockpit.md#a-job-origin-stands-in-for-other-work), [jobs-and-tickets](../docs/spec/jobs-and-tickets.md#standing-in-for-another-origin)
- **A new piece of "where am I" state goes on `Place` (`web/src/cockpit/place.ts`), never a
  `useState` in `useCockpit`.** The cockpit's place is the query string; state held outside it
  breaks on the back button and on reload. → [cockpit](../docs/spec/cockpit.md#the-address-bar)
