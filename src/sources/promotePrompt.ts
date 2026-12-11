import type { TemplateDef } from '../dispatcher/promptTemplates.js';

// → docs/spec/26-source-reads.md#promoting-a-script

const PROMOTE_TEMPLATE = `Promote the local source script \`{name}\` into this project's sources skill, so every developer's LubbDubb loads it and a reviewer can read it.

A LubbDubb supervisor wrote it on one machine to read one of the project's sources. Its manifest entry and its code follow this message, after the project's sources folder and skill.

1. Copy the code, unchanged, to \`scripts/{name}.mjs\` in the sources folder.
2. Add the manifest entry to the \`scripts\` list in \`sources.json\` in that folder, with \`"path": "scripts/{name}.mjs"\`. Replace an entry of the same name. Where the folder has no \`sources.json\` yet, create it as \`{ "scripts": [ … ] }\`, and where the sources skill does not exist yet, create its \`SKILL.md\` saying what the project's sources hold.
3. Check it reads only: it must change nothing, hold no secret, and print one JSON object that echoes \`LUBBDUBB_CALL_ID\` as \`callId\`. Where it does not, say so in the pull request rather than fixing what it reads.
4. Open a pull request whose description says what the script answers and who wrote it and why, from the manifest.`;

/** Where the script goes; appended after the rendered prompt, never a placeholder in it. */
export function promotionPlace(sources: { folder: string; skill: string }): string {
  return [
    `The project's sources folder: \`${sources.folder}\` (\`sources.folder\`), relative to the repository root.`,
    `The project's sources skill: \`${sources.skill}\` (\`sources.skill\`).`,
  ].join('\n');
}

export const PROMOTE_PROMPTS = {
  'source-script-promote': {
    placeholders: ['name'],
    template: PROMOTE_TEMPLATE,
    doc:
      'Sent to the worker the cockpit’s Promote press dispatches (docs/spec/26-source-reads.md#promoting-a-script), ' +
      'which moves a local source script into the project’s sources folder (`sources.folder`) and opens a pull request. ' +
      'The folder, the sources skill, the manifest entry and the code are appended after it, never interpolated. ' +
      'Placeholders: {name} (the script).',
  },
} satisfies Record<string, TemplateDef>;
