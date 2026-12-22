// The planner: the whole page is one sheet of the book, with your buddy peering
// over its top edge. Pages (ribbon bookmarks): Today, Week (the spread), Columns
// (a column per day, drag tasks between them), Board, Month, Projects, Archive,
// Tally, Hours, Notes and the Post, plus the task editor. Which pages show is
// yours to choose (js/pages.js).
//
// Today, Week and Columns are about the day you planned: dragging there never
// touches a deadline. Month is about deadlines. Red ink is for deadlines only.

import { state, update, on } from '../store.js';
import { $, $$, el, dayKey, cleanText } from '../util.js';
import {
  STATUSES, FOLLOW, REPEATS, projects, projectById, projectName, projectColor, taskById, live, childrenOf,
  sortTasks, filtered, addDays, dueState, dueLabel, dueNote, dayWord, dayOf, unplanned, todayPages,
  addTask, editTask, setStatus, tick, heardBack, waitLonger, removeTask, restoreTasks, addToSession, addProject,
} from '../planner.js';
import { line, paragraphs } from './line.js';
import { renderStats } from './stats.js';
import { renderHours } from './hours-view.js';
import { renderPost } from './post-view.js';
import { pageShown } from '../pages.js';
import { freshLetters } from '../inbox.js';
import { sortNotes } from '../notes-sort.js';
import { sortWithClaude, hasKey, SortError } from '../claude-sort.js';
import { sortOnThisMac, macSort } from '../mac-sort.js';
import { isMac } from '../native.js';
import { toast } from './toast.js';

let weekOffset = 0;
let monthOffset = 0;
let openProject = null;
let archiveQuery = '';
let suggestions = null; // from sorting, until you sort again
let sortedBy = '';       // 'mac', 'claude' or 'here'
let busy = '';           // 'mac' or 'claude' while sorting
let weekDue = false;     // Today: the rest of the week's deadlines, shown or not
let allUnplanned = false; // Week: every unplanned task, or the first few

