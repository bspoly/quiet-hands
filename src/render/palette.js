// Colour tokens for the canvas. Alternative palettes keep guard states readable for
// colour-blind players by moving the alarm colours along a safe axis.
const BASE = {
  bg: '#0a1626',
  grid: 'rgba(120,170,220,0.07)',
  floor: '#12263d',
  outside: '#0c1a2c',
  grass: '#0e2019',
  roof: '#1b2533',
  void: '#070e18',
  wall: '#cfe3f5',
  wallFill: '#21364f',
  cover: '#2c4a6b',
  furniture: '#3a5a7e',
  stairs: '#7f6bd0',
  lift: '#a56bc9',
  vent: '#4fb98a',
  window: '#7fdcf0',
  doorOpen: '#5fd38d',
  doorClosed: '#d9c78a',
  doorLocked: '#f0a23c',
  doorSecure: '#ef5c5c',
  label: 'rgba(190,220,245,0.55)',
  crew: '#5ff0d2',
  crewSel: '#ffffff',
  guardBody: '#ff7a6b',
  dog: '#ffb05f',
  civ: '#9fd46f',
  police: '#6aa8ff',
  coneCalm: '#7cc4ff',
  coneCurious: '#ffe066',
  coneSuspicious: '#ffb347',
  coneAlert: '#ff5c5c',
  camera: '#e8f2fb',
  loot: '#ffd34d',
  key: '#ffe9a8',
  panel: '#4ff0b0',
  sensor: '#ff6ad5',
  noise: '#b9e3ff',
  path: '#5ff0d2',
  ghost: '#ff9d8f',
  exit: '#3ff0ff',
  entry: '#5aa9ff',
  warn: '#ffb347',
  bad: '#ff5c5c',
  good: '#5fd38d',
};

export const PALETTES = {
  standard: BASE,
  deuteranopia: {
    ...BASE,
    doorOpen: '#56b4e9',
    doorLocked: '#e69f00',
    doorSecure: '#d55e00',
    coneAlert: '#d55e00',
    coneSuspicious: '#e69f00',
    coneCurious: '#f0e442',
    guardBody: '#e69f00',
    civ: '#56b4e9',
    good: '#56b4e9',
    bad: '#d55e00',
    crew: '#f0f0ff',
    path: '#f0f0ff',
  },
  tritanopia: {
    ...BASE,
    coneCalm: '#6fd0d0',
    coneCurious: '#f7a8b8',
    coneSuspicious: '#ee6677',
    coneAlert: '#cc0033',
    doorLocked: '#ee6677',
    doorSecure: '#cc0033',
    loot: '#f7a8b8',
    window: '#6fd0d0',
    stairs: '#aaaaaa',
    crew: '#6fffe0',
    panel: '#6fffe0',
  },
  highContrast: {
    ...BASE,
    bg: '#000000',
    floor: '#101010',
    outside: '#050505',
    wallFill: '#3a3a3a',
    wall: '#ffffff',
    cover: '#555555',
    furniture: '#777777',
    coneAlert: '#ff0000',
    coneCalm: '#00ccff',
    crew: '#00ff88',
    label: '#ffffff',
    grid: 'rgba(255,255,255,0.05)',
  },
};

export function coneColor(p, state) {
  switch (state) {
    case 'curious':
      return p.coneCurious;
    case 'suspicious':
    case 'searching':
      return p.coneSuspicious;
    case 'alert':
    case 'pursuing':
      return p.coneAlert;
    default:
      return p.coneCalm;
  }
}
