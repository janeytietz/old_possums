// The post: tasks from a task inbox wait here as letters until you keep them
// (they become tasks in your planner) or turn them away. Nothing lands in your
// planner on its own.
//
// Feeds come three ways, all merged the same way (js/inbox-merge.js):
//   - brought in by hand: Settings, Your records, Bring in tasks, or dropped
//     onto the page
//   - a folder the browser reads (Chrome and Edge), when Old Possum opens and
//     every few minutes
//   - a folder the Mac app watches (mac/Sources/OldPossum/Inbox.swift)
// The page itself is js/ui/post-view.js. A feed can also bring the day's
// tidings (things to know); they last the day and can be made into tasks.

import { state, update, emit } from './store.js';
import { readFeed, mergeFeed, feedKey, feedLabel, isFresh, localStamp, FEED_FILE } from './inbox-merge.js';
import { blankTask, addProject, setStatus, removeTask, projects, projectById, taskById } from './planner.js';
import { uid, dayKey } from './util.js';
import { isMac, send, onInboxFiles } from './native.js';

export { feedLabel, isFresh, FEED_FILE };

const norm = (s) => String(s || '').trim().toLowerCase();

// ── What's waiting ──────────────────────────────────────────────────────────
export const inboxConnected = () => Object.keys(state.inbox.feeds).length > 0 || state.inbox.letters.length > 0 || !!state.inbox.folder;

/** Letters that aren't steps of another waiting letter. */
export function topLetters() {
  const waiting = new Set(state.inbox.letters.map((l) => l.sourceId));
  return state.inbox.letters.filter((l) => !(l.parentSourceId && waiting.has(l.parentSourceId)));
}
export const stepsOf = (sourceId) => state.inbox.letters.filter((l) => l.parentSourceId === sourceId);
export const freshLetters = (now = Date.now()) => topLetters().filter((l) => isFresh(l, now));

/** A letter and all its waiting steps, parent first. */
function groupOf(sourceId) {
  const first = state.inbox.letters.find((l) => l.sourceId === sourceId);
  if (!first) return [];
  const group = [first];
  for (let i = 0; i < group.length; i++) group.push(...stepsOf(group[i].sourceId).filter((l) => !group.includes(l)));
  return group;
}

/** Soonest due first; no date last; then in the order they came. */
export function sortLetters(list) {
  return list.map((l, i) => [l, i]).sort(([a, i], [b, j]) => (a.due || '9999').localeCompare(b.due || '9999') || a.arrived - b.arrived || i - j).map(([l]) => l);
}

/**
 * Where a letter would be filed: the project you picked for it, or the one its
 * name was matched to before (so renaming a project doesn't make a new one),
 * or a project of that name, or a new one. { id, name, isNew }
 */
export function fileUnder(letter) {
  const picked = letter.pick && projectById(letter.pick);
  if (picked) return { id: picked.id, name: picked.name, isNew: false };
  const name = letter.projectName;
  if (!name) {
    const p = projectById(state.category) || projects()[0];
    return p ? { id: p.id, name: p.name, isNew: false } : { id: '', name: 'Inbox', isNew: true };
  }
  const remembered = projectById(state.inbox.projects[norm(name)]);
  if (remembered) return { id: remembered.id, name: remembered.name, isNew: false };
  const same = projects().find((p) => norm(p.name) === norm(name));
  if (same) return { id: same.id, name: same.name, isNew: false };
  return { id: '', name, isNew: true };
}

/** You chose a different project for a letter ('new' = the new one it suggested). */
export function setPick(sourceId, value) {
  update('inbox', (s) => {
    const l = s.inbox.letters.find((x) => x.sourceId === sourceId);
    if (l) l.pick = value === 'new' ? '' : value;
  });
}

