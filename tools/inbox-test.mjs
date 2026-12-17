// Tests for the task inbox merge (js/inbox-merge.js). Made-up tasks only.
//   node --test tools/inbox-test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFeed, mergeFeed, emptyInbox, feedKey, feedLabel, isFresh, localStamp } from '../js/inbox-merge.js';

const NOW = Date.parse('2026-12-18T09:00:00');
const HOUR = 3600e3;

function feed(over = {}) {
  return JSON.stringify({
    version: 1,
    generatedAt: '2026-12-18T07:40:00-05:00',
    owner: 'Robin',
    project: 'Inbox',
    tasks: [
      { sourceId: 'mail:1', title: 'Send Sam your notes on chapter two', notes: 'Email 16 Dec.', due: '2026-12-18', remindAt: '', tags: ['morning'], projectName: 'Work', parentSourceId: '', status: 'todo' },
      { sourceId: 'chat:2', title: 'Book the back room', notes: '', due: '', remindAt: '', tags: ['morning', 'check'], projectName: 'Reading group', parentSourceId: '', status: 'todo' },
    ],
    done: [],
    ...over,
  });
}

function setup() {
  const inbox = emptyInbox();
  const tasks = new Map();
  const taskById = (id) => tasks.get(id) || null;
  const merge = (text, opts = {}) => mergeFeed(inbox, readFeed(text), { key: 'morning', source: 'file', now: NOW, taskById, ...opts });
  // What keeping a letter does, as far as the merge is concerned.
  const keep = (sourceId, taskId) => {
    inbox.letters = inbox.letters.filter((l) => l.sourceId !== sourceId);
    inbox.seen[sourceId] = { outcome: 'kept', taskId, at: NOW, last: NOW };
    tasks.set(taskId, { id: taskId, status: 'todo', archived: false });
  };
  const decline = (sourceId) => {
    inbox.letters = inbox.letters.filter((l) => l.sourceId !== sourceId);
    inbox.seen[sourceId] = { outcome: 'declined', at: NOW, last: NOW };
  };
  return { inbox, tasks, merge, keep, decline };
}

test('reading a feed tidies it', () => {
  const f = readFeed(feed({ tasks: [
    { sourceId: ' mail:9 ', title: 'Pay\nthe window cleaner', due: 'Friday', remindAt: '2026-12-19T09:30:00', tags: ['#morning', 'Check', 'morning'] },
    { sourceId: '', title: 'no id' },
    { sourceId: 'x', title: '' },
    { sourceId: 'mail:10', title: 'Already sorted', status: 'done' },
  ] }));
  assert.equal(f.owner, 'Robin');
  assert.equal(f.generatedAt, Date.parse('2026-12-18T07:40:00-05:00'));
  assert.equal(f.tasks.length, 1);
  const [t] = f.tasks;
  assert.equal(t.sourceId, 'mail:9');
  assert.equal(t.title, 'Pay the window cleaner');
  assert.equal(t.due, '');
  assert.equal(t.remindAt, '2026-12-19T09:30');
  assert.deepEqual(t.tags, ['morning']);
  assert.equal(t.check, true);
  assert.deepEqual(f.done, ['mail:10']);
});

test('things that are not feeds are turned away with a reason', () => {
  assert.throws(() => readFeed('not json'), /couldn’t read/);
  assert.throws(() => readFeed('{"app":"pomocat","tasks":[]}'), /backup copy/);
  assert.throws(() => readFeed('{"hello":1}'), /isn’t a task inbox feed/);
  assert.throws(() => readFeed('{"version":2,"tasks":[]}'), /newer task inbox/);
});

test('tasks arrive once, as letters', () => {
  const { inbox, merge } = setup();
  const first = merge(feed());
  assert.equal(first.added, 2);
  assert.equal(inbox.letters.length, 2);
  assert.equal(inbox.letters[1].check, true);
  assert.equal(inbox.letters[0].projectName, 'Work');
  const again = merge(feed({ generatedAt: '2026-12-19T07:40:00-05:00' }));
  assert.equal(again.added, 0);
  assert.equal(inbox.letters.length, 2);
});

test('an undecided letter takes the newest wording', () => {
  const { inbox, merge } = setup();
  merge(feed());
  const f = JSON.parse(feed({ generatedAt: '2026-12-19T07:40:00-05:00' }));
  f.tasks[0].title = 'Send Sam your notes on chapters two and three';
  merge(JSON.stringify(f));
  assert.equal(inbox.letters.find((l) => l.sourceId === 'mail:1').title, 'Send Sam your notes on chapters two and three');
});

