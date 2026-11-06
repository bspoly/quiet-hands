// The planner: a map, a timeline with one lane per crew member, ghost previews against what
// intel says the guards do, and the stress test. Every edit re-simulates the believed world,
// so block lengths, warnings and the ghost routes are always the sim's own answer.
import { put, h, clear, clock, pct, money, selectEl } from '../dom.js';
import { MapView, contextMenu } from '../mapView.js';
import { actionsAt } from '../mapActions.js';
import { createRun, runToEnd } from '../../sim/engine.js';
import { S, TRIGGER_KINDS, MODES, CONTINGENCY_EVENTS, sanitizePlan } from '../../planning/plan.js';
import { explainRun } from '../../analysis/explain.js';
import { evaluateStress } from '../../campaign/achievements.js';
import { runStress } from '../clients.js';
import { beliefOptions, setCrew, stressOptions, saveKeyFor } from '../mission.js';
import { ROLES } from '../../data/roles.js';
import { TOOLS, TOOL_IDS } from '../../data/tools.js';
import { makeLoadout } from '../../crew/members.js';
import { T } from '../../data/tunables.js';
import { intelCoverage } from '../../campaign/casing.js';
import { TutorialPanel } from '../tutorial.js';
import { withAlpha } from '../../render/renderer.js';

const TRACE_TICKS = 5;
const PREVIEW_DELAY = 120;
const MAX_UNDO = 200;
const PX_PER_S = 3;
const MIN_BLOCK_PX = 34;
const UNREACHED_S = 12;
const FRAGILE_WARN = 0.05;
const FRAGILE_BAD = 0.15;
const PLAY_RATES = [1, 4, 16];
const TRIGGER_LABELS = {
  now: 'Straight away',
  at: 'At a set time',
  signal: 'On a signal',
  clear: 'When nobody is looking',
  guardLeaves: 'When a guard moves off',
  cameraAway: 'When a camera looks away',
  after: 'After a delay',
};
const EVENT_LABELS = {
  spotted: 'If spotted',
  alarm: 'If the alarm goes off',
  police: 'If police are called',
  teammateDown: 'If a teammate is caught',
  stepFailed: 'If a step fails',
};

