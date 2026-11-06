// The world: all run-time state for one heist, and the fixed tick. Holds no references to
// rendering. The building is shared between runs and never mutated; anything that changes
// during a run is copied here.
import { makeTunables } from '../data/tunables.js';
import { createRng } from './rng.js';
import { createGrid, addSmoke } from './grid.js';
import { createPathfinder, nearestPassable } from './pathfind.js';
import { createNoiseField, propagateNoise } from '../perception/hearing.js';
import { createGuard, guardRules, STATE } from '../guards/guard.js';
import { updateGuard, reactToClue, enter } from '../guards/ai.js';
import { deliverNoise } from '../guards/perceive.js';
import { createCivilian, updateCivilian } from '../guards/civilians.js';
import * as response from '../guards/response.js';
import { createCameraRuntime, updateCameras } from '../security/cameras.js';
import { createSensorRuntime, updateSensors } from '../security/sensors.js';
import { freeTileIn } from '../buildings/layout.js';

const MAX_LOG = 40000;
const DOOR_CLUE_TICKS = 5;
const EMERGENCY_LIGHT = 0.12;

function clone(list) {
  return list.map((o) => ({ ...o, lock: o.lock ? { ...o.lock } : o.lock }));
}

export class World {
  constructor(B, opts = {}) {
    this.B = B;
    this.tun = makeTunables({ ...(opts.tuning ?? {}) });
    this.variation = String(opts.variation ?? '0');
    this.rng = createRng(`${B.seed}|run|${this.variation}`);
    this.guardTiming = opts.guardTiming ?? null;
    this.dt = this.tun.tick;
    this.tick = 0;
    this.t = 0;
    this.hardMode = !!opts.hardMode;

    // Copies of everything a run can change.
    this.doors = clone(B.doors);
    this.windows = clone(B.windows);
    this.containers = clone(B.containers);
    this.loot = B.loot.map((l) => ({ ...l }));
    this.keys = B.keys.map((k) => ({ ...k, taken: false }));
    this.panels = B.panels.map((p) => ({ ...p }));
    this.entries = B.entries.map((e) => ({
      ...e,
      opened: false,
      hatch: e.hatch ? { ...e.hatch, lock: { ...e.hatch.lock } } : undefined,
    }));
    this.grid = createGrid({ ...B, doors: this.doors });
    this.pf = createPathfinder(this.grid);
    this.noiseField = createNoiseField(this.grid);

    this.crew = opts.crew ?? [];
    this.alert = response.createAlert();
    this.stats = {
      alarms: 0,
      kos: 0,
      detections: 0,
      footage: 0,
      sensorTrips: 0,
      noiseTotal: 0,
      civiliansPanicked: 0,
      civilianCalls: 0,
      policeCalled: false,
      peakAwareness: 0,
      bodiesFound: 0,
      clues: 0,
      kills: 0,
      toolUses: {},
      captured: 0,
    };
    this.events = [];
    this.detections = [];
    this.clues = [];
    this.clueSeq = 0;
    this.noises = [];
    this.radioMissed = [];
    this.smokes = [];
    this.emps = [];
    this.jams = [];
    this.powerOut = false;
    this.alarmPanelOff = false;
    this.signals = new Map();
    this.links = new Map();
    this.teamKeys = new Set();
    this.teamCard = 0;
    this.secured = [];
    this.outcome = null;

    this.guards = B.guards.map((s) => createGuard(s, this, this.crew.length));
    this.civilians = B.civilians.map((s) => createCivilian(s, this));
    this.cameras = B.cameras.map((s) => createCameraRuntime(s, this));
    this.sensors = B.sensors.map((s) => createSensorRuntime(s, B.W));
    this.crewStep = opts.crewStep ?? null;
    this.preStep = opts.preStep ?? null;
    this.postStep = opts.postStep ?? null;
    this.checkOutcome = opts.checkOutcome ?? null;
  }

  log(type, data = {}) {
    if (this.events.length < MAX_LOG) this.events.push({ t: Math.round(this.t * 10) / 10, type, ...data });
  }

  // Noise queued this tick; delivered at the end of the tick so ordering stays fixed.
  emitNoise(f, x, y, radius, kind, source, weight = 1) {
    if (radius <= 0) return;
    this.noises.push({ f, x: Math.floor(x), y: Math.floor(y), radius, kind, source, weight });
    this.stats.noiseTotal += radius;
  }

  processNoises() {
    for (const n of this.noises) {
      propagateNoise(this.noiseField, this.grid, n.f, n.x, n.y, n.radius, this.tun);
      this.log('noise', { kind: n.kind, f: n.f, x: n.x, y: n.y, radius: n.radius, source: n.source });
      deliverNoise(this, n);
    }
    this.noises.length = 0;
  }

