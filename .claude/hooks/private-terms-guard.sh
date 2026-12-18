#!/bin/sh
# PreToolUse hook: refuses an edit, write, commit or pull request that names a term listed in .private-terms or LUBBDUBB_PRIVATE_TERMS.
command -v node >/dev/null 2>&1 || exit 0
exec node "$CLAUDE_PROJECT_DIR/.githooks/private-terms.mjs" tool