// ── The day's tidings ───────────────────────────────────────────────────────
/** Today's editions that have something in them: [{ key, day, generatedAt, items }] */
export function tidingsToday() {
  const today = dayKey();
  return Object.entries(state.inbox.tidings || {})
    .filter(([, ed]) => ed.day === today && ed.items.length)
    .map(([key, ed]) => ({ key, ...ed }))
    .sort((a, b) => a.generatedAt - b.generatedAt);
}

/** A tiding that turns out to need doing: it goes into your planner, like a kept letter. */
export function tidingToTask(key, id) {
  const ed = state.inbox.tidings?.[key];
  const item = ed?.items.find((x) => x.id === id);
  if (!item || item.made) return null;
  const sourceId = `tiding:${key}:${ed.day}:${id}`;
  const now = Date.now();
  update('inbox', (s) => {
    s.inbox.letters.push({
      sourceId, feed: key, arrived: now, last: now, title: item.text, notes: item.from, due: '', remindAt: '',
      tags: [], projectName: item.projectName || state.inbox.feeds[key]?.project || '', parentSourceId: '', check: false,
    });
  });
  const taskId = keep(sourceId);
  update('inbox', (s) => {
    const it = s.inbox.tidings[key]?.items.find((x) => x.id === id);
    if (it) it.made = taskId || '';
    const d = s.inbox.decided[s.inbox.decided.length - 1];
    if (d && d.letters[0]?.sourceId === sourceId) d.tiding = { key, id };
  });
  return taskId;
}

// ── Deciding ────────────────────────────────────────────────────────────────
/** Keep a letter (and its steps): they become tasks in your planner. */
export function keep(sourceId) {
  const group = groupOf(sourceId);
  if (!group.length) return null;
  const top = group[0];
  const now = Date.now();
  const nowStamp = localStamp(now);
  let where = fileUnder(top);
  let createdProject = '';
  if (where.isNew) {
    const p = addProject(where.name);
    where = { id: p.id, name: p.name, isNew: false };
    createdProject = p.id;
  }
  const made = new Map(); // sourceId -> task id
  update('tasks', (s) => {
    // Matched by name (not picked by you): remember it, for the next letters.
    if (!top.pick && top.projectName) s.inbox.projects[norm(top.projectName)] = where.id;
    group.forEach((l, i) => {
      const keptParent = s.inbox.seen[l.parentSourceId]?.taskId;
      const parentId = made.get(l.parentSourceId) || (keptParent && taskById(keptParent) ? keptParent : '');
      const t = blankTask({
        title: l.title, notes: l.notes, projectId: where.id, parentId, due: l.due,
        remindAt: l.remindAt > nowStamp ? l.remindAt : '', tags: [...l.tags], order: now + i,
      });
      s.tasks.push(t);
      made.set(l.sourceId, t.id);
    });
    s.inbox.letters = s.inbox.letters.filter((l) => !made.has(l.sourceId));
    for (const [sid, taskId] of made) s.inbox.seen[sid] = { outcome: 'kept', taskId, at: now, last: now };
    s.inbox.decided.push({
      id: uid(), outcome: 'kept', at: now, title: top.title, due: top.due, projectId: where.id,
      taskIds: [...made.values()], createdProject, letters: structuredClone(group),
    });
  });
  emit('inbox');
  return made.get(top.sourceId);
}

/** Turn a letter (and its steps) away. It won't come back. */
export function decline(sourceId) {
  const group = groupOf(sourceId);
  if (!group.length) return;
  const now = Date.now();
  const ids = new Set(group.map((l) => l.sourceId));
  update('inbox', (s) => {
    s.inbox.letters = s.inbox.letters.filter((l) => !ids.has(l.sourceId));
    for (const id of ids) s.inbox.seen[id] = { outcome: 'declined', at: now, last: now };
    s.inbox.decided.push({ id: uid(), outcome: 'declined', at: now, title: group[0].title, letters: structuredClone(group) });
  });
}

