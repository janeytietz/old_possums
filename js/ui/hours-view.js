// Hours: the planner's ledger of time worked, week by week, for timesheets.
//
// Every stretch of focus, deep focus and meeting is written down as it happens
// (state.log, see Timer.closeBlock in js/timer.js), so nothing has to be pieced
// together from memory at the end of the week. Here it's added up per project
// per day, rounded the way timesheets like, ready to copy across.

import { state, update } from '../store.js';
import { el, dayKey, pad } from '../util.js';
import { toast } from './toast.js';

const KIND = { focus: 'focus', deep: 'deep focus', meeting: 'meeting' };
const ROUNDS = [[1, 'minute'], [6, 'tenth of an hour'], [15, 'quarter hour'], [30, 'half hour']];
let weekOffset = 0;

const addDays = (key, n) => {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};
function startOfWeek(offset) {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7); // Monday
  return dayKey(d);
}
const midnight = (key) => new Date(`${key}T00:00:00`).getTime();
const fmtDay = (d, opts) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, opts);
const timeOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const minutesOf = (b) => Math.max(0, (b.end - b.start) / 60000);

/** Round to the chosen step (nearest), as a timesheet would. */
const rounder = () => {
  const step = state.timesheet.round || 1;
  return (m) => (step <= 1 ? Math.round(m) : Math.round(m / step) * step);
};
/** 1.25 (decimal hours) or 1:15, as chosen. */
const hoursText = (m) => {
  if (state.timesheet.format === 'clock') return `${Math.floor(m / 60)}:${pad(Math.round(m % 60))}`;
  return String(Number((m / 60).toFixed(2)));
};

function weekData(offset) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(offset), i));
  const from = midnight(days[0]);
  const to = midnight(addDays(days[6], 1));
  const entries = state.log.filter((b) => b.start >= from && b.start < to).sort((a, b) => a.start - b.start);
  const round = rounder();
  // raw minutes per project per day, then rounded cell by cell
  const raw = new Map();
  let meetingMin = 0;
  for (const b of entries) {
    const i = days.indexOf(dayKey(new Date(b.start)));
    if (i < 0) continue;
    if (!raw.has(b.project)) raw.set(b.project, Array(7).fill(0));
    raw.get(b.project)[i] += minutesOf(b);
    if (b.kind === 'meeting') meetingMin += minutesOf(b);
  }
  const names = Object.fromEntries(state.categories.map((c) => [c.id, c]));
  const order = state.categories.map((c) => c.id);
  const rows = [...raw.entries()]
    .sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99))
    .map(([id, mins]) => {
      const cells = mins.map(round);
      return { id, name: names[id]?.name || 'A removed project', color: names[id]?.color, cells, total: cells.reduce((a, c) => a + c, 0) };
    })
    .filter((r) => r.total > 0 || r.cells.some((c) => c > 0));
  const dayTotals = days.map((_, i) => rows.reduce((a, r) => a + r.cells[i], 0));
  const total = dayTotals.reduce((a, c) => a + c, 0);
  return { days, entries, rows, dayTotals, total, meetingMin: round(meetingMin) };
}

const dayHead = (d) => `${fmtDay(d, { weekday: 'short' })} ${Number(d.slice(8, 10))}`;

/** The week as tab-separated text: pastes into a spreadsheet or timesheet grid. */
function weekText(w) {
  const lines = [['Project', ...w.days.map(dayHead), 'Week']];
  for (const r of w.rows) lines.push([r.name, ...r.cells.map((c) => (c ? hoursText(c) : '')), hoursText(r.total)]);
  lines.push(['Total', ...w.dayTotals.map((c) => (c ? hoursText(c) : '')), hoursText(w.total)]);
  return lines.map((l) => l.join('\t')).join('\n');
}

