#!/bin/sh
# Stop hook: once per diff, names each owning spec the branch left unchanged and each spec mention of code it removed, or asks to mark new spec text that is not built yet; always asks for a spec summary to the user.
input=$(cat)
case "$input" in *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0 ;; esac
command -v node >/dev/null 2>&1 || exit 0
top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$top" || exit 0
[ -d node_modules/tsx ] || exit 0
dir=$(git rev-parse --git-dir 2>/dev/null) || exit 0
base=$(git merge-base HEAD origin/v2 2>/dev/null || git merge-base HEAD origin/main 2>/dev/null) || exit 0
files=$( (git diff --name-only "$base"; git ls-files --others --exclude-standard) 2>/dev/null)
[ -n "$files" ] || exit 0
stamp="$dir/lubbdubb-spec-stamp"
hash=$( (git diff "$base"; printf '%s\n' "$files") | git hash-object --stdin)
grep -qxF "$hash" "$stamp" 2>/dev/null && exit 0
code=$(printf '%s\n' "$files" | grep -E '^(src|web/src)/' | grep -v '/CLAUDE\.md$')
spec=$(printf '%s\n' "$files" | grep -E '^docs/spec/')
reason=$(printf '%s\n' "$files" | node --import tsx scripts/specMap.ts owners 2>/dev/null)
if [ -z "$reason" ] && [ -z "$code" ] && [ -n "$spec" ] && ! git diff "$base" -- docs/spec | grep -E '^\+' | grep -qiE 'not (yet )?built'; then
  reason="This branch adds to docs/spec/ with no code change. If what it describes is not in the code yet, put a > **Not yet built:** marker at the top of the section (docs/README.md). If it only corrects the spec to match the code, say so in one line and stop."
fi
refs=$(node --import tsx scripts/specRefs.ts --base "$base" 2>/dev/null)
if [ -n "$refs" ]; then
  stale="These specs still name code this branch removed:
$refs
Update each mention, or say why it stays."
  reason=$(printf '%s\n\n%s' "$reason" "$stale" | sed '/./,$!d')
fi
summary="tell the user, in a line or two, which specs this branch updated and what changed in each, or why none needed to."
if [ -n "$reason" ]; then reason="$reason

Then $summary"; else reason="Before you stop, $summary"; fi
echo "$hash" >> "$stamp"
node -e 'process.stdout.write(JSON.stringify({ decision: "block", reason: process.argv[1] }))' "$reason"
