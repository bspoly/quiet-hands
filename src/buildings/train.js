// The moving train: a single line of cars with a walkable roof above. The crew rides a
// rail speeder alongside, so the strip of "outside" tiles is the speeder's deck.
import { TILE, idx } from './tiles.js';
import { createFloor, addRoom, makeDoor } from './layout.js';

const CAR_W = 7;
const INTERIOR_Y = 5;
const INTERIOR_H = 5;
const CAR_ORDER = [
  'carEngine',
  'carGuard',
  'stairs',
  'carPassenger',
  'carDining',
  'carPassenger',
  'stairs',
  'carBaggage',
  'carMail',
  'carBaggage',
];

export function layoutTrain(rng, W, H) {
  const ground = createFloor(W, H, 0, true);
  const roof = createFloor(W, H, 1, false);
  const floors = [ground, roof];
  const rooms = [];
  const doors = [];
  const windows = [];
  const entries = [];

  const x0 = 3;
  let x = x0 + 1;
  const carRooms = [];
  const stairTiles = [];
  for (const kind of CAR_ORDER) {
    const w = kind === 'stairs' ? 2 : CAR_W;
    const r = addRoom(rooms, 0, kind, x, INTERIOR_Y, w, INTERIOR_H, { band: 'core', front: true });
    carRooms.push(r);
    x += w + 1;
  }
  const x1 = x - 1; // Last wall column.
  const yTop = INTERIOR_Y - 1;
  const yBot = INTERIOR_Y + INTERIOR_H;
  const fp = { x: x0, y: yTop, w: x1 - x0 + 1, h: yBot - yTop + 1 };

  for (let yy = fp.y; yy < fp.y + fp.h; yy++)
    for (let xx = fp.x; xx < fp.x + fp.w; xx++) {
      ground.tiles[idx(W, xx, yy)] = TILE.WALL;
      roof.tiles[idx(W, xx, yy)] = TILE.ROOF;
    }
  const roofRoom = addRoom(rooms, 1, 'stairs', fp.x, fp.y, fp.w, fp.h, { band: 'core', roof: true });
  for (let yy = fp.y; yy < fp.y + fp.h; yy++)
    for (let xx = fp.x; xx < fp.x + fp.w; xx++) roof.room[idx(W, xx, yy)] = roofRoom.id;

  for (const r of carRooms) {
    for (let yy = r.y; yy < r.y + r.h; yy++)
      for (let xx = r.x; xx < r.x + r.w; xx++) {
        ground.tiles[idx(W, xx, yy)] = TILE.FLOOR;
        ground.room[idx(W, xx, yy)] = r.id;
      }
    if (r.kind === 'stairs') {
      const sx = r.x;
      const sy = r.y + 2;
      ground.tiles[idx(W, sx, sy)] = TILE.STAIRS;
      roof.tiles[idx(W, sx, sy)] = TILE.STAIRS;
      stairTiles.push([sx, sy]);
    }
  }
  // Doors down the middle of the train.
  const midY = INTERIOR_Y + 2;
  for (let i = 0; i + 1 < carRooms.length; i++) {
    const a = carRooms[i];
    const b = carRooms[i + 1];
    doors.push(makeDoor(doors, 0, a.x + a.w, midY, a.id, b.id));
  }

  const last = carRooms[carRooms.length - 1];
  const rearX = last.x + last.w;
  const rear = makeDoor(doors, 0, rearX, midY, last.id, -1, { exterior: true, role: 'front' });
  doors.push(rear);
  const addEntry = (e) => {
    e.id = entries.length;
    entries.push(e);
  };
  addEntry({
    kind: 'front',
    f: 0,
    x: rearX - 1,
    y: midY,
    out: { x: rearX + 1, y: midY },
    doorId: rear.id,
    requires: [],
  });

  // A cargo door on the baggage car.
  const bag = carRooms.find((r) => r.kind === 'carBaggage');
  const cargoX = bag.x + Math.floor(bag.w / 2);
  const cargo = makeDoor(doors, 0, cargoX, yBot, bag.id, -1, { exterior: true, role: 'loading', wide: true });
  doors.push(cargo);
  addEntry({
    kind: 'loading',
    f: 0,
    x: cargoX,
    y: yBot - 1,
    out: { x: cargoX, y: yBot + 1 },
    doorId: cargo.id,
    requires: [],
  });

  // Windows on the passenger and dining cars.
  for (const r of carRooms) {
    if (r.kind !== 'carPassenger' && r.kind !== 'carDining') continue;
    const wx = r.x + rng.int(1, r.w - 2);
    ground.tiles[idx(W, wx, yTop)] = TILE.WINDOW;
    const out = { x: wx, y: yTop - 1 };
    const inside = { x: wx, y: yTop + 1 };
    const w = {
      id: windows.length,
      f: 0,
      x: wx,
      y: yTop,
      room: r.id,
      side: 'north',
      barred: false,
      state: 'closed',
      out,
      inside,
    };
    windows.push(w);
    addEntry({ kind: 'window', f: 0, x: inside.x, y: inside.y, out, windowId: w.id, requires: ['cut'] });
  }

  // Onto the roof from the speeder.
  const rx = fp.x + fp.w - 3;
  addEntry({ kind: 'roof', f: 1, x: rx, y: midY, out: { x: rx, y: yBot + 1 }, requires: ['climb'] });

  return {
    floors,
    rooms,
    doors,
    windows,
    entries,
    vents: [],
    ground: 0,
    footprint: fp,
    corrY: midY,
    corrX: null,
    stairTiles,
    liftTiles: [],
  };
}
