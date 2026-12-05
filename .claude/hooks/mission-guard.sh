#!/bin/sh
# PreToolUse hook: asks the owner before docs/mission.md changes; refuses a pull request whose body has no "Mission check:" line.
input=$(cat)
case "$input" in *mission.md*|*pulls*|*'pr create'*|*create_pull_request*) ;; *) exit 0 ;; esac
printf '%s' "$input" | node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const { tool_name: tool, tool_input: i = {} } = JSON.parse(s);
  const decide = (permissionDecision, permissionDecisionReason) =>
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason } }));
  const cmd = i.command ?? "";
  const path = (i.file_path ?? "").replace(/\\/g, "/");
  if (/(^|\/)docs\/mission\.md$/.test(path) ||
      (tool === "Bash" && /mission\.md/.test(cmd) && /(>|\btee\b|\bmv\b|\brm\b|\bcp\b|sed\s+-i|python|node|perl|git\s+(checkout|restore|apply|mv|rm))/.test(cmd)))
    return decide("ask", "docs/mission.md changes only with the owner’s consent.");
  const pr = tool === "mcp__github__create_pull_request" ||
    (tool === "Bash" && (/\bgh\s+pr\s+create\b/.test(cmd) || (/\bgh\s+api\b[^|;&]*\/pulls(["\x27\s]|$)/.test(cmd) && /-X\s*POST|--method\s+POST|-f\s+head=/.test(cmd))));
  if (!pr) return;
  const body = i.body ?? cmd;
  if (/Mission check:/i.test(body)) return;
  decide("deny", "Read docs/mission.md and check this change against it. Then add a line to the pull request body starting `Mission check:` saying how the change serves the mission, or where it strays and why.");
});
'
