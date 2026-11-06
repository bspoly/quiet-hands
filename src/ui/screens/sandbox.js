// Sandbox setup and the level editor. Editor levels must beat the solver before publishing.
import { put, h, clear, selectEl } from '../dom.js';
import { buildMission, rosterOfRoles } from '../mission.js';
import { BUILDING_TYPE_IDS, BUILDING_TYPES, DIFFICULTIES } from '../../data/buildingTypes.js';
import { MODIFIER_IDS, MODIFIERS } from '../../data/modifiers.js';
import { MapView } from '../mapView.js';
import { generateBuilding } from '../../buildings/generator.js';
import { validateBuilding } from '../../buildings/validate.js';
import { solveLevel } from '../../solver/solver.js';
import { encodeLevel, decodeLevel } from '../../save/levelCodec.js';
import { TILE, idx } from '../../buildings/tiles.js';
import { fullIntel } from '../../campaign/casing.js';
import { GUARD_TYPES } from '../../data/guardTypes.js';

function setupForm(state) {
  return h(
    'div.col',
    h(
      'label',
      'Target ',
      selectEl(
        BUILDING_TYPE_IDS.map((t) => [t, BUILDING_TYPES[t].label]),
        state.type,
        (v) => (state.type = v),
        { id: 'sb-type' },
      ),
    ),
    h(
      'label',
      'Difficulty ',
      selectEl(
        DIFFICULTIES.map((d) => [d.id, d.label]),
        state.difficulty,
        (v) => (state.difficulty = +v),
        { id: 'sb-diff' },
      ),
    ),
    h(
      'label',
      'Seed ',
      h('input', {
        type: 'text',
        id: 'sb-seed',
        value: state.seed,
        oninput: (e) => (state.seed = e.target.value.slice(0, 60) || 'seed'),
      }),
    ),
    h('h3', 'Modifiers'),
    MODIFIER_IDS.map((id) =>
      h(
        'label',
        { tip: MODIFIERS[id].desc },
        h('input', {
          type: 'checkbox',
          checked: state.modifiers.includes(id),
          onchange: (e) =>
            (state.modifiers = e.target.checked
              ? [...state.modifiers, id]
              : state.modifiers.filter((m) => m !== id)),
        }),
        MODIFIERS[id].label,
      ),
    ),
  );
}

export function sandboxScreen(app) {
  const state = { type: 'bank', difficulty: 1, seed: 'sandbox', modifiers: [] };
  const launch = async () => {
    try {
      const op = await buildMission(app, {
        kind: 'sandbox',
        title: `Sandbox: ${BUILDING_TYPES[state.type].label}`,
        params: {
          seed: state.seed,
          type: state.type,
          difficulty: state.difficulty,
          modifiers: state.modifiers,
        },
        roster: rosterOfRoles(),
        freePlacement: true,
      });
      app.go('planning', { op });
    } catch (e) {
      app.toast(e.message, 'bad');
    }
  };
  const playCode = async (code, name) => {
    const r = decodeLevel(code);
    if (!r.ok) return app.toast(r.reason, 'bad');
    const res = solveLevel(r.B, { stopWhenSolved: true });
    const op = await buildMission(app, {
      kind: 'custom',
      title: name ?? r.meta.name ?? 'Custom level',
      level: { B: r.B, par: res.par },
      roster: rosterOfRoles(),
      intel: fullIntel(r.B),
      freePlacement: true,
    });
    app.go('planning', { op });
  };
  const box = h('textarea', { rows: 4, id: 'code-box', placeholder: 'Paste a shared level code here.' });
  return {
    el: h(
      'div.page',
      h('div.row', h('button', { onclick: () => app.go('menu') }, 'Back'), h('h2', 'Sandbox')),
      h(
        'div.cards',
        h('div.card', setupForm(state), h('button.primary', { id: 'sb-go', onclick: launch }, 'Plan it')),
        h(
          'div.card',
          h('h3', 'Custom levels'),
          app.save.levels.length
            ? app.save.levels.map((l) =>
                h(
                  'div.row',
                  h('strong', l.name),
                  h('button.small', { onclick: () => playCode(l.code, l.name) }, 'Play'),
                  h(
                    'button.small',
                    { onclick: () => ((box.value = l.code), app.toast('Code is in the box below.')) },
                    'Share',
                  ),
                ),
              )
            : h('div.dim', 'Nothing published yet.'),
          box,
          h('button', { id: 'btn-play-code', onclick: () => playCode(box.value.trim()) }, 'Play this code'),
        ),
      ),
    ),
  };
}