export function planningScreen(app, { op }) {
  if (!op.plan) {
    const saved = app.save.plans[saveKeyFor(op)];
    const ids = saved?.crew?.filter((id) => op.roster.some((m) => m.id === id)) ?? [];
    setCrew(op, ids);
    if (saved && ids.length) op.plan = sanitizePlan(saved, op.B, op.members).plan;
    if (!op.members.length) setCrew(op, defaultCrew(op));
  }
  const ui = {
    selected: op.members[0]?.id ?? null,
    list: 'main',
    step: null,
    undo: [],
    redo: [],
    preview: null,
    scrubT: 0,
    playing: 0,
    report: null,
    stressHandle: null,
    stressProgress: null,
    tab: 'step',
    placing: false,
  };
  const map = new MapView(app, op.B, { onTile: tileClicked, intel: op.intel });
  const left = h('div.sidebar.left.scroll');
  const right = h('div.sidebar');
  const timeline = h('div.timeline');
  const center = h('div.col.grow', { style: { gap: 0, minHeight: 0 } }, map.el, timeline);
  const lesson = op.lesson ? new TutorialPanel(op.lesson, () => ({ op, ui, app })) : null;
  if (lesson) map.el.append(lesson.el);
  let previewTimer = null;
  let scrubWorld = null;

  const member = () => op.members.find((m) => m.id === ui.selected) ?? null;
  const lane = () => op.plan.lanes[ui.selected];
  const stepList = () => {
    const l = lane();
    if (!l) return [];
    if (ui.list !== 'main' && !l.branches[ui.list]) ui.list = 'main';
    return ui.list === 'main' ? l.steps : l.branches[ui.list];
  };

  function snapshot() {
    ui.undo.push(JSON.stringify(op.plan));
    if (ui.undo.length > MAX_UNDO) ui.undo.shift();
    ui.redo.length = 0;
  }

  // All plan edits go through here: undo, autosave, re-preview.
  function edit(fn) {
    snapshot();
    fn();
    planChanged();
  }

  function planChanged() {
    app.save.plans[saveKeyFor(op)] = op.plan;
    app.persist();
    schedulePreview();
    renderAll();
  }

  function restore(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(op.plan));
    op.plan = JSON.parse(from.pop());
    // The crew is part of the plan, so it comes back too.
    op.members = op.plan.crew.map((id) => op.roster.find((m) => m.id === id)).filter(Boolean);
    if (!op.plan.lanes[ui.selected]) ui.selected = op.members[0]?.id ?? null;
    planChanged();
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(computePreview, PREVIEW_DELAY);
  }

  // The full believed run: durations, warnings and routes for the whole plan.
  function computePreview() {
    if (!op.members.length) {
      ui.preview = null;
      scrubWorld = null;
      renderTimeline();
      renderRight();
      return;
    }
    const world = createRun(op.B, op.members, op.plan, { ...beliefOptions(op), variation: 'preview' });
    const traces = Object.fromEntries(op.members.map((m) => [m.id, []]));
    world.postStep = (w) => {
      if (w.tick % TRACE_TICKS) return;
      for (const c of w.crew) if (c.active) traces[c.id].push(c.f, c.x, c.y);
    };
    runToEnd(world);
    const spans = {};
    const open = {};
    for (const e of world.events) {
      if (e.type === 'step') {
        if (open[e.actor]) open[e.actor].to = e.t;
        const span = { step: e.step, from: e.t, to: world.t };
        (spans[e.actor] ??= []).push(span);
        open[e.actor] = span;
      } else if (e.type === 'escaped' || e.type === 'captured') {
        const who = e.type === 'escaped' ? e.actor : e.target;
        if (open[who]) open[who].to = e.t;
      }
    }
    const story = explainRun(world);
    ui.preview = { outcome: world.outcome, traces, spans, story, duration: world.outcome.time };
    ui.scrubT = Math.min(ui.scrubT, ui.preview.duration);
    scrubWorld = null;
    seek(ui.scrubT);
    renderTimeline();
    renderRight();
    renderLeft();
  }

  // Scrubbing replays the believed world; only a backwards move has to restart it.
  function seek(t) {
    ui.scrubT = t;
    const tick = Math.round(t / T.tick);
    if (!scrubWorld || scrubWorld.tick > tick)
      scrubWorld = createRun(op.B, op.members, op.plan, { ...beliefOptions(op), variation: 'preview' });
    while (scrubWorld.tick < tick && !scrubWorld.outcome) scrubWorld.step();
    updateHead();
  }

  function addSteps(steps) {
    if (!ui.selected) return app.toast('Pick a crew member first.', 'bad');
    edit(() => {
      const list = stepList();
      const at = ui.step ? list.findIndex((s) => s.id === ui.step) + 1 : list.length;
      list.splice(at || list.length, 0, ...steps);
      ui.step = steps[steps.length - 1].id;
    });
  }

  function tileClicked(f, x, y, e) {
    if (ui.placing) {
      edit(() => (lane().start = { f, x, y }));
      ui.placing = false;
      return app.toast('Start position set.');
    }
    const m = member();
    if (!m) return app.toast('Pick a crew member first.', 'bad');
    const guards = (scrubWorld?.guards ?? []).filter((g) => !g.unknown && (op.intel.guards[g.id] ?? 0) >= 1);
    const sections = actionsAt(op, m, f, x, y, { guards, mode: 'sneak' }).map((s) => ({
      title: s.title,
      items: s.items.map((it) => ({ ...it, run: () => addSteps(it.steps()) })),
    }));
    if (!sections.length) return;
    contextMenu(e.clientX, e.clientY, sections);
  }

  function renderLeft() {
    clear(left);
    const inCrew = new Set(op.members.map((m) => m.id));
    put(
      left,
      h(
        'div.sec',
        h('h3', op.title),
        h(
          'div.dim',
          op.kind === 'campaign'
            ? 'Plan against what you found. The dark parts of the map could hold anything.'
            : 'Everything on this target is known.',
        ),
        op.kind === 'campaign' && h('div', 'Intel: ', pct(intelCoverage(op.B, op.intel))),
      ),
      scheduleSection(),
      h(
        'div.sec',
        h('h3', 'Crew on this job'),
        h(
          'div.col',
          { style: { gap: '4px' } },
          op.roster.map((m) => {
            const on = inCrew.has(m.id);
            return h(
              'div.crewcard',
              {
                class: `${ui.selected === m.id ? 'sel' : ''} ${on ? '' : 'out'}`,
                'data-member': m.id,
                tip: `${ROLES[m.role]?.desc ?? ''} Kit: ${
                  Object.keys(m.loadout)
                    .filter((t) => m.loadout[t] > 0)
                    .map((t) => TOOLS[t]?.label ?? t)
                    .join(', ') || 'none'
                }.`,
                onclick: () => selectMember(m),
              },
              h('div.row', h('strong', m.name), h('span.chip.right', ROLES[m.role]?.label ?? m.role)),
              h(
                'div.row',
                on
                  ? h(
                      'button.small',
                      { onclick: (e) => (e.stopPropagation(), toggleCrew(m, false)) },
                      'Bench',
                    )
                  : h(
                      'button.small',
                      { class: 'primary', onclick: (e) => (e.stopPropagation(), toggleCrew(m, true)) },
                      'Add to crew',
                    ),
                on && h('span.dim', `${op.plan.lanes[m.id]?.steps.length ?? 0} steps`),
              ),
            );
          }),
        ),
      ),
      op.freePlacement &&
        h(
          'div.sec',
          h('h3', 'Sandbox'),
          h(
            'button',
            {
              id: 'btn-place',
              class: ui.placing ? 'active' : '',
              onclick: () => ((ui.placing = !ui.placing), renderLeft()),
              tip: 'Click the map to start this crew member anywhere.',
            },
            'Place crew member',
          ),
          member() &&
            h(
              'div.row',
              { style: { marginTop: '6px' } },
              selectEl([['', 'Give any tool...'], ...TOOL_IDS.map((t) => [t, TOOLS[t].label])], '', (t) => {
                if (!t) return;
                Object.assign(member().loadout, { [t]: (member().loadout[t] ?? 0) + makeLoadout([t])[t] });
                renderAll();
                schedulePreview();
              }),
            ),
        ),
      h(
        'div.sec',
        h('h3', 'Plan'),
        h(
          'div.col',
          { style: { gap: '4px' } },
          h(
            'button',
            {
              tip: 'Add a pause, or a wait for something to happen.',
              onclick: () => addSteps([S.wait({ kind: 'now' }, 5)]),
            },
            'Wait',
          ),
          h(
            'button',
            {
              tip: 'Send a signal other lanes can wait on.',
              onclick: () => addSteps([S.signal(`signal${countSignals() + 1}`)]),
            },
            'Send a signal',
          ),
          followButton(),
          h(
            'button',
            { tip: 'Head for the van.', id: 'btn-leave', onclick: () => addSteps([S.exit('sneak')]) },
            'Leave',
          ),
          h(
            'button',
            {
              tip: 'Change into a uniform.',
              disabled: !member()?.loadout.disguise,
              onclick: () => addSteps([S.action('disguise', null)]),
            },
            'Put on disguise',
          ),
          h(
            'button',
            {
              tip: 'Everyone drops what they are doing and runs for the van if the alarm goes off.',
              id: 'btn-template-flee',
              onclick: addFleeTemplate,
            },
            'Template: run on alarm',
          ),
          h(
            'button',
            {
              tip: "Wait until this crew member is out of everyone's sight, then carry on.",
              onclick: () => addSteps([S.wait({ kind: 'clear' }, 0)]),
            },
            'Template: wait until clear',
          ),
          op.solverPlan &&
            op.kind !== 'campaign' &&
            h(
              'button',
              {
                id: 'btn-solver',
                tip: "Load the solver's own clean plan, to study or to pick apart. Replaces this plan.",
                onclick: loadSolver,
              },
              'Show me a working plan',
            ),
          h(
            'button',
            {
              id: 'btn-share',
              tip: 'Trade plans for this seed: send a code to a friend, or try to beat theirs.',
              onclick: sharePlan,
            },
            'Share or load a plan',
          ),
        ),
      ),
      h(
        'div.sec',
        h(
          'div.row',
          h('button', { onclick: () => back() }, 'Back'),
          h(
            'button',
            {
              onclick: () => restore(ui.undo, ui.redo),
              disabled: !ui.undo.length,
              tip: 'Undo (Ctrl+Z)',
              id: 'btn-undo',
            },
            'Undo',
          ),
          h(
            'button',
            {
              onclick: () => restore(ui.redo, ui.undo),
              disabled: !ui.redo.length,
              tip: 'Redo (Ctrl+Y)',
              id: 'btn-redo',
            },
            'Redo',
          ),
        ),
      ),
    );
  }

  // What an insider told you. Times are in the same clock as the timeline.
  function scheduleSection() {
    if (!op.intel.schedule) return null;
    const s = op.B.schedule;
    const row = (label, t, tip) =>
      h('div.row', { tip }, h('span.dim', label), h('span.mono.right', clock(t)));
    return h(
      'div.sec',
      { id: 'schedule' },
      h('h3', 'The schedule'),
      row('Shift change', s.shiftAt, 'Guards hand over, the monitor looks away, and routes reverse.'),
      s.vaultWindow &&
        row('Vault time lock opens', s.vaultWindow.at, `Secure doors release for ${s.vaultWindow.length} s.`),
      s.outage && row('Power cut', s.outage.at, `Lights, cameras and sensors die for ${s.outage.length} s.`),
    );
  }

  function countSignals() {
    let n = 0;
    for (const id of op.plan.crew) n += op.plan.lanes[id].steps.filter((s) => s.kind === 'signal').length;
    return n;
  }

  function followButton() {
    const others = op.members.filter((m) => m.id !== ui.selected);
    if (!others.length)
      return h('button', { disabled: true, tip: 'Needs a second crew member.' }, 'Follow someone');
    return selectEl(
      [['', 'Follow...'], ...others.map((m) => [m.id, m.name])],
      '',
      (id) => id && addSteps([S.follow(id)]),
      { tip: 'Stay with them and help with any door they cannot open.', id: 'sel-follow' },
    );
  }

  function addFleeTemplate() {
    edit(() => {
      for (const id of op.plan.crew) {
        const l = op.plan.lanes[id];
        l.branches.flee = [S.exit('run', { cautious: false })];
        l.contingencies = l.contingencies.filter((c) => c.on !== 'alarm');
        l.contingencies.push({ on: 'alarm', branch: 'flee' });
      }
    });
    app.toast('Everyone will run for the van if the alarm goes off.');
  }

  // A plan code is the plan itself. Anything odd in one is dropped by sanitizePlan on the way in.
  function sharePlan() {
    const box = h('textarea', { rows: 8, id: 'plan-code', value: JSON.stringify(op.plan) });
    const load = () => {
      let raw;
      try {
        raw = JSON.parse(box.value);
      } catch {
        return app.toast('That is not a plan code.', 'bad');
      }
      const ids = (Array.isArray(raw?.crew) ? raw.crew : []).filter((id) =>
        op.roster.some((m) => m.id === id),
      );
      if (!ids.length) return app.toast('None of that crew is available here.', 'bad');
      edit(() => {
        setCrew(op, ids);
        const { plan, warnings } = sanitizePlan(raw, op.B, op.members);
        op.plan = plan;
        if (warnings.length) app.toast(`Loaded, with ${warnings.length} problems dropped.`, 'bad');
        ui.selected = ids[0];
        ui.list = 'main';
        ui.step = null;
      });
      app.closeModal();
      app.toast('Plan loaded.');
    };
    app.modal(
      h('h2', 'Share or load a plan'),
      h(
        'p.dim',
        `Works for this exact target: seed ${op.B.seed}. Same seed and same plan always play out the same way.`,
      ),
      box,
      h(
        'div.row',
        h('button.primary', { id: 'btn-plan-load', onclick: load }, 'Load this plan'),
        h('button', { onclick: () => app.closeModal() }, 'Close'),
      ),
    );
  }

  function loadSolver() {
    app.confirm(
      "Load the solver's plan?",
      `It goes in by the ${op.solverEntry} with a stock crew, replacing your plan and crew. It works in the sim as generated; your intel may not show why.`,
      () => {
        edit(() => {
          op.roster = [
            ...op.roster.filter((m) => !op.solverMembers.some((s) => s.id === m.id)),
            ...structuredClone(op.solverMembers),
          ];
          op.members = op.solverMembers.map((s) => op.roster.find((m) => m.id === s.id));
          op.plan = structuredClone(op.solverPlan);
          ui.selected = op.members[0].id;
          ui.list = 'main';
          ui.step = null;
        });
      },
      'Load it',
    );
  }

  function selectMember(m) {
    if (!op.members.includes(m)) return;
    ui.selected = m.id;
    ui.list = 'main';
    ui.step = null;
    renderAll();
  }

  function toggleCrew(m, on) {
    edit(() => {
      const ids = op.members.map((x) => x.id);
      setCrew(op, on ? [...ids, m.id] : ids.filter((id) => id !== m.id));
      if (on) ui.selected = m.id;
      else if (ui.selected === m.id) ui.selected = op.members[0]?.id ?? null;
      ui.step = null;
      ui.list = 'main';
    });
  }

  function back() {
    clearTimeout(previewTimer);
    ui.stressHandle?.cancel();
    if (op.kind === 'campaign') app.go('casing', { op });
    else if (op.kind === 'sandbox' || op.kind === 'custom') app.go('sandbox');
    else if (op.kind === 'tutorial') app.go('tutorial');
    else app.go('menu');
  }

  function renderTimeline() {
    clear(timeline);
    const p = ui.preview;
    const dur = Math.max(p?.duration ?? 60, 60) + 20;
    const tools = h(
      'div.tl-tools',
      h(
        'button.small',
        {
          id: 'btn-play',
          class: ui.playing ? 'active' : '',
          tip: 'Play the ghost preview. Click again for faster, then off.',
          onclick: cyclePlay,
        },
        ui.playing ? `Playing ${ui.playing}x` : 'Play preview',
      ),
      h('span.mono', { id: 'tl-clock' }, clock(ui.scrubT)),
      h('input', {
        type: 'range',
        id: 'scrub',
        min: 0,
        max: Math.round(dur),
        value: Math.round(ui.scrubT),
        style: { flex: '1 1 160px', minWidth: '100px' },
        oninput: (e) => seek(+e.target.value),
        tip: 'Scrub through the ghost preview.',
      }),
      laneSelector(),
      h('span.grow'),
      p &&
        h(
          'span',
          {
            id: 'preview-result',
            class: p.outcome.clean ? 'good' : p.outcome.result === 'success' ? 'warn' : 'bad',
            tip: 'What this plan does against the guards and cameras you know about.',
          },
          `Preview: ${p.outcome.clean ? 'clean' : p.outcome.result} in ${clock(p.duration)}`,
        ),
      h('button.primary', { id: 'btn-go', disabled: !op.members.length, onclick: go }, 'Run the job'),
    );
    const body = h('div.tl-body');
    const width = dur * PX_PER_S;
    const ruler = h('div.tl-ruler', {
      style: { width: `${width}px` },
      onclick: (e) => seek(Math.max(0, (e.clientX - ruler.getBoundingClientRect().left) / PX_PER_S)),
    });
    for (let t = 0; t < dur; t += 30)
      ruler.append(h('span', { style: { left: `${t * PX_PER_S}px` } }, clock(t)));
    for (const b of ui.report?.timeline ?? [])
      ruler.append(
        h('div.tl-heat', {
          tip: `${pct(b.rate)} of stress runs first went wrong here.`,
          style: {
            left: `${b.t * PX_PER_S}px`,
            width: `${15 * PX_PER_S}px`,
            opacity: Math.min(1, b.rate * 4),
          },
        }),
      );
    ui.head = h('div.tl-head', { style: { left: `${120 + ui.scrubT * PX_PER_S}px` } });
    put(body, ruler);
    for (const m of op.members) body.append(laneRow(m, width));
    put(body, ui.head);
    put(timeline, tools, body);
  }

  function laneSelector() {
    const l = lane();
    if (!l) return null;
    const names = ['main', ...Object.keys(l.branches)];
    return selectEl(
      names.map((n) => [n, n === 'main' ? 'Main plan' : `Branch: ${n}`]),
      ui.list,
      (v) => ((ui.list = v), (ui.step = null), renderAll()),
      { tip: 'Which list of steps you are editing.', id: 'sel-branch' },
    );
  }

  function fragility(id) {
    const s = ui.report?.steps.find((x) => x.stepId === id);
    if (!s) return '';
    return s.rate >= FRAGILE_BAD ? ' fragile-2' : s.rate >= FRAGILE_WARN ? ' fragile-1' : '';
  }

  function stepTitle(s) {
    switch (s.kind) {
      case 'move':
        return `${s.mode ?? 'sneak'} (${s.target.x},${s.target.y})`;
      case 'action':
        return s.label ?? s.action;
      case 'wait':
        return s.trigger.kind === 'now'
          ? `wait ${s.seconds}s`
          : `wait: ${TRIGGER_LABELS[s.trigger.kind].toLowerCase()}`;
      case 'signal':
        return `signal ${s.signal}`;
      case 'follow':
        return `follow ${s.member}`;
      case 'enter':
        return `enter ${op.B.entries[s.entry]?.kind}`;
      case 'exit':
        return 'leave';
      default:
        return s.kind;
    }
  }

  function laneRow(m, width) {
    const l = op.plan.lanes[m.id];
    const steps = m.id === ui.selected && ui.list !== 'main' ? (l.branches[ui.list] ?? []) : l.steps;
    const spans = ui.list === 'main' || m.id !== ui.selected ? (ui.preview?.spans[m.id] ?? []) : [];
    const track = h('div.tl-track', { style: { width: `${width}px` } });
    let cursor = 0;
    let endPx = 0;
    for (const s of steps) {
      const span = spans.find((x) => x.step === s.id);
      // Very short steps get a minimum width. Push the next one along so none is ever covered.
      const left = Math.max(span ? span.from : cursor, endPx / PX_PER_S);
      const seconds = span ? Math.max(0.1, span.to - span.from) : UNREACHED_S;
      cursor = left + seconds;
      endPx = left * PX_PER_S + Math.max(MIN_BLOCK_PX, seconds * PX_PER_S);
      const titled = stepTitle(s);
      const block = h(
        `div.tl-block.kind-${s.kind}${span ? '' : '.unreached'}${s.id === ui.step ? '.sel' : ''}${fragility(s.id)}`,
        {
          'data-step': s.id,
          tip: `${titled}${span ? `: ${clock(span.from)} to ${clock(span.to)}` : ': not reached in the preview'}`,
          style: { left: `${left * PX_PER_S}px`, width: `${Math.max(MIN_BLOCK_PX, seconds * PX_PER_S)}px` },
          onclick: () => {
            ui.selected = m.id;
            ui.step = s.id;
            ui.tab = 'step';
            if (span) seek(span.from);
            renderAll();
          },
        },
        titled,
      );
      track.append(block);
    }
    return h(
      'div.tl-lane',
      { class: m.id === ui.selected ? 'sel' : '' },
      h('div.tl-name', { onclick: () => selectMember(m), tip: m.name }, h('strong', m.name)),
      track,
    );
  }

  function updateHead() {
    if (ui.head) ui.head.style.left = `${120 + ui.scrubT * PX_PER_S}px`;
    const c = document.getElementById('tl-clock');
    if (c) c.textContent = clock(ui.scrubT);
    const r = document.getElementById('scrub');
    if (r) r.value = Math.round(ui.scrubT);
  }

  function cyclePlay() {
    const i = PLAY_RATES.indexOf(ui.playing);
    ui.playing = i === PLAY_RATES.length - 1 ? 0 : PLAY_RATES[i + 1];
    renderTimeline();
  }

  function renderRight() {
    clear(right);
    const tabs = [
      ['step', 'Step'],
      ['warn', 'Warnings'],
      ['stress', 'Stress test'],
      ['branch', 'If it goes wrong'],
    ];
    put(
      right,
      h(
        'div.tabs',
        tabs.map(([id, label]) =>
          h(
            'button',
            {
              class: ui.tab === id ? 'active' : '',
              id: `tab-${id}`,
              onclick: () => ((ui.tab = id), renderRight()),
            },
            label,
          ),
        ),
      ),
      h(
        'div.scroll.grow',
        { style: { padding: '8px 10px' } },
        ui.tab === 'step'
          ? stepPanel()
          : ui.tab === 'warn'
            ? warnPanel()
            : ui.tab === 'stress'
              ? stressPanel()
              : branchPanel(),
      ),
    );
  }

  function selectedStep() {
    return stepList().find((s) => s.id === ui.step) ?? null;
  }

  function stepPanel() {
    const s = selectedStep();
    if (!s) {
      return h(
        'div.col',
        h(
          'div.dim',
          ui.selected
            ? 'Click the map to give this crew member a step. Click a block in the timeline to edit it.'
            : 'Add someone to the crew to begin.',
        ),
        h('div.dim', 'New steps go after the selected one, or at the end.'),
      );
    }
    const list = stepList();
    const i = list.indexOf(s);
    const set = (patch) => edit(() => Object.assign(s, patch));
    const t = s.trigger;
    const triggerExtras = () => {
      const setT = (patch) => edit(() => (s.trigger = { ...t, ...patch }));
      switch (t.kind) {
        case 'at':
          return h(
            'label',
            'Time (s) ',
            h('input', {
              type: 'number',
              min: 0,
              value: t.value ?? 0,
              onchange: (e) => setT({ value: +e.target.value }),
            }),
          );
        case 'after':
          return h(
            'label',
            'Delay (s) ',
            h('input', {
              type: 'number',
              min: 0,
              value: t.value ?? 0,
              onchange: (e) => setT({ value: +e.target.value }),
            }),
          );
        case 'signal':
          return h(
            'label',
            'Signal ',
            selectEl(
              allSignals().map((n) => [n, n]),
              t.value,
              (v) => setT({ value: v }),
            ),
          );
        case 'guardLeaves':
          return h(
            'label',
            'Guard ',
            selectEl(
              knownGuards().map((g) => [g.id, `Guard ${g.id + 1}`]),
              t.guard,
              (v) => setT({ guard: +v }),
            ),
          );
        case 'cameraAway':
          return h(
            'label',
            'Camera ',
            selectEl(
              op.intel.cameras.map((id) => [id, `Camera ${id + 1}`]),
              t.camera,
              (v) => setT({ camera: +v }),
            ),
          );
        default:
          return null;
      }
    };
    return h(
      'div.col',
      h('strong', stepTitle(s)),
      h(
        'label',
        'Start ',
        selectEl(
          TRIGGER_KINDS.map((k) => [k, TRIGGER_LABELS[k]]),
          t.kind,
          (v) => set({ trigger: { kind: v } }),
          { id: 'sel-trigger' },
        ),
      ),
      triggerExtras(),
      s.kind === 'wait' &&
        h(
          'label',
          'Then wait (s) ',
          h('input', {
            type: 'number',
            min: 0,
            value: s.seconds ?? 0,
            onchange: (e) => set({ seconds: +e.target.value }),
          }),
        ),
      ['move', 'action', 'exit', 'enter', 'follow'].includes(s.kind) &&
        h(
          'label',
          'Pace ',
          selectEl(MODES, s.mode ?? 'sneak', (v) => set({ mode: v }), { id: 'sel-mode' }),
        ),
      ['move', 'action', 'exit', 'enter'].includes(s.kind) &&
        h(
          'label',
          { tip: 'Watch guards and cameras, and wait or back off rather than walk into sight.' },
          h('input', {
            type: 'checkbox',
            id: 'chk-cautious',
            checked: s.cautious !== false,
            onchange: (e) => set({ cautious: e.target.checked }),
          }),
          'Cautious',
        ),
      s.kind === 'signal' &&
        h(
          'label',
          'Name ',
          h('input', {
            type: 'text',
            value: s.signal,
            onchange: (e) => set({ signal: e.target.value.slice(0, 40) || 'go' }),
          }),
        ),
      ['move', 'action', 'enter', 'exit'].includes(s.kind) &&
        h(
          'label',
          { tip: 'How long to wait for a clear moment before going anyway.' },
          'Patience (s) ',
          h('input', {
            type: 'number',
            min: 1,
            value: s.timeout ?? 60,
            onchange: (e) => set({ timeout: +e.target.value }),
          }),
        ),
      h(
        'label',
        'If this fails ',
        selectEl(
          [
            ['', 'Carry on'],
            ['abort', 'Run for the van'],
            ...Object.keys(lane().branches).map((b) => [b, `Branch: ${b}`]),
          ],
          s.onFail ?? '',
          (v) => set({ onFail: v || undefined }),
        ),
      ),
      h(
        'div.row',
        h(
          'button.small',
          {
            disabled: i <= 0,
            id: 'btn-step-up',
            onclick: () => edit(() => ([list[i - 1], list[i]] = [list[i], list[i - 1]])),
          },
          'Earlier',
        ),
        h(
          'button.small',
          {
            disabled: i >= list.length - 1,
            id: 'btn-step-down',
            onclick: () => edit(() => ([list[i + 1], list[i]] = [list[i], list[i + 1]])),
          },
          'Later',
        ),
        h('button.small.danger', { id: 'btn-step-del', onclick: deleteStep }, 'Delete'),
      ),
    );
  }

  function deleteStep() {
    const list = stepList();
    const i = list.findIndex((s) => s.id === ui.step);
    if (i < 0) return;
    edit(() => {
      list.splice(i, 1);
      ui.step = list[Math.min(i, list.length - 1)]?.id ?? null;
    });
  }

  function allSignals() {
    const names = new Set(['go']);
    for (const id of op.plan.crew) {
      const l = op.plan.lanes[id];
      for (const list of [l.steps, ...Object.values(l.branches)])
        for (const s of list) if (s.kind === 'signal') names.add(s.signal);
    }
    return [...names];
  }

  function knownGuards() {
    return op.B.guards.filter((g) => (op.intel.guards[g.id] ?? 0) >= 1);
  }

  function warnPanel() {
    const p = ui.preview;
    if (!p) return h('div.dim', 'Nothing to preview yet.');
    const lines = p.story.lines.filter(
      (l) => l.severity >= 1 || l.type === 'lootTaken' || l.type === 'escaped',
    );
    return h(
      'div.col',
      h('div', p.story.headline),
      h('div.dim', 'A ghost run against everything you know. What you do not know is not in here.'),
      h(
        'div.feed',
        { id: 'warnings' },
        lines.map((l) =>
          h(`div.line.sev${l.severity}`, { onclick: () => jumpTo(l) }, h('time', l.clock), l.text),
        ),
      ),
    );
  }

  function jumpTo(l) {
    seek(l.t);
    if (l.f !== undefined) {
      map.setFloor(l.f);
      map.renderer.focus(l.x, l.y, null, 1);
    }
  }

  function stressPanel() {
    const c = app.save.campaign;
    const lvl = op.kind === 'campaign' && c ? c.safehouse.planning : 0;
    const runs = T.stressRuns * (1 + lvl) * (ui.stressSize ?? 1);
    const r = ui.report;
    return h(
      'div.col',
      h(
        'div.dim',
        'Runs the plan with shifted guard timing, unlucky locks, louder footsteps and stale intel. It only knows what you know.',
      ),
      h(
        'div.row',
        selectEl(
          [
            [1, `${T.stressRuns * (1 + lvl)} runs`],
            [2.5, `${T.stressRuns * (1 + lvl) * 2.5} runs`],
          ],
          ui.stressSize ?? 1,
          (v) => {
            ui.stressSize = +v;
            renderRight();
          },
          { id: 'stress-size' },
        ),
        ui.stressProgress === null
          ? h(
              'button.primary',
              { id: 'btn-stress', disabled: !op.members.length, onclick: () => startStress(runs) },
              'Run stress test',
            )
          : h('button', { onclick: cancelStress }, `Stop (${ui.stressProgress}/${runs})`),
      ),
      r &&
        h(
          'div.big',
          { id: 'stress-rate', class: r.successRate > 0.75 ? 'good' : r.successRate > 0.4 ? 'warn' : 'bad' },
          `${pct(r.successRate)} success`,
        ),
      r &&
        h(
          'table.data',
          h('tr', h('td', 'Clean, with nobody the wiser'), h('td', pct(r.cleanRate))),
          h('tr', h('td', 'Alarm raised'), h('td', pct(r.alarmRate))),
          h('tr', h('td', 'Police called'), h('td', pct(r.policeRate))),
          h('tr', h('td', 'Mean time'), h('td', clock(r.meanTime))),
          h('tr', h('td', 'Mean take'), h('td', money(r.meanValue))),
        ),
      r && r.causes.length > 0 && h('h3', 'What goes wrong first'),
      r &&
        h(
          'div.feed',
          r.causes.map((k) =>
            h(
              'div',
              h('strong', pct(k.rate)),
              ` ${k.text}`,
              k.step ? h('span.dim', ` during ${k.step}`) : '',
            ),
          ),
        ),
      r?.mostAtRisk &&
        h(
          'div',
          'Most at risk: ',
          h('strong', r.mostAtRisk.name),
          ` (caught in ${pct(r.mostAtRisk.caughtRate)}, seen in ${pct(r.mostAtRisk.spottedRate)})`,
        ),
      r?.weakestStep &&
        h(
          'div',
          'Weakest step: ',
          h('strong', r.weakestStep.step),
          h('span.dim', ` (${r.weakestStep.member})`),
          r.weakestStep.stepId &&
            h(
              'button.small',
              { style: { marginLeft: '6px' }, onclick: () => selectStepById(r.weakestStep) },
              'Show',
            ),
        ),
      r &&
        h(
          'div.dim',
          'Fragile steps are underlined on the timeline; red on the ruler marks when things first go wrong.',
        ),
    );
  }

  function selectStepById(w) {
    if (!op.plan.lanes[w.member]) return;
    ui.selected = w.member;
    ui.list = 'main';
    ui.step = w.stepId;
    ui.tab = 'step';
    renderAll();
  }

  function startStress(runs) {
    ui.stressProgress = 0;
    renderRight();
    ui.stressHandle = runStress(
      op.B,
      op.members,
      JSON.parse(JSON.stringify(op.plan)),
      stressOptions(op, runs),
      (done) => {
        ui.stressProgress = done;
        if (ui.tab === 'stress') renderRight();
      },
      (report) => {
        ui.report = report;
        ui.stressProgress = null;
        ui.stressHandle = null;
        app.earn(evaluateStress(report));
        renderTimeline();
        renderRight();
        if (report.successRate > 0.8) app.audio.success();
      },
    );
  }

  function cancelStress() {
    ui.stressHandle?.cancel();
    ui.stressHandle = null;
    ui.stressProgress = null;
    renderRight();
  }

  function branchPanel() {
    const l = lane();
    if (!l) return h('div.dim', 'Pick a crew member.');
    const names = Object.keys(l.branches);
    const input = h('input', { type: 'text', placeholder: 'Branch name', id: 'branch-name', maxLength: 30 });
    return h(
      'div.col',
      h(
        'div.dim',
        `Contingencies for ${member()?.name}. A contingency jumps to a branch: a separate list of steps. Pick the branch in the timeline bar to edit it.`,
      ),
      h('h3', 'Branches'),
      names.map((n) =>
        h(
          'div.row',
          h('strong', n),
          h('span.dim', `${l.branches[n].length} steps`),
          h('button.small', { onclick: () => ((ui.list = n), (ui.step = null), renderAll()) }, 'Edit'),
          h('button.small.danger', { onclick: () => edit(() => removeBranch(l, n)) }, 'Delete'),
        ),
      ),
      h(
        'div.row',
        input,
        h(
          'button.small',
          {
            id: 'btn-add-branch',
            onclick: () => {
              const name = input.value.trim().slice(0, 30) || `branch${names.length + 1}`;
              if (l.branches[name]) return app.toast('That name is taken.', 'bad');
              edit(() => {
                l.branches[name] = [];
                ui.list = name;
                ui.step = null;
              });
            },
          },
          'Add',
        ),
      ),
      h('h3', 'When'),
      CONTINGENCY_EVENTS.map((ev) => {
        const cur = l.contingencies.find((c) => c.on === ev);
        return h(
          'label',
          { style: { justifyContent: 'space-between' } },
          EVENT_LABELS[ev],
          selectEl(
            [['', 'Carry on'], ...names.map((n) => [n, n])],
            cur?.branch ?? '',
            (v) => edit(() => setContingency(l, ev, v)),
            { id: `con-${ev}` },
          ),
        );
      }),
    );
  }

  function removeBranch(l, name) {
    delete l.branches[name];
    l.contingencies = l.contingencies.filter((c) => c.branch !== name);
    if (ui.list === name) ui.list = 'main';
  }

  function setContingency(l, ev, branch) {
    l.contingencies = l.contingencies.filter((c) => c.on !== ev);
    if (branch) l.contingencies.push({ on: ev, branch });
  }

  function renderAll() {
    renderLeft();
    renderTimeline();
    renderRight();
    lesson?.update();
  }

  function go() {
    const p = ui.preview;
    const launch = () => {
      clearTimeout(previewTimer);
      ui.stressHandle?.cancel();
      app.go('execution', { op });
    };
    if (p && !p.outcome.escaped.length) {
      app.confirm(
        'This plan does not get anyone out',
        'In the preview nobody makes it back to the van. Run it anyway?',
        launch,
        'Run it',
      );
    } else launch();
  }

  // Ghost routes, known patrols and warning markers.
  function overlays(ctx, f) {
    const pal = map.renderer.palette;
    for (const g of op.B.guards) {
      if ((op.intel.guards[g.id] ?? 0) < 2 || g.post) continue;
      ctx.strokeStyle = withAlpha(pal.ghost, 0.28);
      ctx.lineWidth = 0.06;
      ctx.setLineDash([0.3, 0.25]);
      ctx.beginPath();
      let on = false;
      for (const w of [...g.route, g.route[0]]) {
        if (w.f !== f) {
          on = false;
          continue;
        }
        if (on) ctx.lineTo(w.x + 0.5, w.y + 0.5);
        else ctx.moveTo(w.x + 0.5, w.y + 0.5);
        on = true;
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const p = ui.preview;
    if (p) {
      for (const m of op.members) {
        // The crew can change a moment before the next preview finishes.
        const tr = p.traces[m.id];
        if (!tr) continue;
        ctx.strokeStyle = withAlpha(pal.path, m.id === ui.selected ? 0.95 : 0.4);
        ctx.lineWidth = m.id === ui.selected ? 0.12 : 0.07;
        ctx.beginPath();
        let on = false;
        for (let i = 0; i < tr.length; i += 3) {
          if (tr[i] !== f) {
            on = false;
            continue;
          }
          if (on) ctx.lineTo(tr[i + 1], tr[i + 2]);
          else ctx.moveTo(tr[i + 1], tr[i + 2]);
          on = true;
        }
        ctx.stroke();
      }
      for (const l of p.story.lines) {
        if (l.severity < 2 || l.f !== f || l.x === undefined) continue;
        ctx.strokeStyle = pal.bad;
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        ctx.moveTo(l.x - 0.3, l.y - 0.3);
        ctx.lineTo(l.x + 0.3, l.y + 0.3);
        ctx.moveTo(l.x + 0.3, l.y - 0.3);
        ctx.lineTo(l.x - 0.3, l.y + 0.3);
        ctx.stroke();
      }
    }
    // Numbered markers on the selected lane's destinations.
    const list = stepList();
    list.forEach((s, i) => {
      const t = s.target;
      if (!t || t.ref || t.f !== f) return;
      ctx.fillStyle = s.id === ui.step ? '#fff' : pal.path;
      ctx.beginPath();
      ctx.arc(t.x + 0.5, t.y + 0.5, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#04101c';
      ctx.font = '600 0.36px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), t.x + 0.5, t.y + 0.52);
    });
  }

  const el = h('div.screen', left, center, right);
  renderAll();
  computePreview();

  return {
    el,
    ui,
    op,
    map,
    onEnter: () => map.fit(),
    onResize: () => map.fit(),
    onExit() {
      clearTimeout(previewTimer);
      ui.stressHandle?.cancel();
    },
    onFrame(dt, now) {
      if (ui.playing && ui.preview) {
        const next = ui.scrubT + dt * ui.playing;
        if (next >= ui.preview.duration) {
          ui.playing = 0;
          seek(ui.preview.duration);
          renderTimeline();
        } else seek(next);
      }
      map.draw(
        { world: scrubWorld, intel: op.intel, showEntries: true, selected: ui.selected, overlays, alpha: 1 },
        now,
      );
      lesson?.tick();
    },
    onKey(e) {
      const k = app.settings.keys;
      if (e.ctrlKey || e.metaKey) {
        if (e.key === k.undo) {
          e.preventDefault();
          restore(ui.undo, ui.redo);
        } else if (e.key === k.redo) {
          e.preventDefault();
          restore(ui.redo, ui.undo);
        }
        return;
      }
      if (e.key === k.floorUp) map.setFloor(map.floor + 1);
      else if (e.key === k.floorDown) map.setFloor(map.floor - 1);
      else if (e.key === k.pause) {
        e.preventDefault();
        cyclePlay();
      } else if (e.key === 'Delete' && ui.step) deleteStep();
    },
  };
}

function defaultCrew(op) {
  return op.roster.slice(0, Math.min(2, op.roster.length)).map((m) => m.id);
}
