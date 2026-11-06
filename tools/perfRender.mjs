// Frame cost in a real browser at the target load: 60 guards and 30 cameras on a large
// multi-floor map. Measures the sim tick and the canvas draw together. Headless Chromium draws
// in software, so this is a pessimistic stand-in for a laptop with a GPU.
import { chromium } from 'playwright';
import { startServer } from './serve.mjs';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const PORT = 8124;
const server = await startServer(PORT);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`http://localhost:${PORT}/`);
const result = await page.evaluate(async () => {
  const [
    { generateBuilding },
    { makeRoute },
    { createRng },
    { createRun },
    { createPlan, S },
    { standardMember },
    { Renderer },
  ] = await Promise.all(
    [
      'buildings/generator.js',
      'buildings/securityGen.js',
      'sim/rng.js',
      'sim/engine.js',
      'planning/plan.js',
      'crew/members.js',
      'render/renderer.js',
    ].map((p) => import(`/src/${p}`)),
  );
  const B = generateBuilding({ seed: 'perf', type: 'casino', difficulty: 3 });
  const rng = createRng('perf-load');
  while (B.guards.length < 60) {
    const route = makeRoute(rng, B, B.guards.length % B.floors.length, 4);
    if (route.length < 2) continue;
    B.guards.push({
      id: B.guards.length,
      type: 'private',
      post: false,
      route,
      f: route[0].f,
      x: route[0].x,
      y: route[0].y,
      breakAt: 500,
    });
  }
  while (B.cameras.length < 30) B.cameras.push({ ...B.cameras[B.cameras.length % 5], id: B.cameras.length });
  const members = ['safecracker', 'hacker', 'climber', 'muscle'].map((r) => standardMember(r));
  const plan = createPlan(
    'p',
    members.map((m) => m.id),
  );
  const front = B.entries.find((e) => e.kind === 'front');
  for (const m of members) plan.lanes[m.id].steps.push(S.enter(front.id), S.wait({ kind: 'now' }, 900));
  const world = createRun(B, members, plan, { variation: 'perf' });
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:1000px;height:800px';
  document.body.append(canvas);
  const r = new Renderer(canvas);
  r.setBuilding(B);
  r.frame();
  r.floor = B.ground;
  const samples = [];
  for (let i = 0; i < 400; i++) {
    const t = performance.now();
    // 1x speed is about one tick every six frames at 60 fps; measure the worse case of a tick per frame.
    world.step();
    r.draw({ world, live: true, reveal: true, alpha: 1 }, t / 1000);
    // Canvas commands are queued, so without this only issuing them would be timed.
    canvas.getContext('2d').getImageData(0, 0, 1, 1);
    samples.push(performance.now() - t);
    if (i % 20 === 0) await new Promise((res) => requestAnimationFrame(res));
  }
  samples.sort((a, b) => a - b);
  return {
    guards: world.guards.length,
    cameras: world.cameras.length,
    mean: samples.reduce((a, b) => a + b, 0) / samples.length,
    p95: samples[Math.floor(samples.length * 0.95)],
    worst: samples[samples.length - 1],
  };
});
console.log(
  `Tick plus draw with ${result.guards} guards and ${result.cameras} cameras: mean ${result.mean.toFixed(1)} ms, p95 ${result.p95.toFixed(1)} ms, worst ${result.worst.toFixed(1)} ms. A 60 fps frame is 16.7 ms.`,
);
await browser.close();
server.close();
process.exit(0);
