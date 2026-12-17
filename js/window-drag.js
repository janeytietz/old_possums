// In the Mac app, the window moves when you press on the top bar or on bare
// parchment and drag, not just on the thin strip at the very top. A web view
// takes every press for the page, so the page tells the Mac app, as the pointer
// moves, whether it's over somewhere you'd expect to grab
// (mac/Sources/OldPossum/MainWebView.swift). Nothing you can click, type in,
// select or drag is ever a grab area. Elsewhere this does nothing.

import { isMac, send } from './native.js';

// Inside these, the parts that aren't controls can be grabbed.
const GRAB_INSIDE = '.topbar, .planner-top, .scene';
// These only when you press on their own bare background.
const GRAB_EXACT = new Set(['HTML', 'BODY']);
const GRAB_EXACT_CLASSES = ['planner', 'bestiary'];
const NOT = 'button, a, input, select, textarea, label, summary, details, dialog, [role="button"], [role="radio"], ' +
  '[role="tab"], [role="menuitem"], [role="dialog"], [contenteditable], [draggable="true"], [tabindex], .tag-pill, .bubble';

export function grabbable(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.closest(NOT)) return false;
  if (GRAB_EXACT.has(el.tagName) || GRAB_EXACT_CLASSES.some((c) => el.classList.contains(c))) return true;
  return !!el.closest(GRAB_INSIDE);
}

export function initWindowDrag() {
  if (!isMac) return;
  let on = false;
  let x = -1;
  let y = -1;
  const tell = (next) => {
    if (next === on) return;
    on = next;
    send({ type: 'grabArea', on });
  };
  const check = () => tell(x >= 0 && grabbable(document.elementFromPoint(x, y)));
  addEventListener('mousemove', (e) => { x = e.clientX; y = e.clientY; tell(grabbable(e.target)); }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => { x = -1; tell(false); });
  // What's under a still pointer can change after a click or a scroll.
  for (const type of ['click', 'keyup', 'scroll']) {
    addEventListener(type, () => requestAnimationFrame(() => requestAnimationFrame(check)), { passive: true, capture: true });
  }
}
