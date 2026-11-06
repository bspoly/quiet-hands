// The tutorial teaches through three small heists. Each lesson is a target and a list of
// goals checked against the live plan, so a player can do things in their own way.
import { put, h, clear } from './dom.js';
import { buildMission } from './mission.js';
import { standardMember } from '../crew/members.js';

const anyLane = (op, test) => op.plan.crew.some((id) => op.plan.lanes[id].steps.some(test));

const LESSONS = [
  {
    title: 'Lesson 1: In and out',
    intro: 'A quiet warehouse, one crew member. Learn to give orders and read the preview.',
    params: { seed: 'lesson-one', type: 'warehouse', difficulty: 0, maxDensity: 0.35 },
    roles: ['safecracker'],
    goals: [
      {
        text: 'Your safecracker is selected in the left panel. Click near a door on the street, then choose "Go in by..." from the menu. Blue dots mark ways in.',
        done: ({ op }) => anyLane(op, (s) => s.kind === 'enter' || s.kind === 'move'),
      },
      {
        text: 'Gold diamonds are loot; the big ones are the score. Find one (try the floor buttons at the top left), click it and choose "Take". Your preview line in the timeline shows how the plan goes.',
        done: ({ op }) => anyLane(op, (s) => s.action === 'grab'),
      },
      {
        text: 'Add the way out: press "Leave" in the left panel. Without it the crew stays inside.',
        done: ({ op }) => anyLane(op, (s) => s.kind === 'exit'),
      },
      {
        text: 'Check the timeline bar: "Preview" should say clean or success. Drag the scrubber to watch the ghost run, then press "Run the job".',
        done: ({ world }) => !!world,
      },
      {
        text: 'Space pauses. The number keys are not needed: use the speed buttons at the top. Click any crew card to give live orders.',
        done: ({ world }) => !!world?.outcome,
      },
    ],
  },
  {
    title: 'Lesson 2: Watching the guards',
    intro: 'A mansion with patrols. Learn how caution, cones and triggers keep you unseen.',
    params: { seed: 'lesson-two', type: 'mansion', difficulty: 0, maxDensity: 0.6 },
    roles: ['safecracker', 'climber'],
    goals: [
      {
        text: 'Cones show where guards look. Press "Play preview" or drag the scrubber: the ghost guards walk their routes. Dashed red lines are patrols you know about.',
        done: ({ ui }) => ui?.scrubT > 5 || ui?.playing > 0,
      },
      {
        text: 'Give the climber a route in: a rope gets them to upper windows and the roof. Select them in the left panel and click a blue dot.',
        done: ({ op }) => (op.plan.lanes.climber?.steps.length ?? 0) > 0,
      },
      {
        text: 'Click a timeline block. The Step tab shows its pace and "Cautious": cautious crew wait or back off rather than walk into sight. Try changing the "Start" of a step to "When nobody is looking".',
        done: ({ op }) => anyLane(op, (s) => s.trigger.kind !== 'now'),
      },
      {
        text: 'Have someone take the score and leave. The Warnings tab lists everything that goes wrong in the preview, with red crosses on the map.',
        done: ({ op }) => anyLane(op, (s) => s.action === 'grab') && anyLane(op, (s) => s.kind === 'exit'),
      },
      { text: 'Run the job when the preview is clean.', done: ({ world }) => !!world?.outcome },
    ],
  },
  {
    title: 'Lesson 3: When it goes wrong',
    intro: 'A bank vault. Learn to use the stress test and contingencies.',
    params: { seed: 'lesson-three', type: 'bank', difficulty: 0 },
    roles: ['safecracker', 'hacker', 'climber'],
    goals: [
      {
        text: 'Press "Show me a working plan" in the left panel. Doors with a keycard need the hacker, so the crew moves together: a Follow step lets one help another.',
        done: ({ op }) => anyLane(op, (s) => s.kind === 'follow'),
      },
      {
        text: 'Open the Stress test tab and run it. It replays the plan with shifted guards, unlucky locks and stale intel. Fragile steps get an underline on the timeline.',
        done: ({ ui }) => !!ui?.report,
      },
      {
        text: 'Open "If it goes wrong". A contingency jumps to a branch when something happens. The template "run on alarm" gives everyone a way out.',
        done: ({ op }) => op.plan.crew.some((id) => op.plan.lanes[id].contingencies.length > 0),
      },
      {
        text: 'Run it. Afterwards, the review shows the whole thing as a replay and says exactly what gave you away.',
        done: ({ world }) => !!world?.outcome,
      },
    ],
  },
];

export class TutorialPanel {
  constructor(lesson, ctx) {
    this.lesson = lesson;
    this.ctx = ctx;
    this.el = h('div.lesson', { id: 'lesson' });
    this.shown = -1;
    this.update();
  }

  current() {
    const c = this.ctx();
    return this.lesson.goals.findIndex((g) => {
      try {
        return !g.done(c);
      } catch {
        return true;
      }
    });
  }

  update() {
    const i = this.current();
    if (i === this.shown) return;
    this.shown = i;
    clear(this.el);
    const total = this.lesson.goals.length;
    put(this.el, h('h3', this.lesson.title));
    if (i < 0) this.el.append(h('div.good', 'Done. Finish the run to complete the lesson.'));
    else
      this.el.append(
        h('div.dim', `Goal ${i + 1} of ${total}`),
        h('div', { id: 'lesson-text' }, this.lesson.goals[i].text),
      );
  }

  tick() {
    this.update();
  }
}

export function tutorialScreen(app) {
  const start = async (lesson, index) => {
    const roster = lesson.roles.map((r) => standardMember(r));
    try {
      const op = await buildMission(app, {
        kind: 'tutorial',
        title: lesson.title,
        params: lesson.params,
        roster,
        lesson: { ...lesson, index },
      });
      op.members = [];
      app.go('planning', { op });
    } catch (e) {
      app.toast(e.message, 'bad');
    }
  };
  return {
    el: h(
      'div.page',
      h('div.row', h('button', { onclick: () => app.go('menu') }, 'Back'), h('h2', 'Tutorial')),
      h(
        'div.cards',
        LESSONS.map((l, i) =>
          h(
            'div.card',
            { 'data-lesson': i },
            h('strong', l.title),
            h('div.dim', l.intro),
            app.save.tutorialDone.includes(i) && h('span.chip.good', 'Completed'),
            h('button.primary', { id: `lesson-${i}`, onclick: () => start(l, i) }, 'Start'),
          ),
        ),
      ),
    ),
  };
}