export function keepAll(list) {
  let n = 0;
  for (const l of list) if (keep(l.sourceId)) n += 1;
  return n;
}

/** Undo a decision from today: the letters go back in the post. */
export function undo(decisionId) {
  const d = state.inbox.decided.find((x) => x.id === decisionId);
  if (!d) return;
  if (d.outcome === 'kept') {
    for (const id of d.taskIds) if (taskById(id)) removeTask(id);
    // A project made just for this letter goes too, if nothing else is in it.
    if (d.createdProject && projectById(d.createdProject) && !state.tasks.some((t) => t.projectId === d.createdProject)) {
      update('categories', (s) => {
        s.categories = s.categories.filter((c) => c.id !== d.createdProject);
        if (s.category === d.createdProject) s.category = s.categories[0]?.id || '';
        for (const [k, v] of Object.entries(s.inbox.projects)) if (v === d.createdProject) delete s.inbox.projects[k];
      });
    }
  }
  update('inbox', (s) => {
    s.inbox.decided = s.inbox.decided.filter((x) => x.id !== decisionId);
    for (const l of d.letters) {
      delete s.inbox.seen[l.sourceId];
      // A task made from a tiding just goes; the tiding is still there to read.
      if (!d.tiding && !s.inbox.letters.some((x) => x.sourceId === l.sourceId)) s.inbox.letters.push(l);
    }
    if (d.tiding) {
      const it = s.inbox.tidings?.[d.tiding.key]?.items.find((x) => x.id === d.tiding.id);
      if (it) it.made = '';
    }
  });
}

/** Decisions from today, newest first (the "Kept today" page). */
export function decidedToday() {
  const midnight = new Date().setHours(0, 0, 0, 0);
  return state.inbox.decided.filter((d) => d.at >= midnight).reverse();
}

// ── Bringing feeds in ───────────────────────────────────────────────────────
/**
 * Merge one feed file's text. Throws (with a message for people) if it isn't
 * a feed. Returns { key, label, added, left, ticked, same }.
 */
export function bringIn(text, { name = '', source = 'file', place = '', modified = 0 } = {}) {
  const feed = readFeed(text);
  const key = feedKey(name || feed.owner || 'inbox');
  let out;
  update('inbox', (s) => { out = mergeFeed(s.inbox, feed, { key, source, place, modified, taskById }); });
  // What the inbox says is finished gets ticked off. Not by you, so no rewards.
  for (const id of out.ticked) setStatus(id, 'done');
  return { ...out, key, label: feedLabel(state.inbox.feeds[key]) };
}

/** Forget a feed: its waiting letters and tidings go. Your decisions are remembered. */
export function forgetFeed(key) {
  update('inbox', (s) => {
    delete s.inbox.feeds[key];
    if (s.inbox.tidings) delete s.inbox.tidings[key];
    s.inbox.letters = s.inbox.letters.filter((l) => l.feed !== key);
  });
}

// ── A folder the browser reads (Chrome, Edge) ───────────────────────────────
export const canReadFolder = !isMac && typeof window !== 'undefined' && 'showDirectoryPicker' in window;
let folderState = ''; // '' | 'ok' | 'empty' | 'needs-ok' | 'missing'
export const folderStatus = () => folderState;
const setFolderState = (v) => { if (v !== folderState) { folderState = v; emit('inbox'); } };