export function initPlanner({ onFinished } = {}) {
  const root = $('#planner');
  const body = $('#plannerBody');
  const dlg = $('#taskDialog');
  let editingId = null;
  let ownEdit = false; // a change made on the task page itself

  // A page you've tucked away opens as Today instead.
  const tab = () => (pageShown(state.planner.tab) ? state.planner.tab : 'today');
  const setTab = (t) => update('planner', (s) => {
    s.planner.tab = t;
    if (t === 'post') s.inbox.noted = dayKey(); // you've seen the post: no note on the timer today
  });

  // ── Shell ──
  function open(t) {
    if (t) setTab(t);
    root.hidden = false;
    render();
  }
  function close() {
    root.hidden = true;
  }
  $('#closePlanner').addEventListener('click', close);
  $$('[data-ptab]').forEach((b) => b.addEventListener('click', () => { openProject = null; setTab(b.dataset.ptab); }));
  $('#newTask').addEventListener('click', () => {
    const pid = state.planner.project !== 'all' ? state.planner.project : openProject || state.category;
    const t = addTask({ title: 'New task', projectId: pid || '', planned: tab() === 'today' ? dayKey() : '' });
    edit(t.id, { select: true });
  });
  $('#plannerProject').addEventListener('change', (e) => update('planner', (s) => { s.planner.project = e.target.value; }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !root.hidden && !dlg.open) close();
  });

  function renderProjectFilter() {
    const sel = $('#plannerProject');
    sel.replaceChildren(
      el('option', { value: 'all' }, 'All projects'),
      ...projects().map((p) => el('option', { value: p.id }, p.name)),
    );
    sel.value = state.planner.project || 'all';
    if (sel.value !== (state.planner.project || 'all')) sel.value = 'all';
  }

  // Your buddy's head goes behind the sheet; its paws (and the possum's snout)
  // come over the edge in front. Same drawing, lined up exactly.
  const PEEK = {
    possum: { head: 'assets/art/possum-writing.svg', snout: 'assets/art/possum-snout.svg', paw: 'assets/art/possum-paw.svg' },
    cat: { head: 'assets/art/cat-writing.svg', snout: '', paw: 'assets/art/paw.svg' },
  };
  function renderPeek() {
    const beast = PEEK[state.profile.beast] ? state.profile.beast : 'possum';
    if (root.dataset.beast === beast) return;
    root.dataset.beast = beast;
    const art = PEEK[beast];
    $('#peekHead').src = art.head;
    $('#peekSnout').src = art.snout || '';
    $('#peekSnout').hidden = !art.snout;
    for (const img of root.querySelectorAll('.peek-paws img')) img.src = art.paw;
  }

  function render() {
    if (root.hidden) return;
    renderPeek();
    renderProjectFilter();
    $$('[data-ptab]').forEach((b) => {
      b.hidden = !pageShown(b.dataset.ptab);
      b.setAttribute('aria-selected', String(b.dataset.ptab === tab()));
    });
    const waiting = freshLetters().length;
    $('#postBadge').hidden = !waiting;
    $('#postBadge').textContent = waiting;
    $('[data-ptab="post"]').setAttribute('aria-label', waiting ? `Post, ${waiting} waiting` : 'Post');
    $('#plannerProject').hidden = ['projects', 'progress', 'notes', 'hours', 'post'].includes(tab());
    $('#newTask').hidden = tab() === 'post'; // the post is for sorting what came, not adding
    const openSettings = () => { $('#settingsBtn').click(); $('#inboxBox')?.scrollIntoView({ block: 'center' }); };
    const views = { today, week, columns, board, projects: projectsView, calendar, archive, progress, notes, hours: () => renderHours(render), post: () => renderPost({ rerender: render, openSettings }) };
    // Pages without their own heading row get one, under the ribbons.
    const TITLES = { board: 'The board', projects: 'Projects', archive: 'The archive', progress: 'The tally', notes: 'Notes' };
    const page = (views[tab()] || board)();
    const titled = TITLES[tab()] && !(tab() === 'projects' && openProject);
    body.replaceChildren(...(titled ? [el('div', { class: 'nav-row' }, el('h3', { class: 'page-title' }, TITLES[tab()])), page] : [page]));
  }

  // ── Bits ──
  function finish(id, done) {
    const titles = tick(id, done);
    if (titles.length) onFinished?.(titles);
  }

  function checkbox(t) {
    return el('input', {
      type: 'checkbox', class: 'check', checked: t.status === 'done', 'aria-label': `Done: ${t.title}`,
      onclick: (e) => e.stopPropagation(),
      onchange: (e) => finish(t.id, e.target.checked),
    });
  }

  // A project's initial, inked in its colour, like the initials in the canvas.
  function initial(t) {
    if (!t.projectId) return null;
    const name = projectName(t.projectId);
    return el('span', { class: 'p-initial', style: { background: projectColor(t.projectId) }, title: name, 'aria-label': name }, (name[0] || '?').toUpperCase());
  }
  const blankInitial = () => el('span', { class: 'p-initial blank-initial', 'aria-hidden': 'true' });

  const Cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  const waitingText = (t) => (t.waitingOn ? `waiting on ${t.waitingOn}` : 'waiting');
  // Red for today or past, ochre for tomorrow. Only deadlines are coloured.
  const tone = (t) => (!dueState(t) ? '' : t.due <= dayKey() ? 'late' : 'soon');
  const steps = (t) => {
    const kids = childrenOf(t.id);
    return kids.length ? `${kids.filter((k) => k.status === 'done').length} of ${kids.length} ${kids.length === 1 ? 'step' : 'steps'}` : '';
  };

  // Pick a task up by any of its lines or cards, to drop on a day, a column or the pig.
  function draggable(node, t) {
    node.draggable = true;
    node.dataset.id = t.id;
    node.addEventListener('dragstart', (e) => {
      node.classList.add('dragging');
      root.classList.add('dragging');
      e.dataTransfer.setData('text/plain', t.id);
      e.dataTransfer.effectAllowed = 'move';
    });
    node.addEventListener('dragend', () => { node.classList.remove('dragging'); root.classList.remove('dragging'); });
    return node;
  }
  function opensTask(node, t) {
    node.addEventListener('click', () => edit(t.id));
    node.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === node) edit(t.id); });
    return draggable(node, t);
  }

  // A card says only when, or who it's waiting on. The rest is on the task page.
  function cardNote(t, day) {
    if (t.status === 'done') return '';
    const when = t.status === 'waiting'
      ? [t.waitingOn, t.checkBack && `check back ${dayWord(t.checkBack)}`]
      : [day && t.planned && (t.planned < dayKey() ? `planned ${dayWord(t.planned)}` : dayWord(t.planned))];
    return Cap([...when, dueNote(t), steps(t)].filter(Boolean).join(', '));
  }
  function card(t, { day = true } = {}) {
    const late = t.status !== 'done' && t.due && t.due < dayKey();
    const note = cardNote(t, day);
    return opensTask(el('div', { class: `card${t.status === 'done' ? ' is-done' : ''}${late ? ' is-late' : ''}`, tabindex: '0', role: 'button', 'aria-label': t.title },
      el('div', { class: 't' }, checkbox(t), initial(t), el('span', {}, t.title)),
      note ? el('p', { class: 'why' }, note) : null), t);
  }

  // Change something about a task that takes it off this page, with a way back.
  function change(t, patch, said) {
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, t[k]]));
    editTask(t.id, patch);
    toast(`${t.title}: ${said}`, { action: 'Undo', onAction: () => editTask(t.id, before), timeout: 4500 });
  }

  // The things you can do from a line. `Another day` turns into a date to fill in.
  const link = (label, onclick) => el('button', { class: 'link-btn', type: 'button', onclick }, label);
  function anotherDay(t) {
    const input = el('input', {
      type: 'date', class: 'blank', min: dayKey(), value: t.planned, hidden: true, 'aria-label': `Plan ${t.title} for`,
      onchange: () => { if (input.value && input.validity.valid) change(t, { planned: input.value }, `planned for ${dayWord(input.value)}.`); },
    });
    const button = link('Another day', () => {
      button.hidden = true;
      input.hidden = false;
      input.focus();
      try { input.showPicker(); } catch { /* typing works too */ }
    });
    return el('span', { class: 'another-day' }, button, input);
  }
  const acts = {
    session: (t) => (t.status === 'done' || state.session.taskIds.includes(t.id) ? null
      : el('button', { class: 'btn btn-soft', type: 'button', onclick: () => { addToSession(t.id); toast(`Added to this session: ${t.title}`, { timeout: 2200 }); } }, 'Add to session')),
    today: (t) => link('Add to today', () => editTask(t.id, { planned: dayKey() })),
    waiting: (t) => link('Waiting', () => moveTo(t.id, 'waiting')),
    anotherDay,
    noDate: (t) => link('No date', () => change(t, { planned: '' }, 'no planned day.')),
    heardBack: (t) => link('Heard back', () => heardBack(t.id)),
    notYet: (t) => link('Not yet', () => {
      const before = t.checkBack;
      waitLonger(t.id);
      toast(`${t.title}: check back ${dayWord(t.checkBack)}.`, { action: 'Undo', onAction: () => editTask(t.id, { checkBack: before }), timeout: 4500 });
    }),
    edit: (t) => link('Edit', () => edit(t.id)),
  };

  // Under a line: the notes, then anything else worth knowing, then what you can do.
  function details(t, names) {
    const parent = t.parentId && taskById(t.parentId);
    const facts = [
      steps(t),
      parent && `part of ${parent.title}`,
      t.repeat && REPEATS[t.repeat].toLowerCase(),
      t.remindAt && t.status !== 'done' && `reminder ${dayWord(t.remindAt.slice(0, 10))} at ${t.remindAt.slice(11, 16)}`,
      ...t.tags.filter((x) => x !== FOLLOW).map((x) => `#${x}`),
    ].filter(Boolean);
    return [
      ...paragraphs(t.notes),
      facts.length ? el('p', { class: 'facts' }, Cap(facts.join(', '))) : null,
      el('div', { class: 'acts' }, names.map((n) => acts[n](t))),
    ];
  }
  function taskLine(t, { check = true, quick = [], more = ['edit'], note = dueNote(t) } = {}) {
    const l = line({
      key: t.id, title: t.title, done: t.status === 'done',
      lead: [check ? checkbox(t) : null, initial(t) || blankInitial()],
      note, tone: tone(t),
      quick: quick.map((n) => acts[n](t)),
      more: details(t, more),
    });
    return draggable(l, t);
  }

  function dropZone(node, onDrop) {
    node.addEventListener('dragover', (e) => { e.preventDefault(); node.classList.add('drop'); });
    node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('drop'); });
    node.addEventListener('drop', (e) => {
      e.preventDefault();
      node.classList.remove('drop');
      const id = e.dataTransfer.getData('text/plain');
      if (id) onDrop(id);
    });
    return node;
  }

  function addLine(placeholder, fields) {
    const input = el('input', { type: 'text', maxlength: '120', placeholder, 'aria-label': placeholder });
    const form = el('form', { class: 'add-line', autocomplete: 'off' }, input);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = cleanText(input.value, 120);
      if (!title) return;
      addTask({ title, ...fields() });
      input.value = '';
      requestAnimationFrame(() => body.querySelector(`input[placeholder="${placeholder}"]`)?.focus());
    });
    return form;
  }

  const group = (title, lines) => (lines.length ? [el('h4', { class: 'group' }, title), ...lines] : []);
  const projectFields = () => (state.planner.project && state.planner.project !== 'all' ? { projectId: state.planner.project } : {});

  // ── Views ──
  // Today: what you planned on the left. On the right, what hasn't got a day and
  // might need one: deadlines, people to check back with, and what's left over.
  function today() {
    const k = dayKey();
    const p = todayPages(filtered(), k);
    const left = p.planned.map((t) => taskLine(t, {
      note: t.status === 'waiting' ? [waitingText(t), dueNote(t)].filter(Boolean).join(', ') : dueNote(t),
      more: t.status === 'done' ? ['edit'] : t.status === 'waiting' ? ['heardBack', 'anotherDay', 'edit'] : ['session', 'waiting', 'anotherDay', 'edit'],
    }));
    const due = (t) => (t.status === 'waiting'
      ? taskLine(t, { check: false, quick: ['heardBack'], more: ['edit'], note: `${waitingText(t)}, ${dueNote(t)}` })
      : taskLine(t, { check: false, quick: ['today'], more: ['anotherDay', 'waiting', 'edit'], note: t.planned > k ? `${dueNote(t)}, planned ${dayWord(t.planned)}` : dueNote(t) }));
    const back = (t) => taskLine(t, { check: false, quick: ['heardBack'], more: ['notYet', 'edit'], note: [waitingText(t), dueNote(t)].filter(Boolean).join(', ') });
    const earlier = (t) => taskLine(t, { check: false, quick: ['today'], more: ['anotherDay', 'noDate', 'waiting', 'edit'] });
    const allYesterday = p.earlier.every((t) => t.planned === addDays(k, -1));
    const right = [
      ...group('Due', p.due.map(due)),
      ...group('Check back', p.back.map(back)),
      ...group(allYesterday ? 'From yesterday' : 'From earlier', p.earlier.map(earlier)),
      ...group('Doing', p.doing.map(earlier)),
      ...(weekDue ? group('Due this week', p.week.map(due)) : []),
    ];
    return el('div', { class: 'spread today-spread' },
      dropZone(el('section', { class: 'spread-left', 'aria-label': 'Planned for today' },
        el('div', { class: 'nav-row' }, el('h3', {}, new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }))),
        ...(left.length ? group('Planned', left) : [el('p', { class: 'empty' }, 'Nothing planned yet.')]),
        addLine('Add a task', () => ({ planned: k, ...projectFields() }))), (id) => editTask(id, { planned: k })),
      el('section', { class: 'spread-right', 'aria-label': 'Unplanned' },
        el('h3', {}, 'Unplanned'),
        ...(right.length ? right : [el('p', { class: 'empty' }, 'Nothing due or left over.')]),
        p.week.length ? el('p', { class: 'aside' }, link(weekDue ? 'Show less' : `${p.week.length} ${right.length ? 'more ' : ''}due this week`, () => { weekDue = !weekDue; render(); })) : null));
  }

  function startOfWeek(offset) {
    const d = new Date();
    const dow = (d.getDay() + 6) % 7; // Monday = 0
    d.setDate(d.getDate() - dow + offset * 7);
    return dayKey(d);
  }
  const weekDays = () => Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(weekOffset), i));
  const fmtDay = (d, opts) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, opts);
  // "Monday 16" / "Mon 16", the same in every locale's order.
  const dayLong = (d) => `${fmtDay(d, { weekday: 'long' })} ${Number(d.slice(8, 10))}`;
  const dayShort = (d) => `${fmtDay(d, { weekday: 'short' })} ${Number(d.slice(8, 10))}`;
  const setWeekend = (open) => update('planner', (s) => { s.planner.weekend = open; });

  // "16 to 22 November", with the red initial, between the arrows.
  function weekNav(days) {
    // "16 to 22 November", or "30 November to 6 December" across a month's end.
    const num = (d) => Number(d.slice(8, 10));
    const month = (d) => fmtDay(d, { month: 'long' });
    const label = month(days[0]) === month(days[6])
      ? `${num(days[0])} to ${num(days[6])} ${month(days[6])}`
      : `${num(days[0])} ${month(days[0])} to ${num(days[6])} ${month(days[6])}`;
    return el('div', { class: 'nav-row' },
      el('button', { class: 'round', type: 'button', 'aria-label': 'Previous week', onclick: () => { weekOffset -= 1; render(); } }, '‹'),
      el('h3', { class: 'page-title' }, label),
      el('button', { class: 'round', type: 'button', 'aria-label': 'Next week', onclick: () => { weekOffset += 1; render(); } }, '›'),
      weekOffset ? el('button', { class: 'link-btn', type: 'button', onclick: () => { weekOffset = 0; render(); } }, 'Back to this week') : null);
  }

  // A deadline, on the day it falls: said on the day unless that's when it's planned.
  const fallsOn = (list, d) => sortTasks(list.filter((t) => t.due === d && t.status !== 'done' && t.planned !== d));
  function fallsDue(t) {
    const plan = t.status === 'waiting' ? waitingText(t) : t.planned ? `planned ${dayWord(t.planned)}` : 'unplanned';
    return opensTask(el('span', { class: 'falls-due', tabindex: '0', role: 'button' }, t.due < dayKey() ? 'Was due: ' : 'Due: ', el('b', {}, t.title), `, ${plan}`), t);
  }
  // The open ones first, then what's finished.
  const plannedOn = (list, d) => sortTasks(list.filter((t) => dayOf(t) === d)).sort((a, b) => (a.status === 'done') - (b.status === 'done'));
  const dayCount = (list, days) => {
    const n = days.flatMap((d) => plannedOn(list, d)).length;
    const due = days.flatMap((d) => fallsOn(list, d)).length;
    return [n || !due ? countLine(n) : '', due ? `${due} due` : ''].filter(Boolean).join(', ');
  };

  function entry(t) {
    return opensTask(el('span', { class: `entry${t.status === 'done' ? ' is-done' : ''}`, tabindex: '0', role: 'button' },
      checkbox(t), initial(t), el('span', { class: 'title' }, t.title),
      dueNote(t) ? el('span', { class: `due-note ${tone(t)}` }, dueNote(t)) : null), t);
  }

  // Week: the spread. Days down the left page, notes for the week on the right.
  function week() {
    const days = weekDays();
    const all = filtered();
    const k = dayKey();
    const dayRow = (d) => dropZone(el('div', { class: `spread-row${d === k ? ' today' : ''}`, role: 'group', 'aria-label': dayLong(d) },
      el('p', { class: 'date' }, el('span', { class: 'num' }, fmtDay(d, { day: 'numeric' })), ' ', el('span', { class: 'wd' }, fmtDay(d, { weekday: 'short' }).toUpperCase())),
      el('div', { class: 'entries' }, ...fallsOn(all, d).map(fallsDue), ...plannedOn(all, d).map(entry),
        addLine(`Add to ${fmtDay(d, { weekday: 'long' })}`, () => ({ planned: d, ...projectFields() })))), (id) => editTask(id, { planned: d }));
    const weekend = state.planner.weekend
      ? [dayRow(days[5]), dayRow(days[6]), el('button', { class: 'link-btn fold-weekend', type: 'button', onclick: () => setWeekend(false) }, 'Close the weekend')]
      : [dropZone(el('button', { class: 'weekend-fold', type: 'button', onclick: () => setWeekend(true), 'aria-label': `Show ${dayLong(days[5])} and ${dayLong(days[6])}` },
          el('span', { class: 'num' }, `${fmtDay(days[5], { day: 'numeric' })}, ${fmtDay(days[6], { day: 'numeric' })}`), el('span', {}, 'Weekend'),
          el('span', { class: 'count' }, dayCount(all, [days[5], days[6]]))), (id) => { editTask(id, { planned: days[5] }); setWeekend(true); })];
    const notesKey = days[0];
    const notesBox = el('textarea', { class: 'grid-paper', rows: '10', 'aria-label': 'Notes for the week' });
    notesBox.value = state.planner.weekNotes?.[notesKey] || '';
    notesBox.addEventListener('input', () => update('weekNotes', (s) => { s.planner.weekNotes = { ...(s.planner.weekNotes || {}), [notesKey]: notesBox.value }; }));
    // Already on the left page if it's due this week.
    const loose = sortTasks(all.filter((t) => unplanned(t) && !days.includes(t.due))).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    const shown = allUnplanned ? loose : loose.slice(0, 8);
    return el('div', { class: 'spread' },
      el('section', { class: 'spread-left', 'aria-label': 'The week' }, weekNav(days), ...days.slice(0, 5).map(dayRow), ...weekend),
      el('section', { class: 'spread-right', 'aria-label': 'Notes for the week' },
        el('h3', {}, 'Notes for the week'), notesBox,
        loose.length ? dropZone(el('div', { class: 'loose', role: 'group', 'aria-label': 'Unplanned' },
          el('h3', {}, 'Unplanned'), ...shown.map(entry),
          loose.length > 8 ? el('p', { class: 'aside' }, link(allUnplanned ? 'Show less' : `${loose.length - 8} more`, () => { allUnplanned = !allUnplanned; render(); })) : null),
        (id) => editTask(id, { planned: '' })) : null));
  }

  const countLine = (n) => (n === 1 ? '1 task' : `${n} tasks`);

  // Columns: a column per day; drag a task to another day. Unplanned comes first,
  // today has the gold frame, and the weekend folds away until you need it.
  function columns() {
    const days = weekDays();
    const all = filtered();
    const k = dayKey();
    const col = (d) => {
      const list = plannedOn(all, d);
      const open = list.filter((t) => t.status !== 'done');
      const past = d < k;
      const foot = !list.length ? '' : past && open.length ? `${open.length} still to do` : !open.length ? 'All done' : countLine(open.length);
      return dropZone(el('section', { class: `day-col${d === k ? ' today' : ''}${past ? ' past' : ''}`, 'aria-label': `${dayLong(d)}, ${dayCount(all, [d])}` },
        el('header', {}, el('span', { class: 'num' }, fmtDay(d, { day: 'numeric' })), el('span', { class: 'wd' }, fmtDay(d, { weekday: 'short' }).toUpperCase())),
        ...fallsOn(all, d).map(fallsDue),
        ...list.map((t) => card(t, { day: false })),
        addLine(`Add to ${dayShort(d)}`, () => ({ planned: d, ...projectFields() })),
        foot ? el('p', { class: 'col-foot' }, foot) : null), (id) => editTask(id, { planned: d }));
    };
    const loose = sortTasks(all.filter(unplanned)).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    const noDay = dropZone(el('section', { class: 'day-col nodate', 'aria-label': `Unplanned, ${countLine(loose.length)}` },
      el('header', {}, el('span', { class: 'wd red' }, 'UNPLANNED'), el('span', { class: 'num small' }, String(loose.length))),
      ...loose.map((t) => card(t, { day: false })),
      addLine('Add a task', () => projectFields())), (id) => editTask(id, { planned: '' }));
    const weekendDays = [days[5], days[6]];
    const weekend = state.planner.weekend
      ? [col(days[5]), col(days[6]), el('button', { class: 'weekend-strip open', type: 'button', onclick: () => setWeekend(false) }, el('span', { class: 'vertical' }, 'Close the weekend'))]
      : [dropZone(el('button', { class: 'weekend-strip', type: 'button', onclick: () => setWeekend(true), 'aria-label': `Show the weekend, ${dayCount(all, weekendDays)}` },
          el('span', { class: 'num' }, fmtDay(days[5], { day: 'numeric' })), el('span', { class: 'num' }, fmtDay(days[6], { day: 'numeric' })),
          el('span', { class: 'vertical' }, 'Weekend'), el('span', { class: 'count' }, dayCount(all, weekendDays))),
        (id) => { editTask(id, { planned: days[5] }); setWeekend(true); })];
    return el('div', { class: 'columns-page' },
      weekNav(days),
      el('div', { class: 'day-cols' }, noDay, ...days.slice(0, 5).map(col), ...weekend));
  }

  function boardFor(list, fields) {
    return el('div', { class: 'cols' },
      ...Object.entries(STATUSES).map(([status, title]) => {
        const items = sortTasks(list.filter((t) => t.status === status));
        return dropZone(el('div', { class: 'col' },
          el('h3', {}, title, el('span', {}, items.length || '')),
          ...items.map((t) => card(t)),
          status === 'todo' ? addLine('Add a task', fields) : null), (id) => moveTo(id, status));
      }));
  }

  // Waiting asks who, with a day to check back already filled in.
  function moveTo(id, status) {
    const was = taskById(id)?.status;
    const titles = setStatus(id, status);
    if (titles.length) onFinished?.(titles);
    if (status === 'waiting' && was !== 'waiting') edit(id, { focus: '.waiting-on input' });
  }

  function board() {
    return boardFor(filtered(), projectFields);
  }

  function projectsView() {
    if (openProject && projectById(openProject)) return projectPage(projectById(openProject));
    openProject = null;
    const all = live();
    return el('div', { class: 'proj-grid' },
      ...projects().map((p) => {
        const mine = all.filter((t) => t.projectId === p.id);
        const open = mine.filter((t) => t.status !== 'done');
        const next = open.filter((t) => t.due).sort((a, b) => a.due.localeCompare(b.due))[0];
        return el('button', { class: 'proj-card', type: 'button', onclick: () => { openProject = p.id; render(); } },
          el('div', { class: 'n' }, el('span', { class: 'swatch', style: { background: p.color } }), p.name),
          el('div', { class: 's' }, `${open.length} open, ${mine.length - open.length} done`),
          el('div', { class: 's' }, next ? `${next.title}, ${dueNote(next)}` : 'No deadlines'));
      }),
      el('button', { class: 'proj-card', type: 'button', onclick: () => { const p = addProject('New project'); openProject = p.id; render(); } },
        el('div', { class: 'n' }, '+ New project')));
  }

  function projectPage(p) {
    const mine = live().filter((t) => t.projectId === p.id);
    const deadlines = mine.filter((t) => t.due && t.status !== 'done').sort((a, b) => a.due.localeCompare(b.due)).slice(0, 8);
    const name = el('input', { type: 'text', value: p.name, maxlength: '30', 'aria-label': 'Project name', style: { fontSize: '20px', fontWeight: '600', maxWidth: '360px' } });
    name.addEventListener('change', () => update('categories', (s) => { const x = s.categories.find((c) => c.id === p.id); if (x) x.name = cleanText(name.value, 30) || 'Untitled'; }));
    const color = el('input', { type: 'color', value: p.color, 'aria-label': 'Project colour' });
    color.addEventListener('change', () => update('categories', (s) => { const x = s.categories.find((c) => c.id === p.id); if (x) x.color = color.value; }));
    const notes = el('textarea', { rows: '8', placeholder: 'Notes and links', 'aria-label': 'Project notes' });
    notes.value = p.notes || '';
    notes.addEventListener('input', () => update('projectNotes', (s) => { const x = s.categories.find((c) => c.id === p.id); if (x) x.notes = notes.value; }));
    return el('div', {},
      el('div', { class: 'nav-row' },
        el('button', { class: 'link-btn', type: 'button', onclick: () => { openProject = null; render(); } }, 'All projects'),
        color, name),
      el('div', { class: 'proj-page' },
        boardFor(mine, () => ({ projectId: p.id })),
        el('div', { class: 'proj-side' },
          el('div', { class: 'panel' }, el('h2', {}, 'Deadlines'),
            deadlines.length ? el('div', {}, ...deadlines.map((t) => taskLine(t, { check: false }))) : el('p', { class: 'empty' }, 'No deadlines.')),
          el('div', { class: 'panel' }, el('h2', {}, 'Notes'), notes))));
  }

  function calendar() {
    const base = new Date();
    base.setDate(1);
    base.setMonth(base.getMonth() + monthOffset);
    const month = base.getMonth();
    const start = new Date(base);
    start.setDate(1 - ((base.getDay() + 6) % 7));
    const k = dayKey();
    const all = filtered();
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = dayKey(d);
      const items = all.filter((t) => t.due === key || (t.remindAt && t.remindAt.slice(0, 10) === key && t.due !== key));
      cells.push(el('div', { class: `day${d.getMonth() !== month ? ' other' : ''}${key === k ? ' today' : ''}` },
        el('b', {}, d.getDate()),
        ...items.slice(0, 4).map((t) => el('span', {
          class: 'item', style: { background: t.projectId ? projectColor(t.projectId) : undefined, textDecoration: t.status === 'done' ? 'line-through' : '' },
          onclick: () => edit(t.id), title: t.title,
        }, t.due === key ? t.title : `Reminder: ${t.title}`)),
        items.length > 4 ? el('span', { class: 'hint' }, `+${items.length - 4} more`) : null));
    }
    const dows = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }));
    return el('div', {},
      el('div', { class: 'nav-row' },
        el('button', { class: 'round', type: 'button', 'aria-label': 'Previous month', onclick: () => { monthOffset -= 1; render(); } }, '‹'),
        el('h3', {}, base.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
        el('button', { class: 'round', type: 'button', 'aria-label': 'Next month', onclick: () => { monthOffset += 1; render(); } }, '›'),
        monthOffset ? el('button', { class: 'link-btn', type: 'button', onclick: () => { monthOffset = 0; render(); } }, 'This month') : null),
      el('div', { class: 'cal' }, ...dows.map((d) => el('div', { class: 'dow' }, d)), ...cells));
  }

  function archive() {
    const q = archiveQuery.toLowerCase();
    const list = state.tasks
      .filter((t) => t.archived && (!q || t.title.toLowerCase().includes(q)))
      .filter((t) => state.planner.project === 'all' || t.projectId === state.planner.project)
      .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    const search = el('input', { type: 'text', value: archiveQuery, placeholder: 'Search finished tasks', 'aria-label': 'Search the archive', style: { maxWidth: '340px' } });
    search.addEventListener('input', () => {
      archiveQuery = search.value;
      render();
      requestAnimationFrame(() => { const s = body.querySelector('input'); s?.focus(); s?.setSelectionRange(s.value.length, s.value.length); });
    });
    return el('div', { class: 'list' },
      el('p', { class: 'hint', style: { marginTop: 0 } }, `Finished tasks move here after ${state.planner.archiveAfter || 7} days.`),
      search,
      ...(list.length ? list.map((t) => line({
        key: t.id, title: t.title, done: true, lead: [initial(t) || blankInitial()],
        note: t.doneAt ? new Date(t.doneAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '',
        quick: [link('Restore', () => editTask(t.id, { archived: false }))],
        more: paragraphs(t.notes),
      })) : [el('p', { class: 'empty' }, q ? 'Nothing matches.' : 'Nothing here yet.')]));
  }

  function progress() {
    const box = el('div', { class: 'panel', style: { maxWidth: '520px' } });
    renderStats(box);
    return box;
  }

  // Notes: write anything, then sort it into suggested tasks
  // (dates and projects picked up from the words). Stray thoughts stay on the page.
  // What you fed the pig during a session lands here too, once it's over.
  function notes() {
    const ta = el('textarea', { class: 'ruled notes-page', rows: '14', placeholder: 'Tasks, dates, half-thoughts', 'aria-label': 'Your notes' });
    ta.value = state.notes;
    ta.addEventListener('input', () => update('notes', (s) => { s.notes = ta.value; }));
    const sort = () => {
      suggestions = sortNotes(state.notes, projects());
      sortedBy = 'here';
      if (!suggestions.length) toast('Nothing to sort yet.', { timeout: 3000 });
      render();
    };
    // Sorting with AI: Apple Intelligence on this Mac (Mac app), or Claude (your key).
    const runSort = async (kind) => {
      if (!state.notes.trim()) return toast('Nothing to sort yet.', { timeout: 3000 });
      busy = kind;
      render();
      try {
        suggestions = kind === 'mac' ? await sortOnThisMac(state.notes, projects()) : await sortWithClaude(state.notes, projects());
        sortedBy = kind;
        if (!suggestions.length) toast('No tasks found in these notes.', { timeout: 3000 });
      } catch (err) {
        toast(err instanceof SortError ? err.message : 'Couldn’t sort these notes.', { timeout: 6000 });
      } finally {
        busy = '';
        render();
      }
    };
    const mac = macSort();
    const claude = hasKey();
    const buttons = [];
    if (mac.available) buttons.push(el('button', { class: 'btn btn-main', type: 'button', onclick: () => runSort('mac'), disabled: !!busy }, busy === 'mac' ? 'Sorting on this Mac…' : 'Sort on this Mac'));
    if (claude) buttons.push(el('button', { class: `btn ${buttons.length ? 'btn-soft' : 'btn-main'}`, type: 'button', onclick: () => runSort('claude'), disabled: !!busy }, busy === 'claude' ? 'Claude is reading…' : 'Sort with Claude'));
    buttons.push(el('button', { class: `btn ${buttons.length ? 'btn-quiet' : 'btn-main'}`, type: 'button', onclick: sort, disabled: !!busy }, buttons.length ? 'Sort with simple rules' : suggestions ? 'Sort them again' : 'Sort them into tasks'));
    const hints = [];
    if (mac.available) hints.push('Sorting on this Mac uses Apple Intelligence. Notes stay on this computer.');
    else if (isMac && mac.reason) hints.push(mac.reason);
    if (claude) hints.push('Sorting with Claude sends these notes to Anthropic.');
    if (!mac.available && !claude) hints.push('Sorted in this browser. Sorting with Claude needs an Anthropic API key, in Settings.');
    const left = el('section', { class: 'spread-left', 'aria-label': 'Your notes' },
      el('p', { class: 'aside', style: { marginTop: 0 } }, 'Each line becomes a suggested task, with a date and project if it names one.'),
      ta,
      el('div', { class: 'row' }, ...buttons),
      ...hints.map((h) => el('p', { class: 'hint' }, h)),
      !mac.available && !claude ? el('button', { class: 'link-btn', type: 'button', onclick: () => $('#settingsBtn').click() }, 'Open Settings') : null);

    const defaultProject = state.planner.project !== 'all' ? state.planner.project : '';
    const add = (x) => { addTask({ title: x.title, due: x.due, projectId: x.projectId || defaultProject }); x.done = 'added'; };
    const open = (suggestions || []).filter((x) => !x.done);
    const row = (x) => {
      const isTask = x.kind === 'task';
      const meta = [x.due ? dueLabel(x.due) : '', x.projectId ? projectName(x.projectId) : ''].filter(Boolean);
      return el('div', { class: `suggestion ${x.kind}` },
        isTask ? (x.projectId ? initial({ projectId: x.projectId }) : el('span', { class: 'p-initial blank-initial', 'aria-hidden': 'true' })) : el('span', { class: 'thought-mark', 'aria-hidden': 'true' }, '~'),
        el('div', { class: 'what' },
          el('p', { class: 'title' }, x.title),
          isTask ? (meta.length ? el('p', { class: 'meta-line' }, meta.join(', ')) : null) : el('p', { class: 'meta-line' }, 'Stray thought')),
        el('div', { class: 'acts' },
          isTask
            ? el('button', { class: 'btn btn-soft', type: 'button', onclick: () => { add(x); render(); } }, 'Add')
            : el('button', { class: 'btn btn-soft', type: 'button', onclick: () => { add(x); render(); } }, 'Make it a task'),
          el('button', { class: 'link-btn', type: 'button', onclick: () => { x.done = 'skipped'; render(); } }, 'Skip')));
    };
    const tasksLeft = open.filter((x) => x.kind === 'task');
    const right = el('section', { class: 'spread-right', 'aria-label': 'Suggested tasks' },
      el('h3', {}, 'Suggested tasks'),
      suggestions ? el('p', { class: 'aside', style: { margin: '-4px 0 6px' } }, { mac: 'Sorted on this Mac by Apple Intelligence.', claude: 'Sorted by Claude.' }[sortedBy] || 'Sorted with simple rules.') : null,
      !suggestions
        ? el('p', { class: 'empty' }, 'Nothing sorted yet.')
        : open.length
          ? el('div', { class: 'suggestions' }, ...open.map(row),
              tasksLeft.length > 1 ? el('div', { class: 'row' }, el('button', { class: 'btn btn-main', type: 'button', onclick: () => { tasksLeft.forEach(add); toast(`Added ${tasksLeft.length} tasks to your planner.`, { timeout: 2500 }); render(); } }, `Add all ${tasksLeft.length} tasks`)) : null)
          : el('div', {},
              el('p', { class: 'empty' }, `${suggestions.filter((x) => x.done === 'added').length} added to your planner.`),
              el('button', { class: 'btn btn-soft', type: 'button', onclick: () => { update('notes', (s) => { s.notes = ''; }); suggestions = null; render(); } }, 'Clear the page')));
    return el('div', { class: 'spread notes-spread' }, left, right);
  }

  // ── Task editor ──
  function descendants(id) {
    const out = new Set();
    const walk = (pid) => live().filter((t) => t.parentId === pid).forEach((t) => { out.add(t.id); walk(t.id); });
    walk(id);
    return out;
  }

  function edit(id, { select = false, focus = '' } = {}) {
    editingId = id;
    fillEditor();
    if (!dlg.open) dlg.showModal();
    if (select) { const i = $('#taskForm .title-input'); i?.focus(); i?.select(); }
    if (focus) $('#taskForm').querySelector(focus)?.focus();
  }

  // The four statuses as words, the chosen one ringed (as with the kinds of time).
  function statusWords(t) {
    const names = Object.keys(STATUSES);
    const choose = (status, by = '') => {
      const was = t.status;
      const titles = setStatus(t.id, status); // redraws the page
      if (titles.length) onFinished?.(titles);
      if (status === 'waiting' && was !== 'waiting' && !by) $('#taskForm .waiting-on input')?.focus();
      else $('#taskForm .mode[aria-checked="true"]')?.focus();
    };
    return el('div', { class: 'ringed', role: 'radiogroup', 'aria-label': 'Status' }, names.map((v, i) => el('button', {
      class: 'mode', type: 'button', role: 'radio', 'aria-checked': String(v === t.status), tabindex: v === t.status ? '0' : '-1',
      onclick: () => choose(v),
      onkeydown: (e) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        choose(names[(i + by + names.length) % names.length], 'keys');
      },
    }, STATUSES[v])));
  }

  function fillEditor() {
    const t = taskById(editingId);
    const box = $('#taskForm');
    if (!t) { if (dlg.open) dlg.close(); return; }
    // What you type here is already on the page, so it isn't drawn again under your hands.
    const set = (patch) => { ownEdit = true; editTask(t.id, patch); ownEdit = false; };
    const field = (label, control) => el('label', { class: 'field' }, el('span', {}, label), control);

    const title = el('input', { type: 'text', class: 'title-input', value: t.title, maxlength: '120', 'aria-label': 'Task title' });
    title.addEventListener('change', () => set({ title: cleanText(title.value, 120) || 'Untitled' }));

    const proj = el('select', {}, el('option', { value: '' }, 'No project'), ...projects().map((p) => el('option', { value: p.id, selected: p.id === t.projectId }, p.name)));
    proj.addEventListener('change', () => set({ projectId: proj.value }));

    // Two dates: the day you mean to do it, and the day it has to be done by.
    const planned = el('input', { type: 'date', value: t.planned });
    const due = el('input', { type: 'date', value: t.due });
    const after = el('p', { class: 'note-after' }, el('span', { 'aria-hidden': 'true' }, '☞'), 'After the due date');
    const checkAfter = () => { after.hidden = !(t.planned && t.due && t.planned > t.due); };
    planned.addEventListener('change', () => { set({ planned: planned.value }); checkAfter(); });
    due.addEventListener('change', () => { set({ due: due.value }); checkAfter(); });
    checkAfter();

    let waiting = null;
    if (t.status === 'waiting') {
      const who = el('input', { type: 'text', class: 'blank', value: t.waitingOn, maxlength: '60', 'aria-label': 'Who or what it’s waiting on' });
      who.addEventListener('change', () => set({ waitingOn: cleanText(who.value, 60) }));
      const back = el('input', { type: 'date', class: 'blank', value: t.checkBack, 'aria-label': 'Check back on' });
      back.addEventListener('change', () => set({ checkBack: back.value }));
      waiting = el('div', { class: 'waiting-on' }, el('label', {}, 'Waiting on ', who), el('label', {}, 'Check back ', back));
    }

    const remind = el('input', { type: 'datetime-local', value: t.remindAt });
    remind.addEventListener('change', () => set({ remindAt: remind.value }));
    const repeat = el('select', {}, ...Object.entries(REPEATS).map(([v, l]) => el('option', { value: v, selected: v === t.repeat }, l)));
    repeat.addEventListener('change', () => set({ repeat: repeat.value }));

    const blocked = descendants(t.id);
    const parent = el('select', {}, el('option', { value: '' }, 'Nothing'),
      ...sortTasks(live().filter((x) => x.id !== t.id && !blocked.has(x.id) && x.status !== 'done')).map((x) => el('option', { value: x.id, selected: x.id === t.parentId }, x.title)));
    parent.addEventListener('change', () => { set({ parentId: parent.value }); parent.value = t.parentId; });

    const tags = el('input', { type: 'text', value: t.tags.filter((x) => x !== FOLLOW).join(', '), placeholder: 'email, errands' });
    tags.addEventListener('change', () => {
      const list = tags.value.split(',').map((x) => cleanText(x, 24).replace(/^#/, '').toLowerCase()).filter(Boolean);
      set({ tags: [...new Set([...list, ...(t.tags.includes(FOLLOW) ? [FOLLOW] : [])])] });
    });
    // Only on older tasks that already had one; new ones use Waiting.
    let followUp = null;
    if (t.tags.includes(FOLLOW)) {
      const follow = el('input', { type: 'checkbox', checked: true });
      const followOn = el('input', { type: 'date', value: t.followUpOn, style: { width: 'auto' }, 'aria-label': 'Follow up on' });
      follow.addEventListener('change', () => set({ tags: follow.checked ? [...new Set([...t.tags, FOLLOW])] : t.tags.filter((x) => x !== FOLLOW) }));
      followOn.addEventListener('change', () => set({ followUpOn: followOn.value }));
      followUp = el('label', { class: 'switch' }, follow, el('span', { class: 'track', 'aria-hidden': 'true' }), el('span', {}, 'Add a follow-up when done'), followOn);
    }

    const notes = el('textarea', { rows: '3', placeholder: 'Details, links…' });
    notes.value = t.notes || '';
    notes.addEventListener('change', () => set({ notes: notes.value }));

    const kids = el('div', { class: 'kids' },
      ...sortTasks(childrenOf(t.id)).map((k) => el('div', { class: 'kid' },
        el('input', { type: 'checkbox', class: 'check', checked: k.status === 'done', 'aria-label': `Done: ${k.title}`, onchange: (e) => finish(k.id, e.target.checked) }),
        el('span', { style: { flex: '1', textDecoration: k.status === 'done' ? 'line-through' : '' } }, k.title),
        el('button', { class: 'link-btn', type: 'button', onclick: () => edit(k.id) }, 'Open'))));
    const addKid = el('input', { type: 'text', maxlength: '120', placeholder: 'Add a step', 'aria-label': 'Add a step' });
    const kidForm = el('form', { class: 'add-line', autocomplete: 'off' }, addKid);
    kidForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = cleanText(addKid.value, 120);
      if (!name) return;
      addTask({ title: name, parentId: t.id, projectId: t.projectId });
      requestAnimationFrame(() => $('#taskForm input[placeholder="Add a step"]')?.focus());
    });

    const inSession = state.session.taskIds.includes(t.id);
    box.replaceChildren(...[
      field('Task', title),
      el('div', { class: 'field' }, el('span', {}, 'Status'), statusWords(t)),
      waiting,
      el('div', { class: 'grid-2' }, field('Planned for', planned), field('Due', due)),
      after,
      el('div', { class: 'grid-2' }, field('Project', proj), field('Remind me at', remind)),
      el('div', { class: 'grid-2' }, field('Repeats', repeat), field('Part of', parent)),
      field('Tags', tags),
      followUp,
      field('Notes', notes),
      el('div', { class: 'field' }, el('span', {}, 'Steps'), kids, kidForm),
      el('div', { class: 'actions' },
        el('div', { class: 'row', style: { marginTop: 0 } },
          el('button', { class: 'btn btn-soft', type: 'button', onclick: () => { inSession ? removeFromSession(t.id) : addToSession(t.id); } }, inSession ? 'Remove from session' : 'Add to this session'),
          el('button', {
            class: 'btn btn-quiet', type: 'button',
            onclick: () => {
              const removed = removeTask(t.id);
              dlg.close();
              toast(removed.length > 1 ? `Deleted ${removed.length} tasks` : 'Task deleted', { action: 'Undo', onAction: () => restoreTasks(removed) });
            },
          }, 'Delete')),
        el('button', { class: 'btn btn-main', type: 'button', onclick: () => dlg.close() }, 'Close')),
    ].filter(Boolean));
  }

  on('tasks', () => { render(); if (dlg.open && !ownEdit) fillEditor(); });
  on('categories', () => { render(); if (dlg.open) fillEditor(); });
  on('planner', render);
  on('profile', render);
  on('stats', () => { if (tab() === 'progress') render(); });
  on('log', () => { if (tab() === 'hours') render(); });
  on('notesAdded', () => { if (tab() === 'notes') render(); });
  on('inbox', render);
  on('timesheet', render);
  on('all', render);

  return { open, close, edit, render, get isOpen() { return !root.hidden; } };
}

function removeFromSession(id) {
  update('tasks', (s) => { s.session.taskIds = s.session.taskIds.filter((x) => x !== id); });
}
