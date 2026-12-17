// The Post: the planner page where letters from a task inbox wait (js/inbox.js).
//
// Each letter says what, why (a line of context), when, and where it would be
// filed: a blank you can change. Two choices only, Keep or Not for me; a
// letter you don't decide on just waits, and after a few days it moves into
// the fold so it stops counting. Soonest due first. Clearing the post earns
// nothing: it's sorting, not work.
//
// On a day the inbox sends tidings (things to know), they take the left page
// and the letters move to the right: read the news, then decide. One edition a
// day, a handful of lines, and it ends. Not on a break: that's for resting.

import { state } from '../store.js';
import { el, dayKey } from '../util.js';
import { projects, projectColor, projectName, dueLabel, addDays, taskById } from '../planner.js';
import {
  topLetters, stepsOf, sortLetters, fileUnder, setPick, keep, decline, keepAll, undo, decidedToday,
  feedLabel, isFresh, freshLetters, folderStatus, readFolder, tidingsToday, tidingToTask,
} from '../inbox.js';
import { MAX_TIDINGS } from '../inbox-merge.js';
import { toast } from './toast.js';

let foldOpen = false;

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
export const words = (n) => WORDS[n] || String(n);
const Cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one, many) => (n === 1 ? one : many);
const lower = (s) => (/^(Due|Was|Today|Tomorrow|No) /.test(`${s} `) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** "today at 7:41", "yesterday at 18:02", "on 16 Dec at 9:10" */
export function when(ms) {
  if (!ms) return 'at some point';
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const key = dayKey(d);
  if (key === dayKey()) return `today at ${time}`;
  if (key === addDays(dayKey(), -1)) return `yesterday at ${time}`;
  return `on ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} at ${time}`;
}

function dueText(due) {
  if (!due) return { text: 'No date', soon: false };
  const today = dayKey();
  const label = dueLabel(due);
  if (due < today) return { text: label === 'Yesterday' ? 'Was due yesterday' : `Was due ${label}`, soon: true };
  if (label === 'Today' || label === 'Tomorrow') return { text: label, soon: true };
  return { text: `Due ${label}`, soon: false };
}

// ── One letter ──────────────────────────────────────────────────────────────
function letterRow(l) {
  const where = fileUnder(l);
  const steps = stepsOf(l.sourceId);
  const due = dueText(l.due);
  const options = projects().map((p) => el('option', { value: p.id, selected: !where.isNew && p.id === where.id }, p.name));
  if (where.isNew) options.push(el('option', { value: 'new', selected: true }, `a new project, ${where.name}`));
  const select = el('select', {
    class: 'blank', 'aria-label': `File “${l.title}” under`,
    onchange: (e) => setPick(l.sourceId, e.target.value),
  }, options);
  return el('article', { class: 'letter' },
    el('span', { class: 'p-initial', style: { background: where.isNew ? '#efe6d8' : projectColor(where.id) }, 'aria-hidden': 'true' }, (where.name[0] || '?').toUpperCase()),
    el('div', { class: 'letter-body' },
      el('p', { class: 'title' }, l.title),
      l.notes ? el('p', { class: 'ctx' }, l.notes) : null,
      steps.length ? el('p', { class: 'ctx' }, `With ${words(steps.length)} ${plural(steps.length, 'step', 'steps')}: ${steps.map((s) => s.title).join('; ')}`) : null,
      el('p', { class: 'file' }, el('label', {}, 'File under ', select))),
    el('p', { class: `due${due.soon ? '' : ' later'}` }, due.text),
    l.check && !l.pick ? el('p', { class: 'manicule' }, el('span', { 'aria-hidden': 'true' }, '☞'), `Check the project. Your inbox wasn’t sure this belongs under ${where.name}.`) : null,
    el('div', { class: 'acts' },
      el('button', {
        class: 'btn btn-soft', type: 'button',
        onclick: () => {
          const t = taskById(keep(l.sourceId));
          if (t) toast(`Kept. It’s in your planner, under ${projectName(t.projectId)}.`, { timeout: 3500 });
        },
      }, 'Keep'),
      el('button', { class: 'link-btn', type: 'button', onclick: () => decline(l.sourceId) }, 'Not for me')),
  );
}

// ── The day's tidings ───────────────────────────────────────────────────────
function tidingRow(ed, t) {
  const made = t.made && taskById(t.made);
  // The news, then a line for where it came from and what you can do with it
  // (so "Make it a task" can wait unseen without leaving gaps).
  return el('div', { class: `tiding${made ? ' made' : ''}` },
    el('p', { class: 'text' }, t.text),
    t.why ? el('p', { class: 'why' }, t.why) : null,
    el('p', { class: 'meta' },
      t.from ? el('span', { class: 'from' }, t.from) : null,
      t.link ? el('a', { class: 'link-btn', href: t.link, target: '_blank', rel: 'noopener noreferrer' }, 'Read it') : null,
      made
        ? el('span', { class: 'made-note' }, 'Made a task.')
        : el('button', {
          class: 'link-btn make', type: 'button', 'aria-label': `Make “${t.text}” a task`,
          onclick: () => {
            const task = taskById(tidingToTask(ed.key, t.id));
            if (task) toast(`It’s a task now, under ${projectName(task.projectId)}.`, { timeout: 3500 });
          },
        }, 'Make it a task')));
}

function renderTidings(editions) {
  const all = editions.flatMap((ed) => ed.items.map((t) => [ed, t]));
  const happening = all.filter(([, t]) => t.kind !== 'worth').slice(0, MAX_TIDINGS.happening);
  const worth = all.filter(([, t]) => t.kind === 'worth').slice(0, MAX_TIDINGS.worth);
  const names = editions.map((ed) => (state.inbox.feeds[ed.key] ? feedLabel(state.inbox.feeds[ed.key]) : 'your inbox'));
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const onBreak = document.body.dataset.state === 'break';
  return el('section', { class: 'spread-left tidings', 'aria-label': 'The day’s tidings' },
    el('div', { class: 'masthead' },
      el('h2', { class: 'name' }, el('span', { class: 'initial' }, 'T'), 'idings'),
      el('p', { class: 'edition' }, `${date}, from ${names.join(' and ')}`)),
    onBreak
      ? el('p', { class: 'the-end' }, 'The news will keep until your break is over.')
      : [
        happening.length ? el('h3', { class: 't-section' }, 'Happening') : null,
        ...happening.map(([ed, t]) => tidingRow(ed, t)),
        worth.length ? el('h3', { class: 't-section' }, 'Worth a look') : null,
        ...worth.map(([ed, t]) => tidingRow(ed, t)),
        el('p', { class: 'the-end' }, el('span', { class: 'leaf-mark', 'aria-hidden': 'true' }, '❧'), 'That’s the news. Back to your own work.'),
      ]);
}

// ── The page ────────────────────────────────────────────────────────────────
export function renderPost({ rerender, openSettings }) {
  const now = Date.now();
  const tops = topLetters();
  const fresh = sortLetters(tops.filter((l) => isFresh(l, now)));
  const older = sortLetters(tops.filter((l) => !isFresh(l, now)));
  const feeds = Object.values(state.inbox.feeds).sort((a, b) => b.readAt - a.readAt);

  const from = feeds.length
    ? el('p', { class: 'from-line' }, 'From ', ...feeds.flatMap((f, i) => [
      i ? (i === feeds.length - 1 ? ' and ' : ', ') : '',
      el('b', {}, feedLabel(f)),
      feeds.length > 1 ? ` (${when(f.generatedAt)})` : `, written ${when(f.generatedAt)}`,
    ]), '.')
    : null;

  const letters = [
    el('h2', { class: 'rubric' }, el('span', { class: 'initial' }, 'L'), 'etters in the post'),
    from,
    fresh.length > 1 ? el('div', { class: 'keep-row' },
      el('button', {
        class: 'btn btn-main', type: 'button',
        onclick: () => {
          const n = keepAll(fresh);
          toast(`Kept ${words(n)}. They’re in your planner.`, { timeout: 3500 });
        },
      }, `Keep all ${words(fresh.length)}`),
      el('span', { class: 'aside' }, 'or go through them one by one')) : null,
    fresh.length
      ? el('div', { class: 'letters' }, fresh.map((l) => letterRow(l)))
      : el('p', { class: 'empty' }, older.length ? 'Nothing new. The older letters are still in the fold.' : 'No letters. The messenger will be back tomorrow.'),
    older.length ? el('div', { class: 'fold' },
      el('b', {}, `${Cap(words(older.length))} older ${plural(older.length, 'letter', 'letters')}`),
      el('span', { class: 'aside' }, `still waiting, since ${new Date(Math.min(...older.map((l) => l.arrived))).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`),
      el('button', { class: 'link-btn', type: 'button', onclick: () => { foldOpen = !foldOpen; rerender(); } }, foldOpen ? 'Close the fold' : 'Open the fold')) : null,
    older.length && foldOpen ? el('div', { class: 'letters' }, older.map((l) => letterRow(l))) : null,
  ];

  const decided = decidedToday();
  const kept = [
    el('h3', { class: 'kept-head' }, 'Kept today'),
    decided.length
      ? el('ul', { class: 'kept' }, decided.map((d) => el('li', {},
        d.outcome === 'kept'
          ? [el('span', {}, d.title), el('span', { class: 'where' }, `to ${projectName(d.projectId)}${d.due ? `, ${lower(dueText(d.due).text)}` : ''}`)]
          : [el('span', { class: 'struck' }, d.title), el('span', { class: 'where' }, 'not for you')],
        el('button', { class: 'link-btn', type: 'button', onclick: () => undo(d.id) }, 'Undo'))))
      : el('p', { class: 'aside' }, 'Nothing yet. What you keep goes straight into your planner, and you can undo it here today.'),
    el('div', { class: 'source' },
      el('h3', {}, 'Where letters come from'),
      feeds.length ? feeds.flatMap(feedLines) : el('p', { class: 'aside' }, 'No task inbox yet.'),
      folderLine(),
      el('p', { class: 'aside' }, 'Change it in ', el('button', { class: 'link-btn', type: 'button', onclick: openSettings }, 'Settings, Your records'), '.')),
  ];

  // With tidings: know on the left, act on the right. Without: as before.
  const editions = tidingsToday();
  if (editions.length) {
    return el('div', { class: 'spread post-spread with-tidings' },
      renderTidings(editions),
      el('section', { class: 'spread-right', 'aria-label': 'Letters in the post' }, letters, kept));
  }
  return el('div', { class: 'spread post-spread' },
    el('section', { class: 'spread-left', 'aria-label': 'Letters in the post' }, letters),
    el('section', { class: 'spread-right', 'aria-label': 'Kept today' }, kept));
}

function feedLines(f) {
  const bits = [];
  bits.push(f.added ? `${Cap(words(f.added))} new` : 'Nothing new');
  if (f.ticked) bits.push(`${words(f.ticked)} ticked off`);
  if (f.left) bits.push(`${words(f.left)} finished before you got to ${plural(f.left, 'it', 'them')}`);
  const how = f.source === 'folder' ? `Read from the folder “${f.place}”, ${when(f.readAt)}.`
    : f.source === 'mac' ? `From the folder the Mac app watches, “${f.place}”, ${when(f.readAt)}.`
      : `Brought in by hand ${when(f.readAt)}.`;
  return [
    el('p', {}, `${feedLabel(f)}, written ${when(f.generatedAt)}. ${bits.join(', ')}.`),
    el('p', { class: 'aside' }, how),
  ];
}

/** A word about the folder when it needs you. */
export function folderLine() {
  const name = state.inbox.folder;
  const s = folderStatus();
  if (!name || !s || s === 'ok') return null;
  if (s === 'needs-ok') {
    return el('p', { class: 'aside' }, `Your browser wants your OK before Old Possum reads “${name}” again. `,
      el('button', { class: 'link-btn', type: 'button', onclick: () => readFolder({ ask: true }) }, 'Let it read the folder'));
  }
  if (s === 'missing') return el('p', { class: 'aside' }, `Old Possum can’t find the folder “${name}”. Choose it again in Settings, Your records.`);
  return el('p', { class: 'aside' }, `No task inbox files in “${name}” yet. They end in _possum_inbox.json.`);
}

// ── The note on the timer, before you start ─────────────────────────────────
/** "Five letters came this morning.", "Three letters and the day’s tidings came this morning." or '' */
export function postNoteText(now = Date.now()) {
  const fresh = freshLetters(now);
  const news = tidingsToday();
  if (!fresh.length && !news.length) return '';
  const n = fresh.length;
  const part = (ms) => {
    const h = new Date(ms).getHours();
    return h < 12 ? 'this morning' : h < 17 ? 'this afternoon' : 'this evening';
  };
  if (!n) return `The day’s tidings came ${part(news[news.length - 1].generatedAt)}.`;
  // When the inbox wrote them (a 7am feed read at noon still came this morning).
  const newest = Math.max(...fresh.map((l) => Math.min(l.arrived, state.inbox.feeds[l.feed]?.generatedAt || l.arrived)));
  const what = `${Cap(words(n))} ${plural(n, 'letter', 'letters')}${news.length ? ' and the day’s tidings' : ''}`;
  if (dayKey(new Date(newest)) === dayKey(new Date(now))) return `${what} came ${part(newest)}.`;
  return news.length ? `${what} are waiting in the post.` : `${Cap(words(n))} ${plural(n, 'letter is', 'letters are')} waiting in the post.`;
}

/** A toast for feeds you've just brought in. */
export function reportBrought(results, openPost) {
  if (!results?.length) return;
  const ok = results.filter((r) => !r.error);
  const bad = results.filter((r) => r.error);
  const added = ok.reduce((n, r) => n + r.added, 0);
  const ticked = ok.reduce((n, r) => n + r.ticked.length, 0);
  if (ok.length) {
    const who = ok.length === 1 ? ok[0].label : `${Cap(words(ok.length))} task inboxes`;
    const what = added ? `${words(added)} new ${plural(added, 'letter', 'letters')} in the post` : 'nothing new';
    toast(`${who}: ${what}${ticked ? `, ${words(ticked)} ticked off` : ''}.`, added && openPost ? { action: 'Open the post', onAction: openPost, timeout: 7000 } : { timeout: 5000 });
  }
  for (const r of bad) toast(r.name ? `${r.name}: ${r.error}` : r.error, { timeout: 7000 });
}