// The folder's handle lives in IndexedDB (it can't go in localStorage).
function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('old-possum', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function handleGet() {
  try {
    const d = await db();
    return await new Promise((resolve) => {
      const req = d.transaction('handles').objectStore('handles').get('inbox-folder');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
async function handleSet(handle) {
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction('handles', 'readwrite');
    if (handle) tx.objectStore('handles').put(handle, 'inbox-folder');
    else tx.objectStore('handles').delete('inbox-folder');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/** Choose a folder (from a click). Resolves with what was read, or null if you didn't pick one. */
export async function connectFolder() {
  if (isMac) { send({ type: 'inboxPickFolder' }); return null; }
  let handle;
  try {
    handle = await window.showDirectoryPicker({ id: 'possum-inbox', mode: 'read' });
  } catch {
    return null; // closed the picker
  }
  await handleSet(handle);
  update('inbox', (s) => { s.inbox.folder = handle.name; });
  return readFolder({ handle, all: true });
}

export async function stopFolder() {
  if (isMac) send({ type: 'inboxForget' });
  else await handleSet(null).catch(() => {});
  folderState = '';
  update('inbox', (s) => { s.inbox.folder = ''; });
}

let reading = null;
/**
 * Read the folder's feeds. `ask` (from a click) may ask the browser for
 * permission again; `all` reads feeds even if they haven't changed.
 */
export function readFolder(opts = {}) {
  if (isMac) { send({ type: 'inboxRead' }); return Promise.resolve(null); }
  if (!canReadFolder || !state.inbox.folder) return Promise.resolve(null);
  if (!reading) reading = readFolderNow(opts).catch(() => { setFolderState('missing'); return null; }).finally(() => { reading = null; });
  return reading;
}
async function readFolderNow({ handle, ask = false, all = false }) {
  handle ||= await handleGet();
  if (typeof handle?.queryPermission !== 'function') { setFolderState('missing'); return null; }
  let perm = await handle.queryPermission({ mode: 'read' }).catch(() => 'denied');
  if (perm !== 'granted' && ask) perm = await handle.requestPermission({ mode: 'read' }).catch(() => 'denied');
  if (perm !== 'granted') { setFolderState('needs-ok'); return null; }
  const results = [];
  let found = 0;
  try {
    for await (const entry of handle.values()) {
      if (entry.kind !== 'file' || !FEED_FILE.test(entry.name)) continue;
      found += 1;
      const file = await entry.getFile();
      if (!all && state.inbox.feeds[feedKey(entry.name)]?.modified === file.lastModified) continue;
      if (file.size > 2e6) continue;
      try {
        results.push(bringIn(await file.text(), { name: entry.name, source: 'folder', place: handle.name, modified: file.lastModified }));
      } catch (err) {
        results.push({ error: err.message, name: entry.name });
      }
    }
  } catch {
    setFolderState('missing');
    return null;
  }
  setFolderState(found ? 'ok' : 'empty');
  return results;
}

// ── The Mac app's folder ────────────────────────────────────────────────────
let macListener = null;
/** The Mac app sends the feeds it found; `picked` when you've just chosen the folder. */
onInboxFiles((files, folder, picked) => {
  if (state.inbox.folder !== folder) update('inbox', (s) => { s.inbox.folder = folder || ''; });
  const results = [];
  for (const f of Array.isArray(files) ? files : []) {
    const name = String(f?.name || '');
    if (!FEED_FILE.test(name)) continue;
    const modified = Number(f.modified) || 0;
    if (!picked && state.inbox.feeds[feedKey(name)]?.modified === modified) continue;
    try {
      results.push(bringIn(String(f.text || ''), { name, source: 'mac', place: folder, modified }));
    } catch (err) {
      results.push({ error: err.message, name });
    }
  }
  folderState = folder ? (files?.length ? 'ok' : 'empty') : '';
  emit('inbox');
  macListener?.(results, picked);
});

/**
 * Start reading the folder: now, every few minutes, and when you come back to
 * the page. `onPicked(results)` hears about a folder you've just chosen on the
 * Mac (the browser's picker answers connectFolder directly).
 */
export function startInbox({ onPicked } = {}) {
  macListener = (results, picked) => { if (picked) onPicked?.(results); };
  if (isMac) { send({ type: 'inboxHello' }); return; }
  if (!canReadFolder) return;
  readFolder();
  setInterval(readFolder, 5 * 60e3);
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - last < 60e3) return;
    last = Date.now();
    readFolder();
  });
}
