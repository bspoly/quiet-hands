// Replay and review. The replay is a re-simulation with the recorded orders, so it is exactly
// what happened. Shows the story, guard states over time, the cause of failure, the par
// comparison and the aftermath.
import { put, h, clear, clock, money } from '../dom.js';
import { MapView } from '../mapView.js';
import { startReal } from '../mission.js';
import { runToEnd } from '../../sim/engine.js';
import { explainRun, guardStateTimeline } from '../../analysis/explain.js';
import { evaluateRun, ACHIEVEMENTS } from '../../campaign/achievements.js';
import { applyAftermath } from '../../campaign/campaign.js';
import { STATE } from '../../guards/guard.js';
import { GUARD_TYPES } from '../../data/guardTypes.js';
import { coneColor } from '../../render/palette.js';

const REPLAY_RATES = [1, 4, 16];
const LANE_H = 16;
const SWIM_WIDTH = 350;
const CINEMATIC_EASE = 0.06;
const CINEMATIC_ZOOM = 30;
const EVENT_LEAD = 2;
const EVENT_HOLD = 5;

export function reviewScreen(app, { op, world }) {
  const run = op.runs[op.runs.length - 1];
  const story = explainRun(world);
  const outcome = world.outcome;
  const report = settle(app, op, world);
  const earned = app.earn(evaluateRun(outcome, { crewSize: op.members.length, par: op.par }));
  const map = new MapView(app, op.B);
  const side = h('div.sidebar', { style: { width: '380px', flexBasis: '380px' } });
  const bar = h('div.topbar');
  const ui = {
    tab: 'story',
    t: outcome.time,
    rate: 0,
    cinematic: !app.settings.reducedMotion,
    replay: null,
    focus: null,
  };

  // Re-simulating is cheap, so seeking is just stepping; only going backwards restarts.
  function seek(t) {
    ui.t = Math.max(0, Math.min(outcome.time, t));
    const tick = Math.round(ui.t / world.dt);
    if (!ui.replay || ui.replay.tick > tick) {
      ui.replay = startReal(op, run.variation, run.orders, run.members);
      map.renderer.lastEventIdx = 0;
    }
    while (ui.replay.tick < tick && !ui.replay.outcome) ui.replay.step();
    const r = document.getElementById('replay-scrub');
    if (r) r.value = ui.t;
    const c = document.getElementById('replay-clock');
    if (c) c.textContent = clock(ui.t);
  }

  function renderBar() {
    clear(bar);
    bar.append(
      h('h2', op.title),
      h(
        'button.small',
        {
          id: 'btn-replay',
          class: ui.rate ? 'active' : '',
          onclick: cycleRate,
          tip: 'Play the replay. Click for faster, then off.',
        },
        ui.rate ? `Playing ${ui.rate}x` : 'Play replay',
      ),
      h(
        'button.small',
        { id: 'btn-restart', onclick: () => ((ui.rate = ui.rate || 1), seek(0), renderBar()) },
        'From the top',
      ),
      h('span.mono', { id: 'replay-clock' }, clock(ui.t)),
      h('input', {
        type: 'range',
        id: 'replay-scrub',
        min: 0,
        max: outcome.time,
        step: 0.5,
        value: ui.t,
        style: { flex: '1 1 200px' },
        oninput: (e) => ((ui.rate = 0), seek(+e.target.value)),
      }),
      h(
        'label',
        { tip: 'Let the camera follow the action.' },
        h('input', {
          type: 'checkbox',
          id: 'chk-cinematic',
          checked: ui.cinematic,
          onchange: (e) => ((ui.cinematic = e.target.checked), !ui.cinematic && map.fit()),
        }),
        'Cinematic camera',
      ),
      h(
        'button.primary',
        { id: 'btn-continue', onclick: leave },
        op.kind === 'campaign' ? 'Back to the safehouse' : 'Done',
      ),
    );
  }

  function cycleRate() {
    const i = REPLAY_RATES.indexOf(ui.rate);
    ui.rate = i === REPLAY_RATES.length - 1 ? 0 : REPLAY_RATES[i + 1];
    if (ui.rate && ui.t >= outcome.time) seek(0);
    renderBar();
  }

  function leave() {
    if (op.kind === 'campaign') app.go('safehouse');
    else if (op.kind === 'tutorial') app.go('tutorial');
    else if (op.kind === 'daily') app.go('menu');
    else app.go('sandbox');
  }

  function renderSide() {
    clear(side);
    const tabs = [
      ['story', 'What happened'],
      ['guards', 'Guards'],
      ['par', 'Against par'],
    ];
    if (report) tabs.push(['money', 'Aftermath']);
    put(
      side,
      h(
        'div.sec',
        h(
          'div.big',
          {
            id: 'result',
            class: outcome.result === 'success' ? 'good' : outcome.result === 'failed' ? 'bad' : 'warn',
          },
          RESULT_TEXT[outcome.result] ?? outcome.result,
        ),
        h('div', { id: 'headline' }, story.headline),
        earned.length > 0 && h('div.gold', earned.map((id) => ACHIEVEMENTS[id].label).join(', ')),
      ),
      h(
        'div.tabs',
        tabs.map(([id, label]) =>
          h(
            'button',
            {
              id: `tab-${id}`,
              class: ui.tab === id ? 'active' : '',
              onclick: () => ((ui.tab = id), renderSide()),
            },
            label,
          ),
        ),
      ),
      h('div.scroll.grow', { style: { padding: '8px 10px' } }, panels[ui.tab]()),
    );
  }

  const panels = {
    story: () =>
      h(
        'div.feed',
        { id: 'story' },
        story.lines.map((l) =>
          h(`div.line.sev${l.severity}`, { onclick: () => jump(l) }, h('time', l.clock), l.text),
        ),
      ),
    guards: () => guardsPanel(),
    par: () => parPanel(),
    money: () => moneyPanel(),
  };

  function jump(l) {
    ui.rate = 0;
    seek(Math.max(0, l.t - EVENT_LEAD));
    if (l.f !== undefined) {
      map.setFloor(l.f);
      if (l.x !== undefined) ui.focus = { x: l.x, y: l.y };
    }
    renderBar();
  }

  function guardsPanel() {
    const lanes = guardStateTimeline(world).filter((_, i) => !world.guards[i].unknown);
    const c = h('canvas', {
      width: SWIM_WIDTH,
      height: Math.max(40, lanes.length * LANE_H + 4),
      id: 'swim',
      style: { width: `${SWIM_WIDTH}px`, maxWidth: '100%', cursor: 'pointer' },
      onclick: (e) => {
        const r = c.getBoundingClientRect();
        seek(((e.clientX - r.left) / r.width) * outcome.time);
      },
    });
    const g = c.getContext('2d');
    const pal = map.renderer.palette;
    const scale = c.width / Math.max(1, outcome.time);
    lanes.forEach((lane, i) => {
      for (const s of lane.spans) {
        g.fillStyle = s.state === STATE.DISABLED ? '#444' : coneColor(pal, s.state);
        g.globalAlpha = s.state === STATE.PATROL || s.state === STATE.POST ? 0.25 : 0.9;
        g.fillRect(s.from * scale, i * LANE_H + 2, Math.max(1, (s.to - s.from) * scale), LANE_H - 3);
      }
    });
    g.globalAlpha = 1;
    const seenBy = new Map();
    for (const d of world.detections)
      if (d.guard !== undefined) seenBy.set(d.guard, (seenBy.get(d.guard) ?? 0) + 1);
    return h(
      'div.col',
      h(
        'div.dim',
        'One row per guard, across the whole run. Blue is routine; yellow, orange and red are curious, searching and alert. Click to jump.',
      ),
      c,
      h(
        'table.data',
        lanes.map((lane) =>
          h(
            'tr',
            h('td', `Guard ${lane.id + 1}`),
            h('td.dim', GUARD_TYPES[lane.type]?.label),
            h('td', seenBy.get(lane.id) ? h('span.bad', 'spotted you') : ''),
          ),
        ),
      ),
    );
  }

  function parPanel() {
    const par = op.par;
    const s = outcome.stats;
    if (!par) return h('div.dim', 'No par recorded for this target.');
    const row = (label, you, best, lowerBetter = true, fmt = String) =>
      h(
        'tr',
        h('td', label),
        h('td', fmt(you)),
        h('td', fmt(best)),
        h(
          'td',
          (lowerBetter ? you <= best : you >= best)
            ? h('span.good', 'Under par')
            : h('span.dim', `${fmt(Math.abs(you - best))} off`),
        ),
      );
    return h(
      'div.col',
      h(
        'div.dim',
        'The solver played this target in the same sim. Here is how you compare with its best clean runs.',
      ),
      h(
        'table.data',
        h('tr', h('th', ''), h('th', 'You'), h('th', 'Par'), h('th', '')),
        row('Fastest clean', Math.round(outcome.time), Math.round(par.fastest.time), true, clock),
        row('Quietest (noise)', Math.round(s.noiseTotal), Math.round(par.quietest.noise)),
      ),
      h(
        'div',
        'Fastest: ',
        h('strong', `by the ${par.fastest.entryKind}`),
        `, ${par.fastest.roles.join(', ')}, at a ${par.fastest.style} pace.`,
      ),
      h(
        'div',
        'Quietest: ',
        h('strong', `by the ${par.quietest.entryKind}`),
        `, ${par.quietest.roles.join(', ')}, at a ${par.quietest.style} pace.`,
      ),
      op.approaches.length > 0 && h('div.dim', `The solver also got in by: ${op.approaches.join(', ')}.`),
      h('h3', 'Your numbers'),
      h(
        'table.data',
        [
          ['Detections', s.detections],
          ['Alarms', s.alarms],
          ['Knockouts', s.kos],
          ['Camera footage', s.footage],
          ['Bodies found', s.bodiesFound],
          ['Civilians panicked', s.civiliansPanicked],
        ].map(([k, v]) => h('tr', h('td', k), h('td', v))),
      ),
    );
  }

  function moneyPanel() {
    const r = report;
    return h(
      'div.col',
      { id: 'aftermath' },
      h(
        'table.data',
        h('tr', h('td', 'Loot, at street value'), h('td', money(r.rawValue))),
        outcome.getaway.chased &&
          h(
            'tr',
            h('td', 'Lost in the chase'),
            h('td.bad', `${Math.round(outcome.getaway.lostFraction * 100)}%`),
          ),
        h('tr', h('td', 'From the fence'), h('td', money(r.fenced))),
        h('tr', h('td', 'The boss takes'), h('td', money(r.bossCut))),
        r.shares.map((s) => h('tr', h('td', s.name), h('td', money(s.share)))),
        h('tr', h('td', h('strong', 'To the kitty')), h('td.gold', h('strong', money(r.payout)))),
      ),
      h('div', `Heat +${r.heatGained}, reputation +${r.repGained}.`),
      r.lines.map((l) => h('div.warn', l)),
    );
  }

  // A replay is only worth anything if it is exactly what happened, so check every time.
  const proof = runToEnd(startReal(op, run.variation, run.orders, run.members));
  if (JSON.stringify(proof) !== JSON.stringify(outcome)) {
    console.error(`Replay diverged: ${JSON.stringify(proof)} against ${JSON.stringify(outcome)}`);
  }

  renderBar();
  renderSide();
  seek(outcome.time);

  const center = h('div.col.grow', { style: { gap: 0, minHeight: 0 } }, bar, map.el);
  return {
    el: h('div.screen', center, side),
    ui,
    onEnter: () => map.fit(),
    onResize: () => map.fit(),
    onFrame(dt, now) {
      if (ui.rate) {
        const next = ui.t + dt * ui.rate;
        if (next >= outcome.time) {
          ui.rate = 0;
          seek(outcome.time);
          renderBar();
        } else seek(next);
      }
      // Only move the camera while the replay is playing, or just after a jump to an event.
      if (ui.cinematic && ui.replay && (ui.rate || ui.focus)) cinematic();
      map.draw({ world: ui.replay, reveal: true, alpha: 1 }, now);
    },
    onKey(e) {
      if (e.key === app.settings.keys.pause) {
        e.preventDefault();
        cycleRate();
      }
      if (e.key === app.settings.keys.floorUp) map.setFloor(map.floor + 1);
      if (e.key === app.settings.keys.floorDown) map.setFloor(map.floor - 1);
    },
  };

  // Follow the crew, cutting to whatever is about to matter.
  function cinematic() {
    const r = ui.replay;
    if (map.userMoved) {
      ui.cinematic = false;
      map.userMoved = false;
      renderBar();
      return;
    }
    const key = story.lines.find(
      (l) => l.severity >= 2 && l.x !== undefined && ui.t >= l.t - EVENT_LEAD && ui.t <= l.t + EVENT_HOLD,
    );
    if (ui.focus) {
      map.renderer.focus(ui.focus.x, ui.focus.y, CINEMATIC_ZOOM, CINEMATIC_EASE);
      ui.focusT = (ui.focusT ?? 0) + 1;
      if (ui.focusT > 60) {
        ui.focus = null;
        ui.focusT = 0;
      }
      return;
    }
    if (key) {
      if (key.f !== map.floor) map.setFloor(key.f);
      map.renderer.focus(key.x, key.y, CINEMATIC_ZOOM, CINEMATIC_EASE);
      return;
    }
    const c = r.crew.find((m) => m.active) ?? r.crew[0];
    if (!c) return;
    if (c.f !== map.floor) map.setFloor(c.f);
    map.renderer.focus(c.x, c.y, CINEMATIC_ZOOM * 0.8, CINEMATIC_EASE * 0.6);
  }
}

