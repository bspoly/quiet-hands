// Building templates. Room programs list the kinds each storey must contain (required)
// and the kinds used to fill the remaining space (fill). The target names the room and
// container holding the main score.
export const BUILDING_TYPES = {
  bank: {
    label: 'Bank',
    width: [46, 56],
    height: [32, 38],
    upper: [1, 2],
    basement: true,
    lift: true,
    program: {
      ground: {
        required: ['lobby', 'teller', 'security', 'staff', 'utility'],
        fill: ['office', 'storage', 'meeting'],
      },
      upper: { required: ['manager'], fill: ['office', 'office', 'meeting', 'archive', 'server'] },
      basement: { required: ['vault', 'deposit'], fill: ['storage', 'archive', 'utility'] },
    },
    target: { room: 'vault', loot: ['cash', 'gold'], container: 'vaultSafe', count: [3, 5] },
    secondary: [
      { room: 'deposit', loot: 'jewels', container: 'drawer', count: [2, 3] },
      { room: 'teller', loot: 'cash', container: 'drawer', count: [1, 2] },
      { room: 'manager', loot: 'documents', container: 'safe', count: [1, 1] },
    ],
    guards: { types: ['rentacop', 'private'], perArea: 1 },
    civilians: { kinds: ['janitor'], count: [0, 1] },
    dogs: false,
  },
  museum: {
    label: 'Museum',
    width: [48, 60],
    height: [32, 40],
    upper: [1, 2],
    basement: false,
    lift: true,
    program: {
      ground: {
        required: ['lobby', 'security', 'staff', 'gallery', 'dock'],
        fill: ['gallery', 'storage', 'utility'],
      },
      upper: { required: ['exhibit'], fill: ['gallery', 'gallery', 'restoration', 'archive'] },
      basement: { required: [], fill: ['storage'] },
    },
    target: { room: 'exhibit', loot: ['jewels'], container: 'case', count: [2, 3] },
    secondary: [
      { room: 'gallery', loot: 'art', container: 'wall', count: [1, 2] },
      { room: 'restoration', loot: 'art', container: 'wall', count: [1, 1] },
    ],
    guards: { types: ['rentacop', 'private'], perArea: 1 },
    civilians: { kinds: ['janitor', 'curator'], count: [1, 2] },
    dogs: false,
  },
  casino: {
    label: 'Casino',
    width: [50, 60],
    height: [34, 40],
    upper: [1, 1],
    basement: true,
    lift: true,
    program: {
      ground: {
        required: ['gaming', 'gaming', 'cage', 'security', 'lounge'],
        fill: ['office', 'staff', 'utility'],
      },
      upper: { required: ['count', 'office'], fill: ['office', 'staff', 'meeting', 'server'] },
      basement: { required: ['vault'], fill: ['storage', 'utility', 'archive'] },
    },
    target: { room: 'count', loot: ['cash'], container: 'crate', count: [4, 6] },
    secondary: [
      { room: 'cage', loot: 'cash', container: 'drawer', count: [2, 3] },
      { room: 'vault', loot: 'gold', container: 'vaultSafe', count: [1, 2] },
    ],
    guards: { types: ['private', 'private', 'specialist'], perArea: 1.2 },
    civilians: { kinds: ['gambler', 'gambler', 'dealer', 'gambler'], count: [4, 8] },
    dogs: false,
  },
  mansion: {
    label: 'Mansion',
    width: [44, 52],
    height: [32, 38],
    upper: [1, 1],
    basement: false,
    lift: false,
    program: {
      ground: { required: ['hall', 'kitchen', 'security', 'garage'], fill: ['living', 'library', 'living'] },
      upper: { required: ['study', 'bedroom'], fill: ['bedroom', 'bedroom', 'library', 'guest'] },
      basement: { required: [], fill: ['storage'] },
    },
    target: { room: 'study', loot: ['art', 'documents'], container: 'safe', count: [2, 3] },
    secondary: [
      { room: 'bedroom', loot: 'jewels', container: 'drawer', count: [1, 2] },
      { room: 'library', loot: 'art', container: 'wall', count: [1, 1] },
    ],
    guards: { types: ['private', 'rentacop'], perArea: 0.9 },
    civilians: { kinds: ['butler'], count: [1, 1] },
    dogs: true,
  },
  lab: {
    label: 'Research lab',
    width: [46, 56],
    height: [32, 38],
    upper: [1, 2],
    basement: true,
    lift: true,
    program: {
      ground: { required: ['lobby', 'security', 'staff', 'lab', 'dock'], fill: ['lab', 'office', 'storage'] },
      upper: { required: ['cleanroom', 'server'], fill: ['lab', 'office', 'meeting'] },
      basement: { required: ['prototype'], fill: ['storage', 'utility', 'lab'] },
    },
    target: { room: 'prototype', loot: ['prototype'], container: 'vaultSafe', count: [1, 2] },
    secondary: [
      { room: 'server', loot: 'data', container: 'server', count: [1, 2] },
      { room: 'cleanroom', loot: 'prototype', container: 'case', count: [1, 1] },
    ],
    guards: { types: ['private', 'specialist'], perArea: 1 },
    civilians: { kinds: ['scientist', 'janitor'], count: [1, 2] },
    dogs: false,
  },
  embassy: {
    label: 'Embassy',
    width: [46, 56],
    height: [32, 38],
    upper: [1, 2],
    basement: false,
    lift: true,
    program: {
      ground: { required: ['lobby', 'security', 'staff', 'office'], fill: ['office', 'meeting', 'utility'] },
      upper: { required: ['ambassador', 'guest', 'comms'], fill: ['office', 'guest', 'archive'] },
      basement: { required: [], fill: ['storage'] },
    },
    target: { room: 'guest', loot: ['person'], container: 'bed', count: [1, 1] },
    secondary: [
      { room: 'ambassador', loot: 'documents', container: 'safe', count: [1, 2] },
      { room: 'comms', loot: 'data', container: 'server', count: [1, 1] },
    ],
    guards: { types: ['private', 'specialist'], perArea: 1.1 },
    civilians: { kinds: ['diplomat', 'janitor'], count: [1, 2] },
    dogs: true,
  },
  warehouse: {
    label: 'Warehouse',
    width: [48, 58],
    height: [32, 38],
    upper: [0, 1],
    basement: false,
    lift: false,
    program: {
      ground: {
        required: ['warehouse', 'warehouse', 'dock', 'security', 'office'],
        fill: ['storage', 'warehouse', 'staff'],
      },
      upper: { required: ['office'], fill: ['office', 'storage', 'archive'] },
      basement: { required: [], fill: ['storage'] },
    },
    target: { room: 'warehouse', loot: ['prototype', 'art'], container: 'crate', count: [2, 4] },
    secondary: [{ room: 'office', loot: 'cash', container: 'safe', count: [1, 1] }],
    guards: { types: ['rentacop', 'rentacop', 'private'], perArea: 0.9 },
    civilians: { kinds: [], count: [0, 0] },
    dogs: true,
  },
  train: {
    label: 'Moving train',
    width: [82, 86],
    height: [15, 15],
    upper: [0, 0],
    basement: false,
    lift: false,
    program: {},
    target: { room: 'carMail', loot: ['gold', 'cash'], container: 'vaultSafe', count: [2, 3] },
    secondary: [
      { room: 'carBaggage', loot: 'art', container: 'crate', count: [1, 2] },
      { room: 'carPassenger', loot: 'jewels', container: 'drawer', count: [1, 1] },
    ],
    guards: { types: ['private', 'specialist'], perArea: 1.1 },
    civilians: { kinds: ['passenger', 'passenger', 'conductor'], count: [3, 6] },
    dogs: false,
  },
};

export const BUILDING_TYPE_IDS = Object.keys(BUILDING_TYPES);

// Difficulty tiers scale density and lock strength.
export const DIFFICULTIES = [
  { id: 0, label: 'Easy', guardScale: 0.7, cameraScale: 0.6, lockBonus: -1, sensors: 0 },
  { id: 1, label: 'Standard', guardScale: 1, cameraScale: 1, lockBonus: 0, sensors: 1 },
  { id: 2, label: 'Hard', guardScale: 1.3, cameraScale: 1.3, lockBonus: 1, sensors: 2 },
  { id: 3, label: 'Expert', guardScale: 1.6, cameraScale: 1.6, lockBonus: 1, sensors: 3 },
];
