// The safehouse: crew, hiring, jobs, upgrades and the boss.
import { put, h, money, selectEl, clear } from '../dom.js';
import {
  hire,
  dismiss,
  buyTool,
  buyUpgrade,
  repayBoss,
  advanceDays,
  UPGRADES,
  toolPrice,
  maxDifficulty,
  isBroke,
  refreshPool,
} from '../../campaign/campaign.js';
import { ROLES, QUIRKS } from '../../data/roles.js';
import { TOOLS, TOOL_IDS } from '../../data/tools.js';
import { BUILDING_TYPES, DIFFICULTIES } from '../../data/buildingTypes.js';
import { MODIFIERS } from '../../data/modifiers.js';
import { buildMission, campaignTuning } from '../mission.js';

const STAT_SHORT = {
  stealth: 'Stealth',
  lockpick: 'Locks',
  hack: 'Hack',
  strength: 'Strength',
  speed: 'Speed',
  nerve: 'Nerve',
  disguise: 'Disguise',
  climb: 'Climb',
  drive: 'Drive',
};
const LOW_POOL_COST = 500;

function memberCard(m, actions = []) {
  return h(
    'div.card',
    { 'data-member': m.id },
    h(
      'div.row',
      h('strong', m.name),
      h('span.chip.right', { tip: ROLES[m.role]?.desc }, ROLES[m.role]?.label ?? m.role),
    ),
    h(
      'div.stats',
      Object.entries(m.stats).map(([k, v]) => h('div', h('span.dim', `${STAT_SHORT[k]} `), v)),
    ),
    m.history && h('div.dim', m.history),
    h(
      'div.row',
      (m.quirks ?? []).map((q) => h('span.chip', { tip: QUIRKS[q]?.desc }, QUIRKS[q]?.label ?? q)),
    ),
    h(
      'div.row',
      h('span.chip', { tip: 'Below 25 they will talk if arrested.' }, `Loyalty ${Math.round(m.loyalty)}`),
      h('span.chip', { tip: 'Share of the take.' }, `Cut ${Math.round(m.cut * 100)}%`),
      m.injury > 0 && h('span.chip.bad', { tip: 'Slower until healed.' }, `Injured ${m.injury}`),
      m.fatigue > 50 && h('span.chip.warn', 'Tired'),
    ),
    h(
      'div.dim',
      'Kit: ',
      Object.entries(m.loadout)
        .filter(([, n]) => n > 0)
        .map(([t, n]) => `${TOOLS[t]?.label ?? t}${n < 900 ? ` x${n}` : ''}`)
        .join(', ') || 'none',
    ),
    actions.length ? h('div.row', actions) : null,
  );
}