  someoneInDoorway(d) {
    const inside = (a) => a.f === d.f && Math.floor(a.x) === d.x && Math.floor(a.y) === d.y;
    return (
      this.guards.some(inside) || this.crew.some((c) => c.active && inside(c)) || this.civilians.some(inside)
    );
  }

  onDoorOpened(door, a) {
    if (a.kind === 'crew') {
      const radius = a.posture === 'sneak' ? this.tun.noiseDoor * 0.5 : this.tun.noiseDoor;
      this.emitNoise(door.f, door.x, door.y, radius, 'door', a.id);
    }
    this.log('doorOpen', { actor: a.id, by: a.kind, door: door.id, f: door.f, x: door.x, y: door.y });
  }

  isJammed(a) {
    return this.jams.some((j) => j.f === a.f && Math.hypot(j.x - a.x, j.y - a.y) <= j.radius);
  }

  addClue(kind, f, x, y, severity, extra = {}) {
    const clue = {
      id: this.clueSeq++,
      kind,
      f,
      x: x + 0.5,
      y: y + 0.5,
      severity,
      t: this.t,
      low: false,
      moveFactor: 1,
      ...extra,
    };
    this.clues.push(clue);
    this.stats.clues++;
    return clue;
  }

  removeClue(clue) {
    const i = this.clues.indexOf(clue);
    if (i >= 0) this.clues.splice(i, 1);
  }

  guardNoticedClue(g, clue) {
    if (clue.kind === 'body') this.stats.bodiesFound++;
    reactToClue(this, g, clue);
  }

  // Door left open by the crew turns into a clue once nobody is using it.
  updateDoorClues() {
    for (const d of this.doors) {
      if (d.open && d.normallyClosed && d.openedBy === 'crew' && !d.clue && !d.destroyed) {
        if (
          !this.someoneInDoorway(d) &&
          !this.crew.some((c) => c.active && c.f === d.f && Math.hypot(c.x - d.x - 0.5, c.y - d.y - 0.5) < 2)
        ) {
          d.clue = this.addClue('openDoor', d.f, d.x, d.y, 1);
        }
      } else if (!d.open && d.clue) {
        this.removeClue(d.clue);
        d.clue = null;
      }
    }
  }

  recordDetection(g, c, s, instant) {
    this.stats.detections++;
    const light = this.grid.floors[c.f].light[Math.floor(c.y) * this.grid.W + Math.floor(c.x)];
    const d = {
      t: this.t,
      by: 'guard',
      guard: g.id,
      guardType: g.type,
      crew: c.id,
      f: c.f,
      x: c.x,
      y: c.y,
      dist: s.dist,
      focused: s.focused,
      instant,
      posture: c.posture,
      light,
      step: c.stepLabel ?? null,
      stepId: c.stepId ?? null,
    };
    this.detections.push(d);
    this.log('spotted', d);
  }

  recordCameraDetection(cam, c) {
    this.stats.detections++;
    const d = {
      t: this.t,
      by: 'camera',
      camera: cam.id,
      crew: c.id,
      f: c.f,
      x: c.x,
      y: c.y,
      posture: c.posture,
      step: c.stepLabel ?? null,
      stepId: c.stepId ?? null,
    };
    this.detections.push(d);
    this.log('spotted', d);
  }

  raiseLevel(level, reason, actor, where) {
    response.raiseLevel(this, level, reason, actor, where);
  }

  raiseAlarm(actor, reason, where) {
    response.raiseAlarm(this, actor, reason, where);
  }

  callPolice(reason, actor, silent) {
    response.callPolice(this, reason, actor, silent);
  }

  callBackup(caller, stim) {
    response.callBackup(this, caller, stim);
  }

  dispatchTo(where, kind, urgent) {
    return response.dispatchTo(this, where, kind, urgent);
  }

  // A room to take a break or hand over in: the staff room if there is one, or the security
  // room. Returns -1 if neither is reachable, in which case the guard breaks where they are.
  breakRoomNode(g) {
    const rooms = this.B.rooms;
    const staff = rooms.filter((r) => r.kind === 'staff' || r.kind === 'kitchen');
    const room = staff.length ? staff[g.id % staff.length] : rooms[this.B.securityRoom];
    if (!room) return -1;
    const t = freeTileIn(this.B, room);
    if (!t) return -1;
    return nearestPassable(this.grid, room.f, t.x, t.y, guardRules(g), 3);
  }

  reviveGuard(g, by) {
    if (g.body) {
      this.removeClue(g.body);
      g.body = null;
    }
    g.disabled = null;
    g.freedBy = null;
    g.stim = { kind: 'attacked', f: g.f, x: g.x, y: g.y, t: this.t };
    this.log('guardRevived', { actor: g.id, by: by ? by.id : null });
    enter(this, g, STATE.ALERT);
    this.raiseLevel(2, 'attacked', g.id, g);
    this.callBackup(g, g.stim);
  }

