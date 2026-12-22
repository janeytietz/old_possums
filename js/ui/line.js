// One line for one task (or letter): a short title, one small note and a quick
// action. Everything else is folded underneath until you open the line. Which
// lines are open is remembered while the page redraws.

import { el } from '../util.js';

const open = new Set();

/**
 *   key     remembers whether it's open
 *   lead    what comes before the title (a tick box, a project's initial)
 *   mark    something small after the title
 *   note    a few words, on the right; tone is '', 'soon' or 'late'
 *   quick   buttons that work without opening the line
 *   more    what's underneath; with nothing there, the line doesn't open
 */
export function line({ key, lead = [], title, mark = null, note = '', tone = '', quick = [], more = [], done = false }) {
  const under = more.flat().filter(Boolean);
  const leads = lead.filter(Boolean);
  const cls = `one${leads.length > 1 ? ' two-lead' : ''}${done ? ' done' : ''}${under.length ? '' : ' flat'}`;
  const top = [
    ...leads,
    el('span', { class: 'title', title }, title, mark),
    note ? el('span', { class: `note ${tone}` }, note) : null,
    quick.length ? el('span', { class: 'quick' }, quick) : null,
    el('span', { class: 'chev', 'aria-hidden': 'true' }),
  ];
  if (!under.length) return el('div', { class: cls }, el('div', { class: 'sum' }, top));
  return el('details', {
    class: cls, open: open.has(key),
    ontoggle: (e) => { if (e.target.open) open.add(key); else open.delete(key); },
  }, el('summary', { class: 'sum' }, top), el('div', { class: 'more' }, under));
}

/** Notes as short paragraphs, one for each line written. */
export const paragraphs = (text) => String(text || '').split(/\n+/).map((x) => x.trim()).filter(Boolean).map((x) => el('p', {}, x));
