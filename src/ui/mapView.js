// A pannable, zoomable map canvas with floor buttons. Screens supply what to draw and get
// tile clicks back. Dragging pans; the wheel zooms; a click that did not drag is a tile click.
import { h } from './dom.js';
import { Renderer } from '../render/renderer.js';
import { describeTile } from './mapActions.js';

const DRAG_SLOP = 5;

export class MapView {
  constructor(app, B, { onTile, intel } = {}) {
    this.app = app;
    this.B = B;
    this.intel = intel;
    this.canvas = h('canvas');
    this.renderer = new Renderer(this.canvas);
    this.renderer.setPalette(app.settings.palette);
    this.renderer.opts = {
      showCones: app.settings.showCones,
      showNoise: app.settings.showNoise,
      showAllGuards: app.settings.showAllGuards,
      reducedMotion: app.settings.reducedMotion,
    };
    this.renderer.setBuilding(B);
    this.floorBox = h('div.floors');
    this.el = h('div.mapwrap', this.canvas, this.floorBox);
    this.onTile = onTile;
    this.buildFloors();
    this.bindInput();
  }

  get floor() {
    return this.renderer.floor;
  }

  setFloor(f) {
    if (f < 0 || f >= this.B.floors.length) return;
    this.renderer.floor = f;
    this.buildFloors();
  }

  buildFloors() {
    this.floorBox.replaceChildren();
    for (let f = this.B.floors.length - 1; f >= 0; f--) {
      const z = this.B.floors[f].z;
      const label = z === 0 ? 'G' : z < 0 ? `B${-z}` : String(z);
      this.floorBox.append(
        h(
          `button.small${f === this.floor ? '.active' : ''}`,
          {
            onclick: () => this.setFloor(f),
            tip: z === 0 ? 'Ground floor' : z < 0 ? 'Basement' : `Floor ${z}`,
          },
          label,
        ),
      );
    }
  }

  bindInput() {
    const c = this.canvas;
    let down = null;
    c.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, moved: false, button: e.button };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (down) {
        const dx = e.clientX - down.x;
        const dy = e.clientY - down.y;
        if (!down.moved && Math.hypot(dx, dy) > DRAG_SLOP) down.moved = true;
        if (down.moved) {
          this.renderer.pan(dx, dy);
          down.x = e.clientX;
          down.y = e.clientY;
          this.userMoved = true;
        }
      } else {
        const t = this.renderer.screenToTile(e.clientX, e.clientY);
        c.dataset.tip = describeTile(
          this.B,
          this.intel ?? null,
          this.floor,
          Math.floor(t.x),
          Math.floor(t.y),
        );
      }
    });
    c.addEventListener('pointerup', (e) => {
      const d = down;
      down = null;
      if (d && !d.moved && this.onTile) {
        const t = this.renderer.screenToTile(e.clientX, e.clientY);
        const x = Math.floor(t.x);
        const y = Math.floor(t.y);
        if (x >= 0 && y >= 0 && x < this.B.W && y < this.B.H) this.onTile(this.floor, x, y, e);
      }
    });
    c.addEventListener('pointercancel', () => (down = null));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.renderer.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.15 : 1 / 1.15);
        this.userMoved = true;
      },
      { passive: false },
    );
  }

  fit() {
    this.renderer.frame();
  }

  draw(state, now) {
    this.renderer.draw(state, now);
  }
}

// A small positioned menu of actions, closed by any outside click.
export function contextMenu(x, y, sections, onClose) {
  const box = h('div.ctx');
  for (const sec of sections) {
    if (!sec.items.length) continue;
    if (sec.title) box.append(h('div.head', sec.title));
    for (const it of sec.items) {
      box.append(
        h(
          'button',
          {
            disabled: !!it.disabled,
            tip: it.tip,
            onclick: () => {
              close();
              it.run();
            },
          },
          it.label,
        ),
      );
    }
  }
  const close = () => {
    box.remove();
    document.removeEventListener('pointerdown', outside, true);
    onClose?.();
  };
  const outside = (e) => {
    if (!box.contains(e.target)) close();
  };
  document.body.append(box);
  const r = box.getBoundingClientRect();
  box.style.left = `${Math.max(4, Math.min(window.innerWidth - r.width - 6, x))}px`;
  box.style.top = `${Math.max(4, Math.min(window.innerHeight - r.height - 6, y))}px`;
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  return { close, el: box };
}
