// The application shell: screen router, frame loop, saves, toasts and modals.
import { h, clear, initTooltips } from './dom.js';
import { readSave, writeSave, defaultSave } from '../save/save.js';
import { Audio } from '../audio/audio.js';
import { award, ACHIEVEMENTS } from '../campaign/achievements.js';

function storage() {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {} };
  }
}

export class App {
  constructor(root) {
    this.root = root;
    this.screen = null;
    this.routes = {};
    this.audio = new Audio();
    const r = readSave(storage());
    this.save = r.save ?? defaultSave();
    this.saveWarnings = r.warnings ?? [];
    this.corruptSave = r.corrupt ?? null;
    this.applySettings();
    initTooltips();
    this.lastFrame = performance.now();
    this.frame = this.frame.bind(this);
    requestAnimationFrame(this.frame);
    // Audio needs a gesture; so does nothing else.
    document.addEventListener('pointerdown', () => this.audio.unlock());
    document.addEventListener('keydown', (e) => {
      this.audio.unlock();
      if (this.screen?.onKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) this.screen.onKey(e);
    });
    window.addEventListener('resize', () => this.screen?.onResize?.());
    document.addEventListener('visibilitychange', () => {
      this.lastFrame = performance.now();
      this.screen?.onVisibility?.(document.hidden);
    });
  }

  get settings() {
    return this.save.settings;
  }

  applySettings() {
    this.audio.setVolume(this.settings.volume);
  }

  persist() {
    const r = writeSave(storage(), this.save);
    if (!r.ok) this.toast(r.reason, 'bad');
    return r.ok;
  }

  register(routes) {
    Object.assign(this.routes, routes);
  }

  go(name, params = {}) {
    if (!this.routes[name]) throw new Error(`No screen: ${name}`);
    this.screen?.onExit?.();
    clear(this.root);
    this.closeModal();
    this.screen = null;
    const s = this.routes[name](this, params);
    this.screen = s;
    this.screenName = name;
    this.root.append(s.el);
    s.onEnter?.();
    window.__qh = { app: this, screen: name, s };
  }

  frame(now) {
    requestAnimationFrame(this.frame);
    // A long gap (a background tab) must never become a burst of catch-up work.
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    try {
      this.screen?.onFrame?.(dt, now / 1000);
    } catch (e) {
      console.error(e);
      this.toast(`Something went wrong: ${e.message}`, 'bad');
      this.screen = { ...this.screen, onFrame: null };
    }
  }

  toast(text, kind = '') {
    const el = h(`div.toast${kind ? `.${kind}` : ''}`, text);
    const box = document.getElementById('toasts');
    box.append(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => el.remove(), 3800);
    if (kind === 'bad') this.audio.error();
  }

  modal(...content) {
    this.closeModal();
    const box = h('div.modal', { role: 'dialog', 'aria-modal': 'true' }, ...content);
    this.modalEl = h(
      'div.modal-back',
      { onclick: (e) => e.target === this.modalEl && this.closeModal() },
      box,
    );
    document.body.append(this.modalEl);
    return box;
  }

  closeModal() {
    this.modalEl?.remove();
    this.modalEl = null;
  }

  confirm(title, text, onYes, yesLabel = 'Yes') {
    this.modal(
      h('h2', title),
      h('p', text),
      h(
        'div.row',
        h('button.primary', { onclick: () => (this.closeModal(), onYes()) }, yesLabel),
        h('button', { onclick: () => this.closeModal() }, 'Cancel'),
      ),
    );
  }

  busy(text) {
    const el = h(
      'div.loading',
      h('div', text),
      h('div.dim', 'The solver is playing the level to check it can be done.'),
    );
    document.body.append(el);
    return () => el.remove();
  }

  earn(ids) {
    const fresh = award(this.save.achievements, ids);
    for (const id of fresh) this.toast(`Achievement: ${ACHIEVEMENTS[id].label}`);
    if (fresh.length) this.persist();
    return fresh;
  }
}