// A cell that starts with = + - or @ could run as a formula in a spreadsheet.
const csvCell = (v) => {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
function entriesCsv(w) {
  const names = Object.fromEntries(state.categories.map((c) => [c.id, c.name]));
  const rows = [['Date', 'Start', 'End', 'Minutes', 'Project', 'Kind', 'Tasks']];
  for (const b of w.entries) {
    const s = new Date(b.start);
    const e = new Date(b.end);
    rows.push([dayKey(s), `${pad(s.getHours())}:${pad(s.getMinutes())}`, `${pad(e.getHours())}:${pad(e.getMinutes())}`,
      Math.round(minutesOf(b)), names[b.project] || 'A removed project', KIND[b.kind] || b.kind, b.tasks.join('; ')]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el('textarea', { style: { position: 'fixed', opacity: '0' } });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

function strikeOut(b) {
  const at = state.log.indexOf(b);
  if (at < 0) return;
  update('log', (s) => { s.log.splice(at, 1); });
  toast(`Struck out ${Math.round(minutesOf(b))} minutes.`, {
    action: 'Undo',
    timeout: 6000,
    onAction: () => update('log', (s) => { s.log.splice(Math.min(at, s.log.length), 0, b); }),
  });
}

/** The Hours page. `rerender` redraws the planner page (week arrows, choices). */
export function renderHours(rerender) {
  const page = el('div', { class: 'hours-page' });
  const w = weekData(weekOffset);
  const go = (n) => { weekOffset = n; rerender(); };

  // "24 to 30 November", between the arrows
  const num = (d) => Number(d.slice(8, 10));
  const month = (d) => fmtDay(d, { month: 'long' });
  const label = month(w.days[0]) === month(w.days[6])
    ? `${num(w.days[0])} to ${num(w.days[6])} ${month(w.days[6])}`
    : `${num(w.days[0])} ${month(w.days[0])} to ${num(w.days[6])} ${month(w.days[6])}`;
  page.append(el('div', { class: 'nav-row' },
    el('button', { class: 'round', type: 'button', 'aria-label': 'Previous week', onclick: () => go(weekOffset - 1) }, '‹'),
    el('h3', { class: 'page-title' }, label),
    el('button', { class: 'round', type: 'button', 'aria-label': 'Next week', onclick: () => go(weekOffset + 1) }, '›'),
    weekOffset ? el('button', { class: 'link-btn', type: 'button', onclick: () => go(0) }, 'Back to this week') : null));

  if (!state.timesheet.on) {
    page.append(el('p', { class: 'aside' }, 'The timesheet is off, so new time isn’t being written down. Turn it on in Settings, under Your records.'));
  }

  if (!w.entries.length) {
    page.append(el('p', { class: 'empty' }, weekOffset > 0
      ? 'Nothing written down for that week yet.'
      : 'No hours written down this week. Start a focus or a meeting, and each stretch of it appears here.'));
    return page;
  }

  // The ledger: projects down the side, days across, totals ruled off.
  const today = dayKey();
  const cell = (m) => (m ? hoursText(m) : '');
  const table = el('table', { class: 'ledger' },
    el('caption', { class: 'sr-only' }, `Hours by project for ${label}`),
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col' }, 'Project'),
      ...w.days.map((d) => el('th', { scope: 'col', class: d === today ? 'today' : '' }, dayHead(d))),
      el('th', { scope: 'col', class: 'sum' }, 'Week'))),
    el('tbody', {}, ...w.rows.map((r) => el('tr', {},
      el('th', { scope: 'row' }, el('span', { class: 'swatch', style: { background: r.color || 'transparent' }, 'aria-hidden': 'true' }), r.name),
      ...r.cells.map((c, i) => el('td', { class: w.days[i] === today ? 'today' : '' }, cell(c))),
      el('td', { class: 'sum' }, hoursText(r.total))))),
    el('tfoot', {}, el('tr', {},
      el('th', { scope: 'row' }, 'Each day'),
      ...w.dayTotals.map((c, i) => el('td', { class: w.days[i] === today ? 'today' : '' }, cell(c))),
      el('td', { class: 'sum' }, hoursText(w.total)))));
  page.append(el('div', { class: 'ledger-wrap' }, table));

  const unit = state.timesheet.format === 'clock' ? '' : ' hours';
  page.append(el('p', { class: 'aside' }, w.meetingMin
    ? `${hoursText(w.total)}${unit} in all, ${hoursText(w.meetingMin)} of it in meetings.`
    : `${hoursText(w.total)}${unit} in all.`));

  // How to round and write the hours, as a sentence.
  const roundSel = el('select', { class: 'blank', 'aria-label': 'Round to the nearest' },
    ...ROUNDS.map(([v, name]) => el('option', { value: String(v), selected: state.timesheet.round === v }, name)));
  roundSel.addEventListener('change', () => { update('timesheet', (s) => { s.timesheet.round = +roundSel.value; }); rerender(); });
  const fmtSel = el('select', { class: 'blank', 'aria-label': 'Write hours as' },
    el('option', { value: 'decimal', selected: state.timesheet.format !== 'clock' }, 'decimals, like 1.25'),
    el('option', { value: 'clock', selected: state.timesheet.format === 'clock' }, 'hours and minutes, like 1:15'));
  fmtSel.addEventListener('change', () => { update('timesheet', (s) => { s.timesheet.format = fmtSel.value; }); rerender(); });
  page.append(el('p', { class: 'line' }, 'Round each project’s day to the nearest ', roundSel, ', and write hours as ', fmtSel, '.'));

  page.append(el('div', { class: 'row hours-actions' },
    el('button', {
      class: 'btn btn-soft', type: 'button',
      onclick: async () => toast(await copyText(weekText(w)) ? 'The week is copied. Paste it into your timesheet or a spreadsheet.' : 'Couldn’t copy. Try again.', { timeout: 4000 }),
    }, 'Copy the week'),
    el('button', {
      class: 'btn btn-soft', type: 'button',
      onclick: () => {
        const blob = new Blob([entriesCsv(w)], { type: 'text/csv' });
        const a = el('a', { href: URL.createObjectURL(blob), download: `hours-${w.days[0]}.csv` });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
    }, 'Save every entry as a spreadsheet')));

  // Day by day: each stretch, with what you were on. Strike out a mistake.
  const names = Object.fromEntries(state.categories.map((c) => [c.id, c.name]));
  const byDay = w.days.map((d) => [d, w.entries.filter((b) => dayKey(new Date(b.start)) === d)]).filter(([, list]) => list.length);
  page.append(el('h4', { class: 'small-caps hours-h' }, 'Each stretch, as it was written down'));
  for (const [d, list] of byDay.reverse()) {
    page.append(el('section', { class: 'hours-day' },
      el('h5', {}, `${fmtDay(d, { weekday: 'long' })} ${num(d)}`),
      el('ul', { class: 'hours-entries' }, ...list.map((b) => el('li', {},
        el('span', { class: 'when' }, `${timeOf(b.start)} to ${timeOf(b.end)}`),
        el('span', { class: 'what' },
          el('b', {}, names[b.project] || 'A removed project'), `, ${KIND[b.kind] || b.kind}, ${Math.round(minutesOf(b))} min`,
          b.tasks.length ? el('i', {}, `: ${b.tasks.join('; ')}`) : null),
        el('button', { class: 'link-btn strike', type: 'button', 'aria-label': `Strike out ${timeOf(b.start)} to ${timeOf(b.end)}`, onclick: () => strikeOut(b) }, 'Strike out'))))));
  }
  return page;
}
