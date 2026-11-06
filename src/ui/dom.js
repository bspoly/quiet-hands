// A tiny element builder: h('div.card', { onclick }, 'text', child). data-tip gives any
// element a tooltip, handled by one shared listener.
export function h(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props && (props instanceof Node || typeof props !== 'object' || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'tip') el.dataset.tip = v;
      else if (k === 'class') el.className += ` ${v}`;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) {
  el.replaceChildren();
  return el;
}

// Like el.append, but flattens arrays and skips false, null and undefined.
export function put(el, ...children) {
  append(el, children);
  return el;
}

export function selectEl(options, value, onchange, props = {}) {
  const s = h('select', { ...props, onchange: (e) => onchange(e.target.value) });
  for (const o of options) {
    const [v, label] = Array.isArray(o) ? o : [o, o];
    const opt = h('option', { value: v }, label);
    if (String(v) === String(value)) opt.selected = true;
    s.append(opt);
  }
  return s;
}

export function initTooltips() {
  const tip = document.getElementById('tip');
  let current = null;
  const place = (e) => {
    const pad = 14;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(window.innerWidth - r.width - 6, e.clientX + pad)}px`;
    tip.style.top = `${Math.min(window.innerHeight - r.height - 6, e.clientY + pad)}px`;
  };
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (t === current) return;
    current = t;
    if (!t) {
      tip.hidden = true;
      return;
    }
    tip.textContent = t.dataset.tip;
    tip.hidden = false;
    place(e);
  });
  document.addEventListener('mousemove', (e) => {
    if (!current) return;
    // The map changes its tip as the pointer moves over it.
    const text = current.dataset.tip;
    if (!text) {
      tip.hidden = true;
      return;
    }
    tip.textContent = text;
    tip.hidden = false;
    place(e);
  });
  // An element removed under the pointer must not leave its tip behind.
  document.addEventListener('click', () => {
    tip.hidden = true;
    current = null;
  });
}

export const money = (v) => `$${Math.round(v).toLocaleString('en-US')}`;
export const pct = (v) => `${Math.round(v * 100)}%`;
export const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