  disableGuard(g, kind, until, by) {
    g.disabled = { kind, until, by };
    g.state = STATE.DISABLED;
    g.path = null;
    g.alarmAt = null;
    g.target = -1;
    g.body = this.addClue('body', g.f, Math.floor(g.x), Math.floor(g.y), 2, { ownerGuard: g.id });
    this.stats.kos++;
    this.log('guardDown', { actor: g.id, kind, by, f: g.f, x: g.x, y: g.y });
  }

  catchCrew(g, c) {
    c.active = false;
    c.status = 'captured';
    c.path = null;
    this.stats.captured++;
    this.log('captured', { actor: g.id, target: c.id, f: c.f, x: c.x, y: c.y, step: c.stepLabel ?? null });
    for (const id of c.carrying) {
      const l = this.loot[id];
      l.taken = false;
      l.carriedBy = null;
      l.f = c.f;
      l.x = Math.floor(c.x);
      l.y = Math.floor(c.y);
    }
    c.carrying = [];
  }

  setPower(on) {
    this.powerOut = !on;
    for (let f = 0; f < this.grid.floors.length; f++) {
      const fl = this.grid.floors[f];
      if (on) fl.light.set(fl.baseLight);
      else
        for (let i = 0; i < fl.light.length; i++) {
          // Outside keeps its street light.
          if (fl.room[i] >= 0) fl.light[i] = Math.min(fl.baseLight[i], EMERGENCY_LIGHT);
        }
    }
    for (const d of this.doors) {
      if (d.lock.type === 'keycard') d.outageOpen = !on;
    }
    this.log(on ? 'powerOn' : 'powerOut', {});
  }

  updateOutage() {
    const o = this.B.schedule.outage;
    if (!o) return;
    if (!this.powerOut && !this.outageDone && this.t >= o.at) this.setPower(false);
    if (this.powerOut && !this.outageDone && this.t >= o.at + o.length) {
      this.outageDone = true;
      this.setPower(true);
    }
  }

  // The vault time lock. Secure doors release on schedule for staff, then seal again. A planner
  // who knows the time can walk through without touching the lock.
  updateVaultTimer() {
    const v = this.B.schedule.vaultWindow;
    if (!v) return;
    const open = this.t >= v.at && this.t < v.at + v.length;
    if (open === !!this.vaultOpen) return;
    this.vaultOpen = open;
    for (const d of this.doors) if (d.lock.type === 'biometric') d.outageOpen = open;
    this.log(open ? 'vaultOpen' : 'vaultSealed', {});
  }

  updateBreaker() {
    if (this.breakerUntil && this.t >= this.breakerUntil) {
      this.breakerUntil = 0;
      if (this.powerOut) this.setPower(true);
    }
  }

  addLink(a, b, cost) {
    const push = (from, to) => {
      if (!this.links.has(from)) this.links.set(from, []);
      this.links.get(from).push({ to, cost });
    };
    push(a, b);
    push(b, a);
  }

  updateTimedEffects() {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      if (this.t >= s.until) {
        addSmoke(this.grid, s.f, s.tiles, -1);
        this.smokes.splice(i, 1);
      }
    }
    for (let i = this.jams.length - 1; i >= 0; i--) if (this.t >= this.jams[i].until) this.jams.splice(i, 1);
  }

  step() {
    if (this.outcome) return;
    const dt = this.dt;
    this.t = this.tick * dt;
    if (this.preStep) this.preStep(this, dt);
    this.updateOutage();
    this.updateBreaker();
    this.updateVaultTimer();
    this.updateTimedEffects();
    if (this.crewStep) for (const c of this.crew) if (c.active) this.crewStep(this, c, dt);
    updateCameras(this, dt);
    for (let i = 0; i < this.guards.length; i++) updateGuard(this, this.guards[i], dt);
    for (const civ of this.civilians) updateCivilian(this, civ, dt);
    updateSensors(this);
    if (this.tick % DOOR_CLUE_TICKS === 0) this.updateDoorClues();
    this.processNoises();
    response.updateResponse(this, dt);
    if (this.postStep) this.postStep(this, dt);
    if (this.checkOutcome) this.checkOutcome(this);
    this.tick++;
    // Keep t current between ticks, so a live order logged while paused reads the same in a replay.
    this.t = this.tick * dt;
  }

  run(seconds) {
    const ticks = Math.round(seconds / this.dt);
    for (let i = 0; i < ticks && !this.outcome; i++) this.step();
  }
}
