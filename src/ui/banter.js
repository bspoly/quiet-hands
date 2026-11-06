// Crew chatter driven by events. Picks from a line table using the event's own values, so it
// repeats exactly in a replay and needs no randomness of its own.
const LINES = {
  entryOpened: [
    'We are in. Keep your voices down.',
    'Inside. Nobody breathe.',
    'Through. That was the easy part.',
  ],
  lootTaken: [
    'Got it. Heavier than it looks.',
    'That is the bit we came for.',
    'Bagged. Now we leave, politely.',
  ],
  evade: ['Back, back. Someone is coming.', 'Hold on. Not this way.', 'Shadow. Get in the shadow.'],
  glimpse: ['I think that one looked over.', 'Do not move.', 'Was that at me?'],
  spotted: ['They have seen me!', 'Blown! I am blown!', 'So much for quiet.'],
  alarm: ['That is the alarm. Move!', 'Forget the plan, get out!', 'Here we go.'],
  guardDown: ['Sleep tight.', 'He will have a headache.', 'One less to worry about.'],
  workPaused: ['Hold the job, someone is close.', 'Tools down a minute.'],
  panic: ['I cannot do this.', 'My hands will not stop.', 'I am out, I am out.'],
  policeCalled: ['Somebody called it in.', 'Clock is running now.'],
  captured: ['They have got me!', 'I am done. Go without me.'],
  escaped: ['In the van.', 'Out. Start the engine.'],
};

function who(world, id) {
  return world.crew.find((c) => c.id === id);
}

export function banterFor(world, e) {
  const lines = LINES[e.type];
  if (!lines) return null;
  const c = who(world, e.crew ?? e.target) ?? who(world, e.actor);
  if (!c) return null;
  // Glimpses are frequent: only speak up for some of them.
  if (e.type === 'glimpse' && Math.floor(e.t) % 3) return null;
  const pick = lines[Math.floor(e.t * 10) % lines.length];
  return `${c.member.name.split(' ')[0]}: "${pick}"`;
}
