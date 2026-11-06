// Casing: spend days, money and heat to learn what you are walking into.
import { put, h, money, pct, clear, selectEl } from '../dom.js';
import { MapView } from '../mapView.js';
import { INTEL_SOURCES, INTEL_IDS, gatherIntel, intelCoverage } from '../../campaign/casing.js';
import { advanceDays } from '../../campaign/campaign.js';
import { MODIFIERS } from '../../data/modifiers.js';
import { BUILDING_TYPES, DIFFICULTIES } from '../../data/buildingTypes.js';

export function casingScreen(app, { op }) {
  const c = app.save.campaign;
  const job = op.job;
  const map = new MapView(app, op.B, { intel: op.intel });
  const side = h('div.sidebar.scroll');
  const floorChoice = { f: op.B.ground };
  const roles = c.crew.map((m) => m.role);

  const leave = () => {
    app.persist();
    app.go('safehouse');
  };

  const useSource = (id) => {
    const src = INTEL_SOURCES[id];
    if (c.funds < src.money) return app.toast('Not enough money.', 'bad');
    if (c.day + src.days >= job.deadline) return app.toast('That would take you past the deadline.', 'bad');
    const r = gatherIntel(op.B, op.intel, id, { seed: job.seed, crewRoles: roles, floor: floorChoice.f });
    if (!r.ok) return app.toast(r.reason, 'bad');
    c.funds -= src.money;
    c.heat = Math.min(100, c.heat + src.heat);
    if (src.days) advanceDays(c, src.days);
    // A rival can get there first while you are still watching the place.
    if (!c.jobs.includes(job)) {
      app.toast(`${job.name} is gone: someone else got there first.`, 'bad');
      app.persist();
      return app.go('safehouse');
    }
    for (const n of r.notes) app.toast(n);
    map.renderer.invalidate();
    app.persist();
    render();
  };

  const render = () => {
    clear(side);
    const cov = intelCoverage(op.B, op.intel);
    put(
      side,
      h(
        'div.sec',
        h('h2', job.name),
        h('div.dim', `${BUILDING_TYPES[job.type].label}, ${DIFFICULTIES[job.difficulty].label}`),
        job.modifiers.map((m) => h('div.warn', { tip: MODIFIERS[m].desc }, MODIFIERS[m].label)),
        h(
          'div.row',
          h('span.chip', `Day ${c.day}`),
          h(
            'span.chip',
            { class: job.deadline - c.day <= 2 ? 'warn' : '' },
            `${job.deadline - c.day} days left`,
          ),
          h('span.gold', money(c.funds)),
          h('span.chip', `Heat ${Math.round(c.heat)}`),
        ),
        h('div', 'Intel: ', h('strong', { id: 'coverage' }, pct(cov))),
        h('div.bar', h('div', { style: { width: `${cov * 100}%` } })),
      ),
      h(
        'div.sec',
        h('h3', 'Gather intel'),
        h(
          'label',
          'Floor for floor-based sources ',
          selectEl(
            op.B.floors.map((fl, i) => [
              i,
              fl.z === 0 ? 'Ground' : fl.z < 0 ? `Basement ${-fl.z}` : `Floor ${fl.z}`,
            ]),
            floorChoice.f,
            (v) => (floorChoice.f = +v),
          ),
        ),
        h(
          'div.col',
          { style: { marginTop: '8px' } },
          INTEL_IDS.map((id) => {
            const s = INTEL_SOURCES[id];
            const cost = [
              s.days && `${s.days} day${s.days > 1 ? 's' : ''}`,
              s.money && money(s.money),
              s.heat && `heat +${s.heat}`,
            ]
              .filter(Boolean)
              .join(', ');
            const missing = s.needsRole && !roles.includes(s.needsRole);
            return h(
              'button',
              {
                id: `intel-${id}`,
                tip: s.desc + (missing ? ` You have no ${s.needsRole}.` : ''),
                disabled: missing,
                style: { textAlign: 'left' },
                onclick: () => useSource(id),
              },
              h('div', s.label),
              h('div.dim', cost || 'free'),
              op.intel.used[id] ? h('span.chip.good', `done ${op.intel.used[id]}x`) : null,
            );
          }),
        ),
      ),
      h(
        'div.sec',
        h('h3', 'What you have learned'),
        op.intel.notes.slice(-8).map((n) => h('div.dim', n)),
        op.intel.notes.length === 0 && h('div.dim', 'Nothing yet. Everything dark on the map is unknown.'),
      ),
      h(
        'div.sec',
        h(
          'div.row',
          h(
            'button.primary',
            { id: 'btn-to-plan', onclick: () => app.go('planning', { op }) },
            'Start planning',
          ),
          h('button', { onclick: leave }, 'Back to safehouse'),
        ),
      ),
    );
  };
  render();
  const el = h('div.screen', map.el, side);
  return {
    el,
    onEnter: () => map.fit(),
    onResize: () => map.fit(),
    onFrame: (dt, now) => map.draw({ intel: op.intel, showEntries: op.intel.exterior }, now),
    onKey(e) {
      if (e.key === app.settings.keys.floorUp) map.setFloor(map.floor + 1);
      if (e.key === app.settings.keys.floorDown) map.setFloor(map.floor - 1);
    },
  };
}
