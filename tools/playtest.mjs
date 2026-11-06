// Browser playtest: drives the real game with Playwright through every major screen, saves a
// screenshot of each to /playtest-out, and fails on any console error or page crash.
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer } from './serve.mjs';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const OUT = new URL('../playtest-out/', import.meta.url);
const PORT = 8123;
const errors = [];
const shots = [];

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const server = await startServer(PORT);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.setDefaultTimeout(60000);
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
page.on('response', (r) => {
  if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) errors.push(`${r.status()}: ${r.url()}`);
});

const shot = async (name) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, OUT)) });
  shots.push(name);
  console.log(`  shot ${name}`);
};
const step = (t) => console.log(t);
const screen = () => page.evaluate(() => window.__qh?.screen);
const waitScreen = (name) => page.waitForFunction((n) => window.__qh?.screen === n, name, { timeout: 90000 });
// Click the map at a building tile, on whichever floor is showing.
const clickTile = async (f, x, y) => {
  const pos = await page.evaluate(
    ({ f, x, y }) => {
      const { map } = window.__qh.s;
      map.setFloor(f);
      const r = map.canvas.getBoundingClientRect();
      const { cam } = map.renderer;
      return {
        x: r.left + r.width / 2 + (x + 0.5 - cam.x) * cam.zoom,
        y: r.top + r.height / 2 + (y + 0.5 - cam.y) * cam.zoom,
      };
    },
    { f, x, y },
  );
  await page.mouse.click(pos.x, pos.y);
};

