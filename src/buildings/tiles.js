// Tile model. Static properties per tile type; dynamic state (doors open, windows cut,
// smoke) lives on the world and is folded into each floor's derived arrays.

export const TILE = Object.freeze({
  OUTSIDE: 0, // street or grounds, walkable
  FLOOR: 1,
  WALL: 2,
  DOOR: 3, // state lives in building.doors
  WINDOW: 4, // see-through, passable once cut or opened
  STAIRS: 5, // links to the same x,y on adjacent floors that are also stairs
  VENT: 6, // a wall that crew can crawl through
  COVER: 7, // low furniture: blocks movement, hides low targets nearby
  LIFT: 8, // links to every floor's lift at the same x,y
  VOID: 9, // nothing here (outside an upper floor's footprint)
  ROOF: 10, // walkable roof surface (train roof)
  FURNITURE: 11, // tall furniture: blocks movement and sight
});

export const TILE_NAMES = Object.fromEntries(Object.entries(TILE).map(([k, v]) => [v, k]));

export const SURFACE = Object.freeze({ CONCRETE: 0, CARPET: 1, TILE: 2, WOOD: 3, METAL: 4, GRASS: 5 });

// Footstep loudness multiplier per surface.
export const SURFACE_NOISE = [1, 0.5, 1.15, 0.9, 1.5, 0.7];
export const SURFACE_NAMES = ['concrete', 'carpet', 'tile', 'wood', 'metal', 'grass'];

const T = TILE;

// Blocks sight when closed state is irrelevant (doors handled separately).
export const OPAQUE = new Uint8Array(12);
OPAQUE[T.WALL] = 1;
OPAQUE[T.VENT] = 1;
OPAQUE[T.FURNITURE] = 1;

// Walkable by anyone on foot (doors and windows are resolved dynamically).
export const WALKABLE = new Uint8Array(12);
WALKABLE[T.OUTSIDE] = 1;
WALKABLE[T.FLOOR] = 1;
WALKABLE[T.STAIRS] = 1;
WALKABLE[T.LIFT] = 1;
WALKABLE[T.ROOF] = 1;

export function isWallLike(t) {
  return t === T.WALL || t === T.VENT || t === T.WINDOW || t === T.DOOR || t === T.VOID;
}

export function idx(W, x, y) {
  return y * W + x;
}

export const DIRS4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export const DIRS8 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
