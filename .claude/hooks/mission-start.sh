#!/bin/sh
# SessionStart hook: puts docs/mission.md in front of every session, so each change is checked against it.
file="${CLAUDE_PROJECT_DIR:-.}/docs/mission.md"
[ -f "$file" ] || exit 0
printf '%s\n\n' "Every change in this repository is checked against LubbDubb's mission, below. It is never edited without the owner's consent. Every pull request body carries a line starting \`Mission check:\`."
cat "$file"