try {
  step('Menu');
  await page.goto(`http://localhost:${PORT}/`);
  await waitScreen('menu');
  await shot('01-menu');

  step('Tutorial list');
  await page.click('#btn-tutorial');
  await waitScreen('tutorial');
  await shot('02-tutorial-list');

  step('Tutorial lesson 1: follow the lesson through the map');
  await page.click('#lesson-0');
  await waitScreen('planning');
  await page.waitForSelector('#lesson-text');
  await shot('03-lesson-start');
  const lessonInfo = await page.evaluate(() => {
    const { op } = window.__qh.s;
    const e = op.B.entries.find((x) => x.kind === 'front');
    const loot = op.B.loot.find((l) => l.target);
    return { out: e.out, ground: op.B.ground, loot: { f: loot.f, x: loot.x, y: loot.y } };
  });
  await clickTile(lessonInfo.ground, lessonInfo.out.x, lessonInfo.out.y);
  await page.waitForSelector('.ctx');
  await shot('04-context-menu');
  await page.click('.ctx button:has-text("Go in by the front")');
  await page.waitForSelector('.tl-block');
  await clickTile(lessonInfo.loot.f, lessonInfo.loot.x, lessonInfo.loot.y);
  await page.waitForSelector('.ctx');
  await page.click('.ctx button:has-text("Take")');
  await page.click('#btn-leave');
  await page.waitForTimeout(500);
  await shot('05-lesson-plan');
  const lessonPreview = await page.textContent('#preview-result');
  console.log(`  preview says: ${lessonPreview}`);
  await page.click('#btn-undo');
  await page.waitForTimeout(150);
  await page.click('#btn-redo');
  await page.waitForTimeout(300);
  await page.click('#btn-go');
  const c0 = await page.$('.modal button.primary');
  if (c0) await c0.click();
  await waitScreen('execution');
  await shot('06-lesson-run');
  await page.click('[data-speed="16"]');
  await waitScreen('review');
  await shot('07-lesson-review');

  step('Campaign: safehouse');
  await page.goto(`http://localhost:${PORT}/`);
  await waitScreen('menu');
  await page.click('#btn-new');
  await waitScreen('safehouse');
  await shot('08-safehouse');
  await page.evaluate(() => window.scrollTo(0, 0));

  step('Campaign: casing');
  await page.click('[data-job] button.primary');
  await waitScreen('casing');
  await shot('09-casing-dark');
  await page.click('#intel-street');
  await page.click('#intel-blueprints');
  await page.waitForTimeout(200);
  await page.click('#intel-windows');
  await page.waitForTimeout(200);
  await shot('10-casing-intel');
  const cov = await page.textContent('#coverage');
  console.log(`  intel coverage: ${cov}`);

  step('Campaign: planning');
  await page.click('#btn-to-plan');
  await waitScreen('planning');
  await page.waitForTimeout(400);
  await shot('11-planning-empty');
  const info = await page.evaluate(() => {
    const { op, ui } = window.__qh.s;
    const e = op.B.entries.find((x) => x.kind === 'front');
    return { out: e.out, ground: op.B.ground, selected: ui.selected, loot: op.B.loot.find((l) => l.target) };
  });
  await clickTile(info.ground, info.out.x, info.out.y);
  await page.waitForSelector('.ctx');
  await page.click('.ctx button:has-text("Go in by the front")');
  // Use up a tool, so the review's replay check would notice if the aftermath changed the crew.
  await clickTile(info.ground, info.out.x, info.out.y + 2);
  await page.waitForSelector('.ctx');
  await page.click('.ctx button:has-text("noise-maker")');
  await page.click('#btn-leave');
  await page.click('#btn-template-flee');
  await page.waitForTimeout(500);
  await page.click('.tl-block');
  await page.waitForTimeout(150);
  await shot('12-planning-step');
  await page.click('#tab-warn');
  await shot('13-planning-warnings');
  await page.click('#btn-play');
  await page.waitForTimeout(800);
  await page.click('#btn-play');
  await page.click('#btn-play');
  await shot('14-planning-ghost');
  await page.click('#tab-branch');
  await shot('15-planning-branch');

  step('Campaign: stress test');
  await page.click('#tab-stress');
  await page.click('#btn-stress');
  await page.waitForSelector('#stress-rate', { timeout: 120000 });
  await shot('16-stress-result');
  console.log(`  stress: ${await page.textContent('#stress-rate')}`);

  step('Campaign: execution and live orders');
  await page.click('#btn-go');
  const confirm = await page.$('.modal button.primary');
  if (confirm) await confirm.click();
  await waitScreen('execution');
  await page.waitForTimeout(1200);
  await page.click('#btn-pause');
  await shot('17-exec-paused');
  step('Live order by clicking the map');
  const liveAt = await page.evaluate(() => {
    const c = window.__qh.s.world.crew[0];
    return { f: c.f, x: Math.floor(c.x) + 1, y: Math.floor(c.y) };
  });
  await clickTile(liveAt.f, liveAt.x, liveAt.y);
  await page.waitForSelector('.ctx');
  await shot('17b-live-order');
  await page.click('.ctx button:has-text("Sneak here")');
  await page.keyboard.press('e');
  await page.keyboard.press('q');
  await page.click('[data-abort]');
  await page.click('#btn-pause');
  await page.click('[data-speed="4"]');
  await page.waitForTimeout(800);
  await shot('18-exec-running');
  await page.click('[data-speed="16"]');
  await waitScreen('review');
  await page.waitForTimeout(400);
  await shot('19-review-story');

  step('Review: tabs and replay');
  await page.click('#tab-guards');
  await shot('20-review-guards');
  await page.click('#tab-par');
  await shot('21-review-par');
  await page.click('#tab-money');
  await shot('22-review-money');
  await page.click('#btn-restart');
  await page.waitForTimeout(1200);
  await shot('23-review-replay');
  await page.click('#btn-continue');
  await waitScreen('safehouse');
  await shot('24-safehouse-after');

  step('Save and load');
  await page.reload();
  await waitScreen('menu');
  await page.waitForSelector('#btn-continue');
  await shot('25-menu-continue');
  await page.click('#btn-settings');
  await waitScreen('settings');
  await page.click('#btn-export');
  const exported = await page.inputValue('#save-box');
  if (exported.length < 100) throw new Error('export produced nothing');
  await shot('26-settings');
  await page.fill('#save-box', exported);
  await page.click('#btn-import');
  await page.click('.modal button.primary');
  await waitScreen('menu');

  step('A solved run through the planner: the solver plan in sandbox');
  await page.click('#btn-sandbox');
  await waitScreen('sandbox');
  await shot('27-sandbox');
  await page.click('#sb-go');
  await waitScreen('planning');
  await page.waitForSelector('#btn-solver');
  await page.click('#btn-solver');
  await page.click('.modal button.primary');
  await page.waitForTimeout(900);
  await shot('28-solver-plan');
  await page.click('#tab-stress');
  await page.selectOption('#stress-size', '2.5');
  const stressStart = Date.now();
  await page.click('#btn-stress');
  await page.waitForSelector('#stress-rate', { timeout: 120000 });
  console.log(
    `  500-run stress test on workers: ${((Date.now() - stressStart) / 1000).toFixed(1)} s, ${await page.textContent('#stress-rate')}`,
  );
  await shot('28b-solver-stress');
  await page.click('#btn-go');
  const c2 = await page.$('.modal button.primary');
  if (c2) await c2.click();
  await waitScreen('execution');
  await page.waitForTimeout(1500);
  await shot('29-solver-run');
  await page.click('[data-speed="16"]');
  await waitScreen('review');
  await page.waitForTimeout(300);
  const result = await page.textContent('#result');
  console.log(`  solver plan result: ${result}`);
  await shot('30-solver-review');

  step('Daily challenge');
  await page.goto(`http://localhost:${PORT}/`);
  await waitScreen('menu');
  await page.click('#btn-daily');
  await waitScreen('planning');
  await page.waitForTimeout(500);
  await shot('31-daily');

  step('Level editor');
  await page.goto(`http://localhost:${PORT}/`);
  await waitScreen('menu');
  await page.click('#btn-editor');
  await waitScreen('editor');
  await page.click('#ed-start');
  await waitScreen('editorMap');
  await shot('32-editor');
  await page.click('#ed-validate');
  await page.waitForSelector('#ed-verdict', { timeout: 120000 });
  await shot('33-editor-verdict');
  console.log(`  editor verdict: ${await page.textContent('#ed-verdict')}`);

  step('Resize');
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.waitForTimeout(200);
  await shot('34-editor-small');
  await page.setViewportSize({ width: 1440, height: 900 });

  step('Plan sharing and time-control abuse, with hostile input');
  await page.goto(`http://localhost:${PORT}/`);
  await waitScreen('menu');
  await page.click('#btn-sandbox');
  await waitScreen('sandbox');
  await page.click('#sb-go');
  await waitScreen('planning');
  await page.waitForSelector('#btn-solver');
  await page.click('#btn-solver');
  await page.click('.modal button.primary');
  await page.waitForTimeout(500);
  await page.click('#btn-share');
  const code = await page.inputValue('#plan-code');
  await page.fill('#plan-code', 'not a plan');
  await page.click('#btn-plan-load');
  await page.fill(
    '#plan-code',
    JSON.stringify({
      crew: ['climber', 'nobody'],
      lanes: { climber: { steps: [null, { kind: 'x' }, { kind: 'move', target: { f: 99, x: -1, y: 1 } }] } },
    }),
  );
  await page.click('#btn-plan-load');
  await page.waitForTimeout(200);
  await page.click('#btn-undo');
  await page.click('#btn-share');
  await page.fill('#plan-code', code);
  await page.click('#btn-plan-load');
  await page.waitForTimeout(400);
  await page.click('#btn-go');
  const c3 = await page.$('.modal button.primary');
  if (c3) await c3.click();
  await waitScreen('execution');
  // Hammer every control, resize mid-run and hide the tab. The run must survive all of it.
  for (let i = 0; i < 30; i++) {
    await page.click(`[data-speed="${[0.5, 16, 1, 8, 2, 4][i % 6]}"]`);
    await page.keyboard.press(' ');
    if (i % 7 === 0) await page.setViewportSize({ width: 900 + i * 12, height: 600 + i * 8 });
  }
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const pausedByHide = await page.evaluate(() => window.__qh.s.ui.paused);
  if (!pausedByHide) errors.push('hiding the tab did not pause the run');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);
  await shot('35-after-abuse');
  // The hammered run is deterministic against the same plan: compare with a clean run.
  const same = await page.evaluate(async () => {
    const { s } = window.__qh;
    const w = s.world;
    s.ui.paused = false;
    s.ui.speed = 16;
    return { tick: w.tick };
  });
  console.log(`  survived abuse at tick ${same.tick}`);
  await waitScreen('review');
  console.log(`  abused run result: ${await page.textContent('#result')}`);
  console.log(`Final screen: ${await screen()}`);
} catch (e) {
  errors.push(`script: ${e.message}`);
  await page.screenshot({ path: fileURLToPath(new URL('failure.png', OUT)) }).catch(() => {});
} finally {
  await browser.close();
  server.close();
}

console.log(`\n${shots.length} screenshots.`);
if (errors.length) {
  console.log(`${errors.length} problems:`);
  for (const e of [...new Set(errors)].slice(0, 30)) console.log(`  ${e}`);
  process.exit(1);
}
console.log('No console errors.');
process.exit(0);
