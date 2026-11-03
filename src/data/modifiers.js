// Modifiers change the shape of the problem, not only its numbers. Each one is applied in
// src/buildings/modifiers.js; these fields describe and scale it.
export const MODIFIERS = {
  nightShift: {
    label: 'Night shift',
    desc: 'Lights are dimmed and fewer guards are on, but every guard carries a torch.',
    lightScale: 0.6,
    guardScale: 0.85,
  },
  holiday: {
    label: 'Holiday staffing',
    desc: 'A skeleton crew of guards, but everything is locked tighter and nobody else is around.',
    guardScale: 0.6,
    lockBonus: 1,
    noCivilians: true,
  },
  renovation: {
    label: 'Renovations',
    desc: 'Scaffolding leaves an upper window open, some doors are unlocked, and the blueprints are out of date.',
    openWindow: true,
    unlockDoors: 2,
    staleBlueprints: true,
  },
  vipVisit: {
    label: 'VIP visit',
    desc: 'A VIP tours the target floor with a specialist escort. Extra eyes, but the escort follows a fixed tour.',
    escorts: 2,
    extraCameras: 1,
  },
  powerOutage: {
    label: 'Scheduled power outage',
    desc: 'At a known time the power drops: lights and cameras die and keycard doors fail open until the generator kicks in.',
    outageAt: [240, 480],
    outageLength: 90,
  },
};

export const MODIFIER_IDS = Object.keys(MODIFIERS);
