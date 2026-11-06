// Main menu and settings.
import { h, selectEl } from '../dom.js';
import { newCampaign } from '../../campaign/campaign.js';
import { serialize, deserialize } from '../../save/save.js';
import { ACHIEVEMENTS } from '../../campaign/achievements.js';
import { dailySeed, hashString } from '../../sim/rng.js';
import { BUILDING_TYPE_IDS, BUILDING_TYPES } from '../../data/buildingTypes.js';
import { buildMission, campaignTuning } from '../mission.js';
import { clock, money } from '../dom.js';

export function menuScreen(app) {
  const c = app.save.campaign;
  const start = () => {
    const begin = () => {
      const seed = `run-${Date.now().toString(36)}`;
      app.save.campaign = newCampaign(seed, { hardMode: app.settings.hardMode });
      app.persist();
      app.go('safehouse');
    };
    if (c)
      app.confirm(
        'Start a new campaign?',
        'This replaces your current campaign. Export a save first if you want to keep it.',
        begin,
        'Start over',
      );
    else begin();
  };
  const el = h(
    'div.menu',
    h(
      'div.menu-inner',
      h('h1', 'Quiet Hands'),
      h('p.dim', 'Case the place. Build the plan. Watch it work, or watch it fall apart.'),
      c &&
        h(
          'button.primary',
          { id: 'btn-continue', onclick: () => app.go('safehouse') },
          `Continue: day ${c.day}, ${money(c.funds)}`,
        ),
      h(`button${c ? '' : '.primary'}`, { id: 'btn-new', onclick: start }, 'New campaign'),
      h(
        'button',
        {
          id: 'btn-tutorial',
          tip: 'Three small heists that teach the planner.',
          onclick: () => app.go('tutorial'),
        },
        'Tutorial',
      ),
      h(
        'button',
        {
          id: 'btn-daily',
          tip: 'The same target for everyone today. Everything known, no campaign at stake.',
          onclick: () => startDaily(app),
        },
        'Daily challenge',
      ),
      h(
        'button',
        {
          id: 'btn-sandbox',
          tip: 'Any target, any crew, every tool, free placement.',
          onclick: () => app.go('sandbox'),
        },
        'Sandbox',
      ),
      h(
        'button',
        {
          id: 'btn-editor',
          tip: 'Build and share your own targets. The solver has to beat them before you can publish.',
          onclick: () => app.go('editor'),
        },
        'Level editor',
      ),
      h('button', { id: 'btn-achievements', onclick: () => showAchievements(app) }, 'Achievements'),
      h('button', { id: 'btn-settings', onclick: () => app.go('settings') }, 'Settings and saves'),
    ),
  );
  return {
    el,
    onEnter() {
      for (const w of app.saveWarnings) app.toast(w, 'bad');
      app.saveWarnings = [];
    },
  };
}

async function startDaily(app) {
  const seed = dailySeed(new Date());
  const type = BUILDING_TYPE_IDS[hashString(seed) % BUILDING_TYPE_IDS.length];
  try {
    const op = await buildMission(app, {
      kind: 'daily',
      title: `Daily: ${BUILDING_TYPES[type].label}`,
      params: { seed, type, difficulty: 2 },
      tuning: campaignTuning({ save: {} }),
    });
    app.go('planning', { op });
  } catch (e) {
    app.toast(`Could not build today's target: ${e.message}`, 'bad');
  }
}

function showAchievements(app) {
  const got = new Set(app.save.achievements);
  const daily = Object.entries(app.save.dailyBest)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 10);
  app.modal(
    h('h2', 'Achievements'),
    h(
      'table.data',
      Object.entries(ACHIEVEMENTS).map(([id, a]) =>
        h(
          'tr',
          h('td', got.has(id) ? h('span.good', 'Earned') : h('span.dim', 'Not yet')),
          h('td', a.label),
          h('td.dim', a.desc),
        ),
      ),
    ),
    h('h2', 'Daily board'),
    daily.length
      ? h(
          'table.data',
          daily.map(([d, r]) =>
            h(
              'tr',
              h('td.mono', d.replace('daily-', '')),
              h('td', clock(r.time)),
              h('td', money(r.value)),
              h('td', r.clean ? h('span.good', 'clean') : 'loud'),
            ),
          ),
        )
      : h('p.dim', 'No daily runs yet.'),
    h('div.row', h('button', { onclick: () => app.closeModal() }, 'Close')),
  );
}

const KEY_LABELS = {
  pause: 'Pause',
  speedUp: 'Faster',
  speedDown: 'Slower',
  floorUp: 'Floor up',
  floorDown: 'Floor down',
  undo: 'Undo (with Ctrl)',
  redo: 'Redo (with Ctrl)',
};