const PAINT = {
  floor: { label: 'Floor', tip: 'Clear a tile.' },
  wall: { label: 'Wall', tip: 'Block movement, sight and most sound.' },
  cover: { label: 'Cover', tip: 'Low furniture to hide behind.' },
  camera: { label: 'Camera', tip: 'Click to add a camera, or click one to remove it.' },
  guard: { label: 'Guard', tip: 'Click to add a guard with a short beat, or click one to remove it.' },
  plate: {
    label: 'Pressure plate',
    tip: 'Click to add a plate in the target room, or click one to remove it.',
  },
};

// Paint tiles and place security, then have the solver prove it can be beaten.
export function editorScreen(app) {
  const setup = { type: 'warehouse', difficulty: 1, seed: 'custom', modifiers: [] };
  const page = h('div.page');
  const start = () => {
    const B = generateBuilding(setup);
    app.go('editorMap', { B });
  };
  put(
    page,
    h('div.row', h('button', { onclick: () => app.go('menu') }, 'Back'), h('h2', 'Level editor')),
    h(
      'div.cards',
      h(
        'div.card',
        h('div.dim', 'Start from a generated target, then change it.'),
        setupForm(setup),
        h('button.primary', { id: 'ed-start', onclick: start }, 'Edit this target'),
      ),
    ),
  );
  return { el: page };
}

