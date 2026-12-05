#!/bin/sh
# PostToolUse hook: when an edit adds a project skill or skill config key the README does not list, asks Claude to list it.
input=$(cat)
case "$input" in *project-skills*|*configFields*) ;; *) exit 0 ;; esac
printf '%s' "$input" | node -e '
const { readFileSync } = require("node:fs");
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const i = JSON.parse(s).tool_input ?? {};
  const path = (i.file_path ?? "").replace(/\\/g, "/");
  let readme;
  try {
    readme = readFileSync(`${process.env.CLAUDE_PROJECT_DIR ?? "."}/docs/project-skills/README.md`, "utf8");
  } catch {
    return;
  }
  const missing = [];
  const folder = /docs\/project-skills\/([^/]+)\//.exec(path)?.[1];
  if (folder && !readme.includes("### `" + folder + "`")) missing.push(`the skill ${folder}`);
  if (/src\/config\/configFields[^/]*\.ts$/.test(path)) {
    const text = [i.content, i.new_string, ...(i.edits ?? []).map((e) => e.new_string)].join("\n");
    for (const m of text.matchAll(/path: ["\x27]([\w.]+)["\x27]/g)) {
      if (/skill$/i.test(m[1]) && !readme.includes("`" + m[1] + "`")) missing.push(`the config key ${m[1]}`);
    }
  }
  if (!missing.length) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse",
    additionalContext: `docs/project-skills/README.md does not list ${missing.join(", ")}. Add it there (who reads it, what it gets you, without it, advice) and to docs/spec/07-project-knowledge.md in this change; test/projectSkillsReadme.test.ts fails until you do.` } }));
});
'