export function safehouseScreen(app) {
  const c = app.save.campaign;
  const body = h('div.page');
  const render = () => {
    clear(body);
    app.persist();
    const top = maxDifficulty(c);
    put(
      body,
      h(
        'div.row',
        h('button', { onclick: () => app.go('menu') }, 'Menu'),
        h('h2', 'The safehouse'),
        h('span.chip', { id: 'day' }, `Day ${c.day}`),
        h('span.big.gold', { id: 'funds' }, money(c.funds)),
        h(
          'span.chip',
          {
            tip: 'Police arrive sooner at high heat. Fades with time.',
            class: c.heat > 60 ? 'bad' : c.heat > 30 ? 'warn' : '',
          },
          `Heat ${Math.round(c.heat)}`,
        ),
        h('span.chip', { tip: 'Unlocks harder and richer targets.' }, `Reputation ${c.rep}`),
        h(
          'span.chip',
          { tip: 'The hardest tier your reputation opens.' },
          `Up to ${DIFFICULTIES[top].label}`,
        ),
        h(
          'button.right',
          {
            id: 'btn-wait',
            tip: 'Let a day pass. Heat fades, people heal, rivals move.',
            onclick: () => (advanceDays(c, 1), render()),
          },
          'Lie low a day',
        ),
      ),
      isBroke(c) &&
        h(
          'div.panel.bad',
          'You have no crew and no money to hire one. The boss is not returning calls. Start a new campaign from the menu.',
        ),
      h('h3', 'Jobs on offer'),
      h(
        'div.cards',
        c.jobs.map((j) =>
          h(
            'div.card',
            { 'data-job': j.id },
            h('div.row', h('strong', j.name), h('span.chip.right', BUILDING_TYPES[j.type].label)),
            h(
              'div.row',
              h('span.chip', DIFFICULTIES[j.difficulty].label),
              h(
                'span.chip',
                { class: j.deadline - c.day <= 2 ? 'warn' : '' },
                `${j.deadline - c.day} days left`,
              ),
              j.alerted &&
                h(
                  'span.chip.warn',
                  { tip: 'A loud job in this line of work has everyone on edge.' },
                  'Tightened up',
                ),
              j.rivalInterest &&
                h(
                  'span.chip.warn',
                  { tip: 'If a rival moves first, this job is gone.' },
                  'Rivals interested',
                ),
            ),
            j.modifiers.map((id) => h('div.dim', { tip: MODIFIERS[id].desc }, MODIFIERS[id].label)),
            h('button.primary', { onclick: () => openJob(app, j) }, 'Case it'),
          ),
        ),
      ),
      h('h3', 'Crew'),
      h(
        'div.cards',
        c.crew.map((m) =>
          memberCard(m, [
            selectEl(
              [
                ['', 'Buy kit...'],
                ...TOOL_IDS.filter((t) => t !== 'blueprints').map((t) => [
                  t,
                  `${TOOLS[t].label} ${money(toolPrice(c, t))}`,
                ]),
              ],
              '',
              (t) => {
                if (!t) return;
                const r = buyTool(c, m.id, t);
                if (!r.ok) app.toast(r.reason, 'bad');
                render();
              },
            ),
            h(
              'button.small',
              {
                onclick: () =>
                  app.confirm(
                    'Let them go?',
                    `${m.name} walks, and takes what they know with them.`,
                    () => (dismiss(c, m.id), render()),
                  ),
              },
              'Dismiss',
            ),
          ]),
        ),
      ),
      h(
        'div.row',
        h('h3', 'For hire'),
        h(
          'button.small',
          {
            tip: `Ask around for new names: ${money(LOW_POOL_COST)}.`,
            disabled: c.funds < LOW_POOL_COST,
            onclick: () => ((c.funds -= LOW_POOL_COST), refreshPool(c), render()),
          },
          'Ask around',
        ),
      ),
      h(
        'div.cards',
        c.pool.map((m) =>
          memberCard(m, [
            h(
              'button',
              {
                disabled: c.funds < m.cost,
                onclick: () => {
                  const r = hire(c, m.id);
                  if (!r.ok) app.toast(r.reason, 'bad');
                  render();
                },
              },
              `Hire ${money(m.cost)}`,
            ),
          ]),
        ),
      ),
      h('h3', 'Upgrades'),
      h(
        'div.cards',
        Object.entries(UPGRADES).map(([id, u]) => {
          const lvl = c.safehouse[id];
          const cost = u.cost[lvl];
          return h(
            'div.card',
            h('strong', `${u.label} (level ${lvl})`),
            h('div.dim', u.desc),
            cost
              ? h(
                  'button',
                  { disabled: c.funds < cost, onclick: () => (buyUpgrade(c, id), render()) },
                  `Upgrade ${money(cost)}`,
                )
              : h('span.chip.good', 'Fully upgraded'),
          );
        }),
      ),
      h(
        'div.cards',
        h(
          'div.card',
          h('h3', c.boss.name),
          h('div', 'Debt: ', h('strong', money(c.boss.debt))),
          h('div.dim', 'It grows a little every day. Favour keeps them friendly.'),
          h(
            'div.row',
            h('span.chip', `Favour ${c.boss.favour}`),
            h(
              'button.small',
              { disabled: c.funds <= 0 || c.boss.debt <= 0, onclick: () => (repayBoss(c, 5000), render()) },
              'Pay $5,000',
            ),
          ),
        ),
        h(
          'div.card',
          h('h3', 'Rivals'),
          c.rivals.map((r) =>
            h(
              'div',
              h('div.row', h('strong', r.name), h('span.chip.right', `Reputation ${r.rep}`)),
              h('div.bar', { tip: 'Their next score.' }, h('div', { style: { width: `${r.progress}%` } })),
            ),
          ),
        ),
        h(
          'div.card',
          h('h3', 'Word on the street'),
          c.log.slice(0, 7).map((l) => h('div.dim', `Day ${l.day}: ${l.text}`)),
        ),
      ),
    );
  };
  render();
  return { el: body };
}

async function openJob(app, job) {
  const c = app.save.campaign;
  try {
    const op = await buildMission(app, {
      kind: 'campaign',
      title: job.name,
      job,
      params: { seed: job.seed, type: job.type, difficulty: job.difficulty, modifiers: job.modifiers },
      intel: job.intel,
      roster: c.crew,
      tuning: campaignTuning(app),
      hardMode: c.hardMode,
      planKey: job.id,
    });
    app.go('casing', { op });
  } catch (e) {
    app.toast(`Could not scout this target: ${e.message}`, 'bad');
  }
}