export function editorMapScreen(app, { B }) {
  const ui = { tool: 'cover', name: 'My target', verdict: null };
  const map = new MapView(app, B, { onTile: paint });
  const side = h('div.sidebar.scroll');

  function touched() {
    ui.verdict = null;
    map.renderer.invalidate();
    renderSide();
  }

  function paint(f, x, y) {
    const fl = B.floors[f];
    const i = idx(B.W, x, y);
    const t = fl.tiles[i];
    const editable = t === TILE.FLOOR || t === TILE.WALL || t === TILE.COVER || t === TILE.FURNITURE;
    switch (ui.tool) {
      case 'floor':
        if (editable) fl.tiles[i] = TILE.FLOOR;
        break;
      case 'wall':
        if (editable) fl.tiles[i] = TILE.WALL;
        break;
      case 'cover':
        if (t === TILE.FLOOR) fl.tiles[i] = TILE.COVER;
        break;
      case 'camera': {
        const at = B.cameras.findIndex((c) => c.f === f && c.x === x && c.y === y);
        if (at >= 0) removeIndexed(B.cameras, at);
        else if (t === TILE.FLOOR)
          B.cameras.push({
            id: B.cameras.length,
            f,
            x,
            y,
            dir: 0,
            sweep: 1,
            period: 10,
            phase: 0,
            state: 'on',
            room: fl.room[i],
          });
        break;
      }
      case 'guard': {
        const at = B.guards.findIndex((g) => g.f === f && g.x === x && g.y === y && !g.monitor);
        if (at >= 0) removeIndexed(B.guards, at);
        else if (t === TILE.FLOOR) addGuard(f, x, y, fl.room[i]);
        break;
      }
      case 'plate': {
        const target = B.rooms.find((r) => r.target);
        if (!target || target.f !== f || fl.room[i] !== target.id || t !== TILE.FLOOR)
          return app.toast('Plates go on the floor of the target room.', 'bad');
        const s = B.sensors.find((o) => o.kind === 'plate');
        if (!s)
          B.sensors.push({
            id: B.sensors.length,
            kind: 'plate',
            f,
            room: target.id,
            armed: true,
            silent: false,
            cells: [[x, y]],
          });
        else {
          const at = s.cells.findIndex(([cx, cy]) => cx === x && cy === y);
          if (at >= 0) s.cells.splice(at, 1);
          else s.cells.push([x, y]);
        }
        break;
      }
      default:
        break;
    }
    touched();
  }

  function addGuard(f, x, y, room) {
    const rx = Math.max(1, Math.min(B.W - 2, x + 3));
    const tile = B.floors[f].tiles[idx(B.W, rx, y)];
    const second = tile === TILE.FLOOR ? { f, x: rx, y, pause: 4, room } : { f, x, y, pause: 4, room };
    B.guards.push({
      id: B.guards.length,
      type: 'private',
      post: false,
      route: [{ f, x, y, pause: 4, room }, second],
      f,
      x,
      y,
      breakAt: null,
    });
  }

  function validate() {
    const errors = validateBuilding(B);
    if (errors.length) {
      ui.verdict = { ok: false, text: `Structure problem: ${errors[0]}` };
      return renderSide();
    }
    const done = app.busy('The solver is trying to beat your level...');
    setTimeout(() => {
      const res = solveLevel(B);
      done();
      const ok = res.clean.length >= 1 && res.approaches >= 2;
      ui.verdict = {
        ok,
        text: ok
          ? `Beaten: ${res.clean.length} clean runs, by ${res.approaches} different ways in.`
          : `Not publishable: the solver found ${res.clean.length} clean runs and ${res.approaches} ways in. It needs at least 1 and 2.`,
      };
      renderSide();
    }, 30);
  }

  function publish() {
    const code = encodeLevel(B, { name: ui.name });
    app.save.levels.push({ name: ui.name, code });
    app.persist();
    app.toast('Published. Find it in Sandbox.');
    app.modal(
      h('h2', 'Share this code'),
      h('textarea', { rows: 8, readOnly: true, value: code, id: 'publish-code' }),
      h('div.row', h('button', { onclick: () => app.closeModal() }, 'Close')),
    );
  }

  function renderSide() {
    clear(side);
    put(
      side,
      h(
        'div.sec',
        h('h3', 'Paint'),
        h(
          'div.row',
          Object.entries(PAINT).map(([id, p]) =>
            h(
              'button.small',
              {
                id: `paint-${id}`,
                tip: p.tip,
                class: ui.tool === id ? 'active' : '',
                onclick: () => ((ui.tool = id), renderSide()),
              },
              p.label,
            ),
          ),
        ),
      ),
      h(
        'div.sec',
        h('h3', 'Security'),
        h('div', `${B.guards.length} guards, ${B.cameras.length} cameras, ${B.sensors.length} sensors`),
        h(
          'div.dim',
          B.guards
            .map((g) => GUARD_TYPES[g.type].label)
            .slice(0, 6)
            .join(', '),
        ),
      ),
      h(
        'div.sec',
        h('h3', 'Publish'),
        h(
          'label',
          'Name ',
          h('input', {
            type: 'text',
            value: ui.name,
            oninput: (e) => (ui.name = e.target.value.slice(0, 40) || 'My target'),
          }),
        ),
        h(
          'div.dim',
          { style: { margin: '6px 0' } },
          'A level must have one clean solution and two different ways in before it can be shared.',
        ),
        h(
          'div.row',
          h('button', { id: 'ed-validate', onclick: validate }, 'Run the solver'),
          h('button.primary', { id: 'ed-publish', disabled: !ui.verdict?.ok, onclick: publish }, 'Publish'),
        ),
        ui.verdict &&
          h(
            'div',
            { id: 'ed-verdict', class: ui.verdict.ok ? 'good' : 'bad', style: { marginTop: '6px' } },
            ui.verdict.text,
          ),
      ),
      h('div.sec', h('button', { onclick: () => app.go('editor') }, 'Leave the editor')),
    );
  }
  renderSide();
  return {
    el: h('div.screen', map.el, side),
    onEnter: () => map.fit(),
    onResize: () => map.fit(),
    onFrame: (dt, now) => map.draw({ showEntries: true }, now),
    onKey(e) {
      if (e.key === app.settings.keys.floorUp) map.setFloor(map.floor + 1);
      if (e.key === app.settings.keys.floorDown) map.setFloor(map.floor - 1);
    },
  };
}

// Ids double as array indices in the sim, so removal keeps them contiguous.
function removeIndexed(list, at) {
  list.splice(at, 1);
  list.forEach((o, i) => (o.id = i));
}
