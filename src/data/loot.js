// Loot kinds. value is a [min, max] range in dollars, weight in kg, size in hand slots
// (a crew member has 4). observable loot is missed by guards when it disappears.
export const LOOT_KINDS = {
  cash: { label: 'Cash bundle', value: [18000, 45000], weight: 9, size: 1, observable: false },
  gold: { label: 'Gold bars', value: [50000, 90000], weight: 24, size: 2, observable: false },
  jewels: { label: 'Jewels', value: [40000, 160000], weight: 1, size: 1, observable: true },
  art: { label: 'Painting', value: [120000, 420000], weight: 7, size: 3, observable: true },
  data: { label: 'Data drive', value: [80000, 220000], weight: 0.3, size: 1, observable: false },
  prototype: { label: 'Prototype', value: [150000, 380000], weight: 14, size: 2, observable: true },
  documents: { label: 'Documents', value: [30000, 110000], weight: 0.6, size: 1, observable: false },
  person: { label: 'Defector', value: [250000, 400000], weight: 0, size: 0, observable: true },
};

export const CONTAINER_KINDS = {
  safe: { label: 'Safe', lockType: 'safe' },
  vaultSafe: { label: 'Vault strongbox', lockType: 'safe' },
  case: { label: 'Display case', lockType: 'case' },
  drawer: { label: 'Drawer', lockType: 'pin' },
  crate: { label: 'Crate', lockType: 'none' },
  server: { label: 'Server', lockType: 'hack' },
  wall: { label: 'Wall mount', lockType: 'none' },
  bed: { label: 'Guest', lockType: 'none' },
};

export const CARRY_SLOTS = 4;
