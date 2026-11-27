#!/usr/bin/env node
/**
 * `npm run evals:gen` — regenerate `evals/triggers/<id>/case.yaml` from `evals/triggers.json`
 * and `evals/quality/<id>/case.yaml` from `evals/quality.json`.
 *
 * Why: keeps the human-edited trigger list (one line per prompt) as the only source of
 * truth; `npm run validate` fails when the generated files drift. Stale case folders
 * are deleted so removed prompts don't keep running.
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listSkills } from './lib/repo.mjs';
import { renderAll } from './lib/evals.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cases = JSON.parse(readFileSync(join(root, 'evals/triggers.json'), 'utf8'));
const skills = listSkills(root)
  .filter((s) => s.modelInvocable)
  .map((s) => s.dir); // ['sap']: the root SKILL.md
const qualityPath = join(root, 'evals/quality.json');
const quality = existsSync(qualityPath) ? JSON.parse(readFileSync(qualityPath, 'utf8')) : [];
const files = renderAll(cases, skills, quality);

for (const [dir, list] of [
  ['evals/triggers', cases],
  ['evals/quality', quality],
]) {
  const abs = join(root, dir);
  if (!existsSync(abs)) continue;
  const wanted = new Set(list.map((c) => c.id));
  for (const d of readdirSync(abs)) if (!wanted.has(d)) rmSync(join(abs, d), { recursive: true });
}
for (const [p, content] of files) {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), content);
}
console.log(
  `wrote ${cases.length} trigger cases to evals/triggers/ and ${quality.length} quality cases to evals/quality/`,
);