export function settingsScreen(app) {
  const s = app.settings;
  const changed = () => {
    app.applySettings();
    app.persist();
  };
  const toggle = (key, label, tip) =>
    h(
      'label',
      { tip },
      h('input', {
        type: 'checkbox',
        checked: s[key],
        onchange: (e) => ((s[key] = e.target.checked), changed()),
      }),
      label,
    );
  const box = h('textarea', {
    rows: 6,
    id: 'save-box',
    placeholder: 'Exported save text appears here. Paste a save here to import it.',
  });
  const fileInput = h('input', {
    type: 'file',
    accept: '.json,.txt',
    onchange: async (e) => {
      const f = e.target.files[0];
      if (f) box.value = await f.text();
    },
  });
  const keyRow = (k) => {
    const b = h('button.small', { id: `key-${k}` }, s.keys[k] === ' ' ? 'Space' : s.keys[k]);
    b.addEventListener('click', () => {
      b.textContent = 'Press a key';
      const on = (e) => {
        e.preventDefault();
        e.stopPropagation();
        document.removeEventListener('keydown', on, true);
        s.keys[k] = e.key;
        b.textContent = e.key === ' ' ? 'Space' : e.key;
        changed();
      };
      document.addEventListener('keydown', on, true);
    });
    return h('tr', h('td', KEY_LABELS[k]), h('td', b));
  };
  const el = h(
    'div.page',
    h('div.row', h('button', { onclick: () => app.go('menu') }, 'Back'), h('h2', 'Settings and saves')),
    h(
      'div.cards',
      h(
        'div.card',
        h('h3', 'Display'),
        h(
          'label',
          'Colours ',
          selectEl(
            [
              ['standard', 'Standard'],
              ['deuteranopia', 'Red-green safe'],
              ['tritanopia', 'Blue-yellow safe'],
              ['highContrast', 'High contrast'],
            ],
            s.palette,
            (v) => ((s.palette = v), changed()),
            { id: 'palette' },
          ),
        ),
        toggle('reducedMotion', 'Reduced motion', 'No camera moves in replays and no expanding rings.'),
        h('h3', 'Sound'),
        h(
          'label',
          'Volume ',
          h('input', {
            type: 'range',
            min: 0,
            max: 1,
            step: 0.05,
            value: s.volume,
            oninput: (e) => ((s.volume = +e.target.value), changed()),
          }),
        ),
      ),
      h(
        'div.card',
        h('h3', 'Assists'),
        toggle('showCones', 'Show vision cones', 'Draw guard and camera sight.'),
        toggle('showNoise', 'Show noise radius', 'Draw rings for footsteps and tools.'),
        toggle('showAllGuards', 'Show all guards in a run', 'Guards appear even out of your sight.'),
        h(
          'label',
          'Default speed ',
          selectEl(
            [
              [0.5, '0.5x'],
              [1, '1x'],
              [2, '2x'],
              [4, '4x'],
            ],
            s.speed,
            (v) => ((s.speed = +v), changed()),
          ),
        ),
        h('h3', 'Difficulty'),
        toggle(
          'hardMode',
          'Hard mode for new campaigns',
          'Takedowns can kill. Violence sends heat through the roof.',
        ),
      ),
      h('div.card', h('h3', 'Keys'), h('table.data', Object.keys(s.keys).map(keyRow))),
    ),
    h(
      'div.card',
      h('h3', 'Save, export and import'),
      h(
        'div.row',
        h(
          'button',
          {
            id: 'btn-export',
            onclick: () => ((box.value = serialize(app.save)), app.toast('Save exported to the box below.')),
          },
          'Export to text',
        ),
        h(
          'button',
          {
            onclick: () => {
              const url = URL.createObjectURL(new Blob([serialize(app.save)], { type: 'application/json' }));
              const a = h('a', { href: url, download: 'quiet-hands-save.json' });
              a.click();
              URL.revokeObjectURL(url);
            },
          },
          'Download file',
        ),
        fileInput,
        h(
          'button',
          {
            id: 'btn-import',
            onclick: () => {
              const r = deserialize(box.value.trim());
              if (!r.ok) return app.toast(r.reason, 'bad');
              app.confirm(
                'Import this save?',
                'It replaces everything currently saved.',
                () => {
                  app.save = r.save;
                  app.applySettings();
                  app.persist();
                  for (const w of r.warnings) app.toast(w, 'bad');
                  app.toast('Save imported.');
                  app.go('menu');
                },
                'Import',
              );
            },
          },
          'Import from text',
        ),
        app.corruptSave &&
          h(
            'button',
            {
              onclick: () => (box.value = app.corruptSave),
              tip: 'The save that could not be read is kept, in case you can repair it.',
            },
            'Show damaged save',
          ),
      ),
      box,
    ),
  );
  return { el };
}