test('an empty project name means the feed’s project', () => {
  const { inbox, merge } = setup();
  const f = JSON.parse(feed());
  f.tasks[0].projectName = '';
  merge(JSON.stringify(f));
  assert.equal(inbox.letters[0].projectName, 'Inbox');
});

test('a turned-away letter does not come back', () => {
  const { inbox, merge, decline } = setup();
  merge(feed());
  decline('mail:1');
  const again = merge(feed({ generatedAt: '2026-12-19T07:40:00-05:00' }));
  assert.equal(again.added, 0);
  assert.deepEqual(inbox.letters.map((l) => l.sourceId), ['chat:2']);
});

test('a kept task is yours: the feed never changes it', () => {
  const { inbox, merge, keep } = setup();
  merge(feed());
  keep('mail:1', 't1');
  const f = JSON.parse(feed({ generatedAt: '2026-12-19T07:40:00-05:00' }));
  f.tasks[0].title = 'Something else entirely';
  const out = merge(JSON.stringify(f));
  assert.equal(out.added, 0);
  assert.ok(!inbox.letters.some((l) => l.sourceId === 'mail:1'));
});

test('done ticks off a kept task, once, and never deletes', () => {
  const { tasks, merge, keep } = setup();
  merge(feed());
  keep('mail:1', 't1');
  const out = merge(feed({ generatedAt: '2026-12-19T07:40:00-05:00', done: ['mail:1', 'mail:never-here'] }));
  assert.deepEqual(out.ticked, ['t1']);
  // You untick it; the feed still lists it as done the next morning.
  tasks.get('t1').status = 'todo';
  const later = merge(feed({ generatedAt: '2026-12-20T07:40:00-05:00', done: ['mail:1'] }));
  assert.deepEqual(later.ticked, []);
  assert.ok(tasks.has('t1'));
});

test('done for a task you deleted does nothing', () => {
  const { tasks, merge, keep } = setup();
  merge(feed());
  keep('mail:1', 't1');
  tasks.delete('t1');
  const out = merge(feed({ generatedAt: '2026-12-19T07:40:00-05:00', done: ['mail:1'] }));
  assert.deepEqual(out.ticked, []);
});

test('a letter finished before you decided leaves quietly', () => {
  const { inbox, merge } = setup();
  merge(feed());
  const out = merge(feed({ generatedAt: '2026-12-19T07:40:00-05:00', done: ['chat:2'] }));
  assert.equal(out.left, 1);
  assert.deepEqual(inbox.letters.map((l) => l.sourceId), ['mail:1']);
  assert.equal(inbox.seen['chat:2'].outcome, 'done');
});

test('steps of something turned away stay away', () => {
  const { inbox, merge, decline } = setup();
  merge(feed());
  decline('mail:1');
  const f = JSON.parse(feed({ generatedAt: '2026-12-19T07:40:00-05:00' }));
  f.tasks.push({ sourceId: 'mail:1:a', title: 'Find the chapter two file', parentSourceId: 'mail:1' });
  const out = merge(JSON.stringify(f));
  assert.equal(out.added, 0);
  assert.ok(!inbox.letters.some((l) => l.sourceId === 'mail:1:a'));
});

test('steps of something kept come in, pointing at it', () => {
  const { inbox, merge, keep } = setup();
  merge(feed());
  keep('mail:1', 't1');
  const f = JSON.parse(feed({ generatedAt: '2026-12-19T07:40:00-05:00' }));
  f.tasks.push({ sourceId: 'mail:1:a', title: 'Find the chapter two file', parentSourceId: 'mail:1' });
  merge(JSON.stringify(f));
  assert.equal(inbox.letters.find((l) => l.sourceId === 'mail:1:a').parentSourceId, 'mail:1');
});

test('a step that comes with its parent counts as part of that letter', () => {
  const { inbox, merge } = setup();
  const f = JSON.parse(feed());
  f.tasks.push({ sourceId: 'mail:1:a', title: 'Find the chapter two file', parentSourceId: 'mail:1' });
  const out = merge(JSON.stringify(f));
  assert.equal(out.added, 2);
  assert.equal(inbox.letters.length, 3);
});

test('only reminders still to come are kept', () => {
  const { inbox, merge } = setup();
  const f = JSON.parse(feed());
  f.tasks[0].remindAt = localStamp(NOW - HOUR);
  f.tasks[1].remindAt = localStamp(NOW + HOUR);
  merge(JSON.stringify(f));
  assert.equal(inbox.letters[0].remindAt, '');
  assert.equal(inbox.letters[1].remindAt, localStamp(NOW + HOUR));
});

