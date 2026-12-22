// Tests for planned days and waiting (js/planner.js). Made-up tasks only.
//   node --test tools/planner-test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

// store.js expects a browser: give it an empty one, with some older tasks saved
// (from before planned days), to check they come through unchanged.
const saved = new Map([['pomocat:v2', JSON.stringify({
  tasks: [
    { id: 'old', title: 'Older task', notes: '', projectId: '', parentId: '', status: 'todo', due: '2026-12-28', remindAt: '', repeat: '', tags: [], followUpOn: '', createdAt: 1, doneAt: 0, archived: false, reminded: false, order: 1 },
  ],
})]]);
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: (k) => saved.delete(k) };
globalThis.window = { addEventListener() {} };

const { state, exportData, importData } = await import('../js/store.js');
const P = await import('../js/planner.js');
const { dayKey } = await import('../js/util.js');

const K = dayKey();
const day = (n) => P.addDays(K, n);
const clear = () => { state.tasks.length = 0; state.session.taskIds = []; };
const get = (id) => P.taskById(id);
const titles = (list) => list.map((t) => t.title);

test('an older task keeps its date as the deadline and gets no planned day', () => {
  const t = get('old');
  assert.equal(t.due, '2026-12-28');
  assert.equal(t.planned, '');
  assert.equal(t.checkBack, '');
});

test('a backup from before planned days comes in the same way', () => {
  const copy = JSON.parse(exportData());
  for (const t of copy.tasks) { delete t.planned; delete t.waitingOn; delete t.checkBack; }
  importData(JSON.stringify(copy));
  assert.equal(get('old').due, '2026-12-28');
  assert.equal(get('old').planned, '');
});

test('today: each open task is on one page only', () => {
  clear();
  const add = (title, f) => P.addTask({ title, ...f });
  add('planned', { planned: K });
  add('planned and due', { planned: K, due: K });
  add('overdue', { due: day(-1) });
  add('due today', { due: K });
  add('due today, planned later', { due: K, planned: day(2) });
  add('left over', { planned: day(-1) });
  add('left over from last week', { planned: day(-6) });
  add('left over and overdue', { planned: day(-1), due: day(-1) });
  add('due this week', { due: day(5) });
  add('due later', { due: day(20) });
  add('planned later', { planned: day(3), due: day(4) });
  add('doing', { status: 'doing' });
  add('no dates', {});
  add('waiting, not yet', { status: 'waiting', checkBack: day(2), due: day(6) });
  add('waiting, check back', { status: 'waiting', checkBack: K });
  add('waiting, but due', { status: 'waiting', checkBack: day(2), due: K });
  add('finished today', { status: 'done', doneAt: Date.now() });
  add('finished before', { status: 'done', doneAt: Date.now() - 5 * 86400e3 });
  const p = P.todayPages(P.live());
  assert.deepEqual(titles(p.planned), ['planned', 'planned and due', 'finished today']);
  assert.deepEqual(titles(p.due), ['overdue', 'left over and overdue', 'due today', 'due today, planned later', 'waiting, but due']);
  assert.deepEqual(titles(p.back), ['waiting, check back']);
  assert.deepEqual(titles(p.earlier), ['left over', 'left over from last week']);
  assert.deepEqual(titles(p.week), ['due this week']);
  assert.deepEqual(titles(p.doing), ['doing']);
  const all = Object.values(p).flat();
  assert.equal(new Set(all).size, all.length);
});

test('waiting gives up the planned day, leaves the session and picks a check-back day', () => {
  clear();
  const t = P.addTask({ title: 'Notes', planned: K, due: day(9) });
  P.addToSession(t.id);
  P.setStatus(t.id, 'waiting');
  assert.equal(get(t.id).planned, '');
  assert.equal(get(t.id).checkBack, day(3));
  assert.equal(get(t.id).due, day(9));
  assert.deepEqual(state.session.taskIds, []);
});

test('not yet asks again in three days; heard back plans it for today', () => {
  clear();
  const t = P.addTask({ title: 'Notes', status: 'waiting', waitingOn: 'Sam', checkBack: day(-1) });
  P.waitLonger(t.id);
  assert.equal(get(t.id).checkBack, day(3));
  assert.equal(get(t.id).waitingOn, 'Sam');
  P.heardBack(t.id);
  assert.deepEqual([get(t.id).status, get(t.id).planned, get(t.id).waitingOn, get(t.id).checkBack], ['todo', K, '', '']);
});

test('ticking a waiting task and unticking it puts it back as it was', () => {
  clear();
  const t = P.addTask({ title: 'Notes', status: 'waiting', waitingOn: 'Sam', checkBack: day(2) });
  assert.deepEqual(P.tick(t.id, true), ['Notes']);
  P.tick(t.id, false);
  assert.deepEqual([get(t.id).status, get(t.id).waitingOn, get(t.id).checkBack, get(t.id).doneAt], ['waiting', 'Sam', day(2), 0]);
});

test('repeating moves the deadline and the planned day on separately', () => {
  clear();
  const next = (fields) => {
    const t = P.addTask({ title: 'Water plants', repeat: 'weekly', ...fields });
    P.setStatus(t.id, 'done');
    const n = state.tasks[state.tasks.length - 1];
    return [n.due, n.planned, n.remindAt];
  };
  assert.deepEqual(next({ due: day(1) }), [day(8), '', '']);
  assert.deepEqual(next({ planned: K }), ['', day(7), '']);
  assert.deepEqual(next({ planned: K, due: day(1), remindAt: `${K}T09:00` }), [day(8), day(7), `${day(8)}T09:00`]);
  assert.deepEqual(next({}), ['', day(7), '']);
});

test('an older follow-up tag still adds a follow-up, as a plan and not a deadline', () => {
  clear();
  const t = P.addTask({ title: 'Send draft', tags: [P.FOLLOW], followUpOn: day(4) });
  P.setStatus(t.id, 'done');
  const n = state.tasks[state.tasks.length - 1];
  assert.deepEqual([n.title, n.planned, n.due], ['Follow up: Send draft', day(4), '']);
});

test('starting a session plans its tasks for today, unless they have a later day', () => {
  clear();
  const a = P.addTask({ title: 'No day' });
  const b = P.addTask({ title: 'Yesterday', planned: day(-1), due: day(3) });
  const c = P.addTask({ title: 'Later', planned: day(2) });
  for (const t of [a, b, c]) P.addToSession(t.id);
  P.startSession();
  assert.deepEqual([a, b, c].map((t) => get(t.id).planned), [K, K, day(2)]);
  assert.ok([a, b, c].every((t) => get(t.id).status === 'doing'));
  assert.equal(get(b.id).due, day(3));
});

test('adding a waiting task to a session makes it yours again, today', () => {
  clear();
  const t = P.addTask({ title: 'Notes', status: 'waiting', waitingOn: 'Sam', checkBack: day(2) });
  P.addToSession(t.id);
  assert.deepEqual([get(t.id).status, get(t.id).planned, get(t.id).waitingOn, get(t.id).checkBack], ['todo', K, '', '']);
});

test('due notes read as part of a line', () => {
  assert.equal(P.dueNote({ due: K, status: 'todo' }), 'due today');
  assert.equal(P.dueNote({ due: day(1), status: 'todo' }), 'due tomorrow');
  assert.equal(P.dueNote({ due: day(-1), status: 'waiting' }), 'was due yesterday');
  assert.equal(P.dueNote({ due: K, status: 'done' }), '');
  assert.equal(P.dueNote({ due: '', status: 'todo' }), '');
});