const RESULT_TEXT = {
  success: 'Clean getaway',
  partial: 'Partial score',
  escaped: 'Away, empty-handed',
  failed: 'Failed',
};

// Pay out once, the moment the run is reviewed.
function settle(app, op, world) {
  const outcome = world.outcome;
  if (op.kind === 'daily') {
    const key = op.B.seed.split('~')[0];
    const best = app.save.dailyBest[key];
    if (outcome.result === 'success' && (!best || outcome.time < best.time))
      app.save.dailyBest[key] = { time: outcome.time, value: outcome.value, clean: outcome.clean };
    app.persist();
    return null;
  }
  if (op.kind === 'tutorial') {
    if (outcome.result === 'success' && !app.save.tutorialDone.includes(op.lesson.index))
      app.save.tutorialDone.push(op.lesson.index);
    app.persist();
    return null;
  }
  if (op.kind !== 'campaign') return null;
  const c = app.save.campaign;
  // Crew tools are real stock: what got used is gone.
  for (const agent of world.crew) {
    const m = c.crew.find((x) => x.id === agent.id);
    if (m) m.loadout = { ...agent.tools };
  }
  const report = applyAftermath(
    c,
    op.job,
    outcome,
    op.members.map((m) => m.id),
  );
  delete app.save.plans[op.planKey];
  app.persist();
  return report;
}