test('reading the same feed again keeps its counts', () => {
  const { inbox, merge } = setup();
  merge(feed());
  assert.equal(inbox.feeds.morning.added, 2);
  const out = merge(feed(), { now: NOW + HOUR });
  assert.equal(out.same, true);
  assert.equal(inbox.feeds.morning.added, 2);
  assert.equal(inbox.feeds.morning.readAt, NOW);
  assert.equal(inbox.feeds.morning.checkedAt, NOW + HOUR);
});

test('old decisions are forgotten, recent ones kept', () => {
  const { inbox, merge } = setup();
  inbox.seen['mail:old'] = { outcome: 'declined', at: NOW - 200 * 864e5, last: NOW - 200 * 864e5 };
  inbox.seen['mail:recent'] = { outcome: 'declined', at: NOW - 10 * 864e5, last: NOW - 10 * 864e5 };
  merge(feed());
  assert.ok(!('mail:old' in inbox.seen));
  assert.ok('mail:recent' in inbox.seen);
});

test('feed names and labels', () => {
  assert.equal(feedKey('morning_possum_inbox.json'), 'morning');
  assert.equal(feedKey('Morning_possum_inbox (1).json'), 'morning');
  assert.equal(feedKey('/Users/x/Drive/work_possum_inbox.json'), 'work');
  assert.equal(feedLabel({ key: 'morning', owner: 'Robin' }), 'Robin’s morning inbox');
  assert.equal(feedLabel({ key: 'work_inbox', owner: '' }), 'The work inbox');
});

test('letters wait in the fold after a few days', () => {
  assert.equal(isFresh({ arrived: NOW - 864e5 }, NOW), true);
  assert.equal(isFresh({ arrived: NOW - 4 * 864e5 }, NOW), false);
});

test('the day’s tidings are tidied and capped', () => {
  const f = readFeed(feed({ tidings: [
    { id: 'n1', kind: 'happening', text: 'The office is closed from 24 December.', from: 'Email from the office', link: 'javascript:alert(1)' },
    { id: 'n1', kind: 'happening', text: 'Same id twice gets its own id.' },
    { kind: 'worth', text: 'A short history of bookbinding', from: 'A newsletter', link: 'https://example.com/binding', why: 'Because you like book history.' },
    { kind: 'happening', text: '' },
    { kind: 'happening', text: 'Has a why it shouldn’t', why: 'nope' },
    ...Array.from({ length: 8 }, (_, i) => ({ kind: 'happening', text: `More news ${i}` })),
    ...Array.from({ length: 5 }, (_, i) => ({ kind: 'worth', text: `More reading ${i}` })),
  ] }));
  const happening = f.tidings.filter((t) => t.kind === 'happening');
  const worth = f.tidings.filter((t) => t.kind === 'worth');
  assert.equal(happening.length, 6);
  assert.equal(worth.length, 3);
  assert.equal(happening[0].link, '');
  assert.notEqual(happening[1].id, happening[0].id);
  assert.equal(worth[0].link, 'https://example.com/binding');
  assert.equal(worth[0].why, 'Because you like book history.');
  assert.equal(happening[2].why, '');
  assert.equal(readFeed(feed()).tidings, null);
});

test('tidings last the day they were written', () => {
  const { inbox, merge } = setup();
  const today = new Date(NOW); today.setHours(7, 0, 0, 0);
  merge(feed({ generatedAt: today.toISOString(), tidings: [{ id: 'n1', text: 'The proofs come Monday.' }] }));
  assert.equal(inbox.tidings.morning.items.length, 1);
  // Made into a task, then a later feed the same day keeps that mark.
  inbox.tidings.morning.items[0].made = 't9';
  const later = new Date(NOW); later.setHours(8, 30, 0, 0);
  merge(feed({ generatedAt: later.toISOString(), tidings: [{ id: 'n1', text: 'The proofs come Monday.' }, { id: 'n2', text: 'New desks arrive.' }] }));
  assert.equal(inbox.tidings.morning.items.length, 2);
  assert.equal(inbox.tidings.morning.items[0].made, 't9');
  // A feed without tidings leaves today's edition alone.
  merge(feed({ generatedAt: later.toISOString() }));
  assert.equal(inbox.tidings.morning.items.length, 2);
  // The next day, yesterday's edition is gone.
  merge(feed({ generatedAt: new Date(NOW + 864e5).toISOString() }), { now: NOW + 864e5 });
  assert.deepEqual(inbox.tidings, {});
});

test('yesterday’s tidings never arrive', () => {
  const { inbox, merge } = setup();
  merge(feed({ generatedAt: new Date(NOW - 864e5).toISOString(), tidings: [{ text: 'Old news.' }] }));
  assert.deepEqual(inbox.tidings, {});
});
