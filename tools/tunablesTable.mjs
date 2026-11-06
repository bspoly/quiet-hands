// Regenerates the tunables table in DESIGN.md from src/data/tunables.js.
import { readFileSync, writeFileSync } from 'node:fs';
import { TUNABLES } from '../src/data/tunables.js';

const rows = Object.entries(TUNABLES).map(
  ([k, t]) => `| \`${k}\` | ${t.value} | ${t.min} | ${t.max} | ${t.effect} |`,
);
const table = ['| Tunable | Default | Min | Max | Intended effect |', '|---|---|---|---|---|', ...rows].join(
  '\n',
);
const path = new URL('../DESIGN.md', import.meta.url);
const doc = readFileSync(path, 'utf8');
const out = doc.replace(
  /<!-- TUNABLES:START -->[\s\S]*<!-- TUNABLES:END -->/,
  `<!-- TUNABLES:START -->\n${table}\n<!-- TUNABLES:END -->`,
);
writeFileSync(path, out);
console.log(`Wrote ${rows.length} tunables to DESIGN.md`);
