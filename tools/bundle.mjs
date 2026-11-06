// Builds quiet-hands.html: the whole game in one file that opens directly from disk, where
// browsers refuse to load ES modules. Modules become functions in dependency order. Function
// exports are registered first, so the few import cycles resolve the way they do natively.
// Workers cannot start from file://, so the game falls back to running them on the page.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENTRY = join(ROOT, 'src/ui/main.js');
const modules = new Map();
const order = [];

const idOf = (file) => relative(ROOT, file).split(sep).join('/');

function collect(file) {
  if (modules.has(file)) return;
  const src = readFileSync(file, 'utf8');
  modules.set(file, null);
  const importRe = /^\s*import\s+[^;]*?from\s+'([^']+)';/gm;
  const exportFromRe = /^\s*export\s+\{[^}]*\}\s+from\s+'([^']+)';/gm;
  for (const re of [importRe, exportFromRe]) {
    for (const m of src.matchAll(re)) collect(resolve(dirname(file), m[1]));
  }
  modules.set(file, transform(file, src));
  order.push(file);
}

function bindings(list) {
  return list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [a, b] = s.split(/\s+as\s+/);
      return { name: a.trim(), alias: (b ?? a).trim() };
    });
}

function transform(file, source) {
  const dep = (p) => JSON.stringify(idOf(resolve(dirname(file), p)));
  const hoisted = [];
  const trailing = [];
  let src = source;

  src = src.replace(
    /^\s*import\s+\*\s+as\s+(\w+)\s+from\s+'([^']+)';/gm,
    (_, ns, p) => `const ${ns} = __req(${dep(p)});`,
  );
  src = src.replace(/^\s*import\s+\{([^}]*)\}\s+from\s+'([^']+)';/gm, (_, list, p) => {
    const parts = bindings(list).map((b) => (b.name === b.alias ? b.name : `${b.name}: ${b.alias}`));
    return `const { ${parts.join(', ')} } = __req(${dep(p)});`;
  });
  src = src.replace(/^\s*export\s+\{([^}]*)\}\s+from\s+'([^']+)';/gm, (_, list, p) => {
    const parts = bindings(list).map((b) => `__exp.${b.alias} = __req(${dep(p)}).${b.name};`);
    return parts.join(' ');
  });
  src = src.replace(/^\s*export\s+\{([^}]*)\};?\s*$/gm, (_, list) => {
    for (const b of bindings(list)) trailing.push(`__exp.${b.alias} = ${b.name};`);
    return '';
  });
  src = src.replace(/^export\s+(async\s+)?function\s*(\*?)\s*(\w+)/gm, (_, a, g, name) => {
    hoisted.push(`__exp.${name} = ${name};`);
    return `${a ?? ''}function${g} ${name}`;
  });
  src = src.replace(/^export\s+class\s+(\w+)/gm, (_, name) => {
    trailing.push(`__exp.${name} = ${name};`);
    return `class ${name}`;
  });
  src = src.replace(/^export\s+(const|let)\s+(\w+)/gm, (_, kw, name) => {
    trailing.push(`__exp.${name} = ${name};`);
    return `${kw} ${name}`;
  });
  src = src.replaceAll('import.meta.url', 'location.href');
  return `${hoisted.join('\n')}\n${src}\n${trailing.join('\n')}`;
}

collect(ENTRY);

const parts = order.map(
  (file) => `__mods[${JSON.stringify(idOf(file))}] = function (__exp) {\n${modules.get(file)}\n};`,
);
const js = `(function () {
'use strict';
const __mods = {};
const __cache = {};
function __req(id) {
  if (__cache[id]) return __cache[id];
  const exp = (__cache[id] = {});
  __mods[id](exp);
  return exp;
}
${parts.join('\n')}
__req(${JSON.stringify(idOf(ENTRY))});
})();`;

const css = readFileSync(join(ROOT, 'src/ui/style.css'), 'utf8');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
  .replace('<link rel="stylesheet" href="src/ui/style.css" />', () => `<style>\n${css}\n</style>`)
  .replace(
    '<script type="module" src="src/ui/main.js"></script>',
    () => `<script>\n${js.replaceAll('</script', '<\\/script')}\n</script>`,
  );
writeFileSync(join(ROOT, 'quiet-hands.html'), html);
console.log(`Wrote quiet-hands.html: ${(html.length / 1024).toFixed(0)} KB from ${order.length} modules.`);
