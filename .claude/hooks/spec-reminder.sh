#!/bin/sh
# Stop hook: once per diff, asks Claude to update the owning spec, or to mark new spec text that is not built yet.
input=$(cat)
case "$input" in *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0 ;; esac
dir=$(git rev-parse --git-dir 2>/dev/null) || exit 0
base=$(git merge-base HEAD origin/v2 2>/dev/null || git merge-base HEAD origin/main 2>/dev/null) || exit 0
files=$( (git diff --name-only "$base"; git ls-files --others --exclude-standard) 2>/dev/null)
[ -n "$files" ] || exit 0
stamp="$dir/lubbdubb-spec-stamp"
hash=$( (git diff "$base"; printf '%s\n' "$files") | git hash-object --stdin)
grep -qxF "$hash" "$stamp" 2>/dev/null && exit 0
code=$(printf '%s\n' "$files" | grep -E '^(src|web/src)/' | grep -v '/CLAUDE\.md$')
spec=$(printf '%s\n' "$files" | grep -E '^docs/spec/')
reason=""
if [ -n "$code" ] && [ -z "$spec" ]; then
  reason="This branch changes src/ or web/src/ but no docs/spec/ document. If behaviour changed, update the spec that owns it (docs/README.md says which) in this change. If nothing a spec states changed (a refactor, a rename the spec does not name), say so in one line and stop."
elif [ -z "$code" ] && [ -n "$spec" ] && ! git diff "$base" -- docs/spec | grep -E '^\+' | grep -qiE 'not (yet )?built'; then
  reason="This branch adds to docs/spec/ with no code change. If what it describes is not in the code yet, put a > **Not yet built:** marker at the top of the section (docs/README.md). If it only corrects the spec to match the code, say so in one line and stop."
fi
[ -n "$reason" ] || exit 0
echo "$hash" >> "$stamp"
node -e 'process.stdout.write(JSON.stringify({ decision: "block", reason: process.argv[1] }))' "$reason"
