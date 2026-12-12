<!--
  Sent to a code agent on a pull request the harness opened when its answers to the four questions name fixes (rule `pr-answers-fix`). The answers that named them, each with its fix, are appended after this text rather than interpolated, so an override cannot silently drop them. Placeholders: {number} {title} {branch}.
-->

The four questions on PR #{number} ("{title}", branch {branch}) were answered from its diff, and some answers are short of green with a fix named for each. They are listed below. Make those fixes on {branch} and push.

Aim for green, not for perfect. Make each fix as small as it can be and keep it inside what the pull request was for. Where a fix turns out bigger than the answer thought, or would change what was asked for rather than finish it, leave it and say so in your last message: an answer that stays amber is fine, a pull request that grows to chase it is not.

The answers are read again from the next push, so do not edit the answers block in the body.
