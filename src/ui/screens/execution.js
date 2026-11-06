// Execution: the plan runs. Pause any time, for as long as you like, and give live orders.
// Speed only changes how many fixed ticks run per frame, so it cannot change what happens.
import { put, h, clear, clock, money } from '../dom.js';
import { MapView, contextMenu } from '../mapView.js';
import { actionsAt } from '../mapActions.js';
import { startReal } from '../mission.js';
import { LEVELS } from '../../guards/response.js';
import { describeEvent } from '../../analysis/explain.js';
import { banterFor } from '../banter.js';
import { ROLES } from '../../data/roles.js';
import { RANK } from '../../guards/guard.js';
import { TutorialPanel } from '../tutorial.js';

const SPEEDS = [0.5, 1, 2, 4, 8, 16];
const MAX_TICKS_PER_FRAME = 40;
const FEED_MAX = 60;
const HUD_EVERY = 0.2;
const FOOT_NEAR = 3.5;
const SUSPICION_FULL = 80;

function capturePrev(w) {
  const save = (a) => {
    a.px = a.x;
    a.py = a.y;
    a.pf = a.f;
  };
  w.guards.forEach(save);
  w.crew.forEach(save);
  w.civilians.forEach(save);
}

export function executionScreen(app, { op }) {
  const variation = `live-${op.runs.length}`;
  const crewSnapshot = structuredClone(op.members);
  const world = startReal(op, variation);
  const map = new MapView(app, op.B, { onTile: tileClicked, intel: op.intel });
  const left = h('div.sidebar.left.scroll');
  const right = h('div.sidebar');
  const feed = h('div.feed.scroll.grow', { id: 'feed', style: { padding: '8px 10px' } });
  const top = h('div.topbar');
  const clockEl = h('span.big.mono', { id: 'run-clock' });
  const ladderEl = h('div.ladder', { id: 'ladder', tip: 'The response ladder.' });
  const timerEl = h('span.row');
  const takeEl = h('div.big.gold');
  const stressBars = new Map();
  const lesson = op.lesson ? new TutorialPanel(op.lesson, () => ({ op, world, app })) : null;
  if (lesson) map.el.append(lesson.el);
  const ui = {
    paused: false,
    speed: app.settings.speed,
    acc: 0,
    selected: op.members[0]?.id ?? null,
    hudT: 0,
    eventIdx: 0,
    follow: true,
    ended: false,
    lastAlarm: false,
  };
  app.audio.setAmbient(true);

  function tileClicked(f, x, y, e) {
    const c = world.crew.find((m) => m.id === ui.selected);
    if (!c || !c.active) return app.toast('Pick a crew member still on the job.', 'bad');
    const guards = world.guards.filter((g) => !g.transit);
    const sections = actionsAt({ ...op, intel: op.intel }, { ...c.member, loadout: c.tools }, f, x, y, {
      guards,
      mode: c.posture,
    }).map((s) => ({
      title: s.title,
      items: s.items.map((it) => ({
        ...it,
        run: () => {
          world.recordOrder({ type: 'insert', member: c.id, steps: it.steps() });
          app.toast(`${c.member.name}: order received.`);
        },
      })),
    }));
    if (sections.length) contextMenu(e.clientX, e.clientY, sections);
  }

  function setSpeed(s) {
    ui.speed = s;
    renderTop();
  }

  function togglePause() {
    ui.paused = !ui.paused;
    renderTop();
  }

  // Buttons are only rebuilt when they change. Rebuilding one between mouse down and mouse up
  // would eat the click, so everything that ticks is updated in place.
  function renderTop() {
    clear(top);
    put(
      top,
      h(
        'button',
        {
          id: 'btn-pause',
          class: ui.paused ? 'active' : '',
          onclick: togglePause,
          tip: `Pause and think (${app.settings.keys.pause === ' ' ? 'Space' : app.settings.keys.pause}). No clock runs while paused.`,
        },
        ui.paused ? 'Resume' : 'Pause',
      ),
      h(
        'div.row',
        { style: { gap: '2px' } },
        SPEEDS.map((s) =>
          h(
            'button.small',
            { class: ui.speed === s ? 'active' : '', 'data-speed': s, onclick: () => setSpeed(s) },
            `${s}x`,
          ),
        ),
      ),
      clockEl,
      ladderEl,
      timerEl,
      h('span.grow'),
      h(
        'button.danger',
        {
          id: 'btn-calloff',
          tip: 'Everyone runs for the van.',
          onclick: () =>
            app.confirm(
              'Call it off?',
              'Everyone drops everything and runs for the van.',
              () => world.recordOrder({ type: 'abortAll' }),
              'Call it off',
            ),
        },
        'Call off',
      ),
    );
    updateHud();
  }

  function updateHud() {
    const a = world.alert;
    clockEl.textContent = clock(world.t);
    if (ladderEl.dataset.level !== String(a.level)) {
      ladderEl.dataset.level = a.level;
      clear(ladderEl);
      put(
        ladderEl,
        LEVELS.map((name, i) =>
          h('div', { class: i <= a.level && i > 0 ? `on ${i >= 3 ? 'hot' : ''}` : '' }, name),
        ),
      );
    }
    clear(timerEl);
    put(timerEl, timers(a));
    takeEl.textContent = money(world.loot.reduce((s, l) => s + (l.taken ? l.value : 0), 0));
    for (const c of world.crew) {
      const bar = stressBars.get(c.id);
      if (!bar) continue;
      bar.style.width = `${c.stress}%`;
      bar.style.background = c.stress > 70 ? 'var(--bad)' : c.stress > 40 ? 'var(--warn)' : 'var(--accent)';
    }
    const key = leftKey();
    if (key !== ui.leftKey) renderLeft();
  }

  function statusOf(c) {
    if (c.status !== 'active') return c.status;
    if (c.panic) return 'Frozen';
    if (c.bolted) return 'Bolting';
    return c.work ? c.work.label : (c.stepLabel ?? 'Idle');
  }

  function leftKey() {
    return [
      ui.selected,
      ...world.crew.map((c) => `${statusOf(c)}|${c.posture}|${c.carrying.length}|${c.lane?.name}`),
    ].join(';');
  }

  function timers(a) {
    // Silent alarms stay hidden unless the crew has comms to overhear them.
    const hasComms = world.crew.some((c) => c.active && c.tools.comms > 0);
    const out = [];
    if (a.lockdownAt !== null && !a.lockdown)
      out.push(h('span.warn.mono', `Lockdown ${clock(Math.max(0, a.lockdownAt - world.t))}`));
    if (a.policeAt !== null && !a.policeHere && (!a.silent || hasComms))
      out.push(
        h('span.bad.mono', { id: 'police-eta' }, `Police ${clock(Math.max(0, a.policeAt - world.t))}`),
      );
    if (a.policeHere) out.push(h('span.bad', 'Police on site'));
    if (world.powerOut) out.push(h('span.warn', 'Power out'));
    return out;
  }

  function renderLeft() {
    ui.leftKey = leftKey();
    clear(left);
    stressBars.clear();
    put(
      left,
      h('div.sec', h('h3', 'Crew')),
      world.crew.map((c) => {
        const m = c.member;
        const bar = h('div', { style: { width: `${c.stress}%` } });
        stressBars.set(c.id, bar);
        return h(
          'div.sec',
          h(
            'div.crewcard',
            {
              class: `${ui.selected === c.id ? 'sel' : ''} ${c.active ? '' : 'out'}`,
              'data-crew': c.id,
              onclick: () => selectCrew(c),
            },
            h('div.row', h('strong', m.name), h('span.chip.right', ROLES[m.role]?.label ?? m.role)),
            h('div.dim', statusOf(c)),
            h('div.bar', { tip: 'Stress. At high stress the nervous freeze, then bolt.' }, bar),
            c.carrying.length > 0 && h('div.gold', c.carrying.map((id) => world.loot[id].label).join(', ')),
          ),
          ui.selected === c.id && c.active && orderButtons(c),
        );
      }),
      h('div.sec.dim', 'Click the map to give the selected crew member a live order.'),
    );
  }

  function orderButtons(c) {
    const branches = Object.keys(c.lane?.branches ?? {});
    return h(
      'div.row',
      { style: { marginTop: '4px' } },
      ['sneak', 'walk', 'run'].map((p) =>
        h(
          'button.small',
          {
            class: c.posture === p ? 'active' : '',
            onclick: () => world.recordOrder({ type: 'posture', member: c.id, posture: p }),
          },
          p,
        ),
      ),
      h(
        'button.small.danger',
        {
          'data-abort': c.id,
          onclick: () => world.recordOrder({ type: 'abort', member: c.id }),
          tip: 'Drop this and run for the van.',
        },
        'Run for it',
      ),
      branches.map((b) =>
        h(
          'button.small',
          {
            tip: 'Jump to this contingency now.',
            onclick: () => world.recordOrder({ type: 'branch', member: c.id, branch: b }),
          },
          `Go: ${b}`,
        ),
      ),
    );
  }

  function selectCrew(c) {
    ui.selected = c.id;
    if (c.active && c.f !== map.floor) map.setFloor(c.f);
    renderLeft();
  }

  function renderRight() {
    clear(right);
    put(
      right,
      h('div.sec', h('h3', 'Take so far'), takeEl),
      h('div.sec', h('h3', 'What is happening')),
      feed,
    );
  }

  // Sound and text for everything that happened since the last frame.
  function digestEvents() {
    let dirty = false;
    for (; ui.eventIdx < world.events.length; ui.eventIdx++) {
      const e = world.events[ui.eventIdx];
      if (e.type === 'noise') {
        const c = world.crew.find((m) => m.id === ui.selected);
        if (e.kind === 'footstep') {
          if (c && c.f === e.f && Math.hypot(c.x - e.x, c.y - e.y) < FOOT_NEAR)
            app.audio.footstep(world.grid.floors[e.f].surface[e.y * world.grid.W + e.x], e.radius > 2);
        } else app.audio.work(e.kind);
        continue;
      }
      if (e.type === 'alarm') app.audio.alarm();
      if (e.type === 'spotted') app.audio.spotted();
      const text = describeEvent(world, e);
      const quip = banterFor(world, e);
      if (text) addLine(e, text);
      if (quip) addLine(e, quip, 'dim');
      if (text || quip) dirty = true;
    }
    return dirty;
  }

  function addLine(e, text, cls = '') {
    const sev = ['captured', 'alarm', 'policeArrived', 'lockdown'].includes(e.type)
      ? 3
      : ['spotted', 'sensorTripped', 'policeCalled', 'panic', 'stepFailed', 'civilianPanic'].includes(e.type)
        ? 2
        : 0;
    const line = h(
      `div.line.sev${sev}`,
      { class: cls, onclick: () => e.f !== undefined && map.setFloor(e.f) },
      h('time', clock(e.t)),
      text,
    );
    feed.prepend(line);
    while (feed.children.length > FEED_MAX) feed.lastChild.remove();
  }

  function updateAudio() {
    let top = 0;
    let danger = 0;
    for (const g of world.guards) {
      if (g.disabled) continue;
      top = Math.max(top, g.suspicion);
      for (const a of g.awareness) danger = Math.max(danger, a);
      if (RANK[g.state] >= 4) danger = Math.max(danger, 0.7);
    }
    const tension = Math.min(1, Math.max(top / SUSPICION_FULL, danger, world.alert.level / 5));
    app.audio.update(tension, danger);
  }

  function finish() {
    if (ui.ended) return;
    ui.ended = true;
    app.audio.setAmbient(false);
    if (world.outcome.result === 'success') app.audio.success();
    else if (world.outcome.result === 'failed') app.audio.failure();
    op.runs.push({ variation, orders: world.orders.slice(), outcome: world.outcome, members: crewSnapshot });
    setTimeout(() => {
      if (app.screenName === 'execution') app.go('review', { op, world });
    }, 700);
  }

  const center = h('div.col.grow', { style: { gap: 0, minHeight: 0 } }, top, map.el);
  const el = h('div.screen', left, center, right);
  renderLeft();
  renderRight();
  renderTop();

  return {
    el,
    world,
    ui,
    map,
    onEnter: () => map.fit(),
    onResize: () => map.fit(),
    onExit: () => app.audio.setAmbient(false),
    // Pause rather than let a run go on unattended behind another tab.
    onVisibility(hidden) {
      if (hidden && !ui.ended) {
        ui.paused = true;
        renderTop();
      }
    },
    onFrame(dt, now) {
      if (!ui.paused && !world.outcome) {
        ui.acc += dt * ui.speed;
        let ran = 0;
        while (ui.acc >= world.dt && ran < MAX_TICKS_PER_FRAME && !world.outcome) {
          capturePrev(world);
          world.step();
          ui.acc -= world.dt;
          ran++;
        }
        // Falling behind at high speed drops the backlog; the sim itself is unaffected.
        if (ran === MAX_TICKS_PER_FRAME) ui.acc = 0;
      }
      if (world.outcome) finish();
      digestEvents();
      updateAudio();
      ui.hudT -= dt;
      if (ui.hudT <= 0) {
        ui.hudT = HUD_EVERY;
        updateHud();
      }
      const alpha = ui.paused ? 1 : Math.min(1, ui.acc / world.dt);
      map.draw({ world, intel: op.intel, live: true, selected: ui.selected, alpha }, now);
      lesson?.tick();
    },
    onKey(e) {
      const k = app.settings.keys;
      if (e.key === k.pause) {
        e.preventDefault();
        togglePause();
      } else if (e.key === k.speedUp)
        setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(ui.speed) + 1)]);
      else if (e.key === k.speedDown) setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(ui.speed) - 1)]);
      else if (e.key === k.floorUp) map.setFloor(map.floor + 1);
      else if (e.key === k.floorDown) map.setFloor(map.floor - 1);
    },
  };
}
