// Tools and consumables. uses is the default count per purchase, price is per loadout.
export const TOOLS = {
  lockpicks: {
    label: 'Lockpicks',
    uses: Infinity,
    price: 200,
    desc: 'Open pin locks and locked drawers quietly. Slow on hard locks.',
  },
  drill: {
    label: 'Drill',
    uses: 3,
    price: 900,
    desc: 'Opens safes and pin locks with no skill needed. Heard across the floor.',
  },
  thermite: {
    label: 'Thermite',
    uses: 2,
    price: 1500,
    desc: 'Burns through any door or safe in seconds. Loud, and leaves a scorch that guards notice.',
  },
  emp: {
    label: 'EMP',
    uses: 1,
    price: 2200,
    desc: 'Kills cameras, sensors and readers nearby for a short time.',
  },
  smoke: { label: 'Smoke bomb', uses: 2, price: 400, desc: 'Blocks sight in a small area, including yours.' },
  jammer: {
    label: 'Radio jammer',
    uses: 1,
    price: 1800,
    desc: 'Blocks guard radios nearby. Missed check-ins get noticed.',
  },
  loopbox: {
    label: 'Camera loop box',
    uses: 3,
    price: 1200,
    desc: 'Loops one camera feed for a few minutes. The picture eventually jumps.',
  },
  disguise: {
    label: 'Disguise',
    uses: 1,
    price: 800,
    desc: 'Staff uniform. Guards in low security areas read you as staff, unless you act oddly.',
  },
  badge: {
    label: 'Forged badge',
    uses: 2,
    price: 1000,
    desc: 'Opens keycard doors up to level 2 without hacking. Consumed on use.',
  },
  tranq: {
    label: 'Tranquilliser',
    uses: 2,
    price: 700,
    desc: 'Silently drops one guard at range for several minutes.',
  },
  noisemaker: {
    label: 'Noise-maker',
    uses: 3,
    price: 150,
    desc: 'Throw it to draw a guard to a spot. Keep doing it and they stop believing it.',
  },
  rope: { label: 'Rope and harness', uses: Infinity, price: 300, desc: 'Reach upper windows and the roof.' },
  glasscutter: {
    label: 'Glass cutter',
    uses: Infinity,
    price: 250,
    desc: 'Cut a window or display case quietly.',
  },
  blueprints: {
    label: 'Blueprints',
    uses: 1,
    price: 600,
    desc: 'Reveals the layout during casing. Might be out of date.',
  },
  comms: {
    label: 'Comms set',
    uses: Infinity,
    price: 400,
    desc: "Keeps the crew talking. Spreads the planner's calm and lets you see police timers.",
  },
};

export const TOOL_IDS = Object.keys(TOOLS);
