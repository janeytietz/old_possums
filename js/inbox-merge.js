// Task inbox feeds: reading one, and merging it into the letters waiting in
// the post (js/inbox.js keeps them; js/ui/post-view.js shows them).
//
// A feed is a `<name>_possum_inbox.json` file written by the Old Possum inbox
// skill (version 1: { version, generatedAt, owner, project, tasks, done }). The
// skill rewrites the same file each run, so the same tasks turn up again and
// again. The rules, so that you're the one deciding:
//   - a task comes in once (by its sourceId), as a letter you keep or turn away
//   - once you've decided, it stays decided: turned-away letters don't come back,
//     and kept tasks are yours (your edits, deletions and ticks win)
//   - "done" only ticks off a task you kept, and only once; it never deletes
//   - a step of something you turned away stays away
//   - only reminders still to come are kept
//
// A feed may also carry the day's tidings: things to know, not to do (an
// optional `tidings` list; see tools/inbox-feed.md). They're kept for the day
// they were written and then forgotten. Nothing to decide, nothing to clear.
//
// No DOM and no store in here, so tools/inbox-test.mjs runs it under Node.

export const FEED_FILE = /_possum_inbox(?:\s*\(\d+\))?\.json$/i;
export const FRESH_DAYS = 3;       // letters older than this wait in the fold
export const MAX_TIDINGS = { happening: 6, worth: 3 };
const FORGET_AFTER = 120 * 864e5;  // decisions about things no feed has mentioned in this long

export function emptyInbox() {
  return { feeds: {}, letters: [], seen: {}, decided: [], projects: {}, noted: '', folder: '', tidings: {} };
}

/** 'morning_possum_inbox (1).json' -> 'morning' */
export function feedKey(fileName) {
  const stem = String(fileName || '').replace(/^.*[\\/]/, '')
    .replace(/\s*\(\d+\)(?=\.json$)/i, '')
    .replace(/\.json$/i, '')
    .replace(/_possum_inbox$/i, '');
  return stem.trim().toLowerCase().slice(0, 60) || 'inbox';
}

/** "Robin’s morning inbox" */
export function feedLabel(feed) {
  const name = String(feed?.key || 'inbox').replace(/[_-]+/g, ' ').trim();
  const thing = /\binbox$/i.test(name) ? name : `${name} inbox`;
  return feed?.owner ? `${feed.owner}’s ${thing}` : `The ${thing}`;
}

const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const para = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00`));
const day = (v) => (typeof v === 'string' && isDay(v.slice(0, 10)) ? v.slice(0, 10) : '');
const stamp = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && isDay(v.slice(0, 10)) ? v.slice(0, 16) : '');
const pad = (n) => String(n).padStart(2, '0');
/** Only ordinary web links (never javascript: and the like). */
const webLink = (v) => {
  try {
    const u = new URL(String(v || ''));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href.slice(0, 600) : '';
  } catch {
    return '';
  }
};
/** 'YYYY-MM-DDTHH:MM' in local time, the way tasks keep reminders. */
export const localStamp = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * Parse a feed file's text and tidy it. Throws an Error with a message for
 * people when it isn't a feed Old Possum can read.
 */
export function readFeed(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a task inbox feed: Old Possum couldn’t read it.');
  }
  if (data && data.app === 'pomocat') throw new Error('That’s a backup copy, not a task inbox feed. Bring it in from Settings, Your records.');
  if (!data || typeof data !== 'object' || !Array.isArray(data.tasks)) throw new Error('That file isn’t a task inbox feed.');
  const version = data.version == null ? 1 : Number(data.version);
  if (!(version >= 1)) throw new Error('That file isn’t a task inbox feed.');
  if (version > 1) throw new Error('That feed is from a newer task inbox than this Old Possum knows. Update Old Possum, then bring it in again.');

  const generated = Date.parse(data.generatedAt);
  const tasks = [];
  const done = new Set();
  for (const raw of data.tasks.slice(0, 500)) {
    if (!raw || typeof raw !== 'object') continue;
    const sourceId = line(raw.sourceId, 300);
    const title = line(raw.title, 200);
    if (!sourceId || !title) continue;
    if (raw.status === 'done') { done.add(sourceId); continue; }
    let check = false;
    const tags = [];
    for (const t of Array.isArray(raw.tags) ? raw.tags : []) {
      const tag = line(t, 30).replace(/^#+/, '').replace(/\s+/g, '-');
      if (!tag) continue;
      if (tag.toLowerCase() === 'check') { check = true; continue; }
      if (!tags.some((x) => x.toLowerCase() === tag.toLowerCase()) && tags.length < 8) tags.push(tag);
    }
    tasks.push({
      sourceId,
      title,
      notes: para(raw.notes, 1000),
      due: day(raw.due),
      remindAt: stamp(raw.remindAt),
      tags,
      projectName: line(raw.projectName, 60),
      parentSourceId: line(raw.parentSourceId, 300),
      check,
    });
  }
  for (const id of Array.isArray(data.done) ? data.done.slice(0, 2000) : []) {
    const sid = line(id, 300);
    if (sid) done.add(sid);
  }
  // The day's tidings: one line each, at most six happenings and three to look at.
  let tidings = null;
  if (Array.isArray(data.tidings)) {
    tidings = [];
    const counts = { happening: 0, worth: 0 };
    const ids = new Set();
    data.tidings.slice(0, 40).forEach((raw, i) => {
      if (!raw || typeof raw !== 'object') return;
      const kind = raw.kind === 'worth' ? 'worth' : 'happening';
      const text = line(raw.text, 220);
      if (!text || counts[kind] >= MAX_TIDINGS[kind]) return;
      counts[kind] += 1;
      let id = line(raw.id, 120) || `t${i}`;
      if (ids.has(id)) id = `${id}-${i}`;
      ids.add(id);
      tidings.push({
        id, kind, text,
        from: line(raw.from, 80),
        link: webLink(raw.link),
        why: kind === 'worth' ? line(raw.why, 140) : '',
        projectName: line(raw.projectName, 60),
      });
    });
  }
  return {
    version: 1,
    tidings,
    generatedAt: Number.isNaN(generated) ? 0 : generated,
    owner: line(data.owner, 40),
    project: line(data.project, 60),
    tasks,
    done: [...done],
  };
}

/**
 * Merge a tidied feed into the inbox (mutated in place).
 *   key       which feed this is (feedKey of its file name)
 *   source    'file' (brought in by hand), 'folder' (the browser reads a folder)
 *             or 'mac' (the Mac app watches a folder)
 *   place     the folder's name, to say where letters come from
 *   taskById  look up one of your tasks, to tick off what the feed says is done
 * Returns { added, left, ticked: [taskId], same }. `same` means this exact
 * feed was read before, so nothing was counted again.
 */
export function mergeFeed(inbox, feed, { key, source = 'file', place = '', modified = 0, now = Date.now(), taskById = () => null } = {}) {
  const out = { added: 0, left: 0, ticked: [], same: false };
  const before = inbox.feeds[key];
  if (before && feed.generatedAt && before.generatedAt === feed.generatedAt) out.same = true;

  const nowStamp = localStamp(now);
  const done = new Set(feed.done);
  const waiting = new Map(inbox.letters.map((l) => [l.sourceId, l]));
  const inFeed = new Set();
  const arrived = [];

  for (const t of feed.tasks) {
    inFeed.add(t.sourceId);
    if (done.has(t.sourceId)) continue;
    const seen = inbox.seen[t.sourceId];
    if (seen) { seen.last = now; continue; }
    // A step of something turned away (or already finished) stays away.
    const parent = t.parentSourceId && inbox.seen[t.parentSourceId];
    if (parent && parent.outcome !== 'kept') continue;
    const fields = {
      title: t.title,
      notes: t.notes,
      due: t.due,
      remindAt: t.remindAt && t.remindAt > nowStamp ? t.remindAt : '',
      tags: t.tags,
      projectName: t.projectName || feed.project,
      parentSourceId: t.parentSourceId,
      check: t.check,
    };
    const letter = waiting.get(t.sourceId);
    if (letter) {
      // Still undecided: the newest wording wins, and it doesn't count as new.
      Object.assign(letter, fields, { last: now });
      continue;
    }
    const fresh = { sourceId: t.sourceId, feed: key, arrived: now, last: now, ...fields };
    inbox.letters.push(fresh);
    waiting.set(t.sourceId, fresh);
    arrived.push(fresh);
  }
  // A step that came with its parent is part of that letter, not a letter of its own.
  out.added = arrived.filter((l) => !(l.parentSourceId && waiting.has(l.parentSourceId))).length;

  for (const id of done) {
    inFeed.add(id);
    const i = inbox.letters.findIndex((l) => l.sourceId === id);
    if (i >= 0) {
      // Finished before you'd decided: the letter leaves quietly.
      inbox.letters.splice(i, 1);
      inbox.seen[id] = { outcome: 'done', at: now, last: now };
      out.left += 1;
      continue;
    }
    const seen = inbox.seen[id];
    if (!seen) continue; // never came here: nothing to do
    seen.last = now;
    if (seen.outcome !== 'kept' || seen.ticked) continue; // ticked once only; your untick wins
    seen.ticked = true;
    const task = seen.taskId ? taskById(seen.taskId) : null;
    if (task && task.status !== 'done' && !task.archived) out.ticked.push(task.id);
  }

  // Forget decisions about things no feed has mentioned in a long while.
  for (const [id, seen] of Object.entries(inbox.seen)) {
    if (!inFeed.has(id) && (seen.last || seen.at || 0) < now - FORGET_AFTER) delete inbox.seen[id];
  }
  inbox.decided = inbox.decided.filter((d) => d.at > now - 3 * 864e5);

  // Today's tidings from this feed replace its earlier ones (keeping which you
  // made into tasks); any edition from another day is forgotten.
  inbox.tidings ||= {};
  const today = localStamp(now).slice(0, 10);
  if (feed.tidings) {
    const day = localStamp(feed.generatedAt || now).slice(0, 10);
    const old = inbox.tidings[key];
    const made = new Map((old && old.day === day ? old.items : []).map((t) => [t.id, t.made]));
    inbox.tidings[key] = { day, generatedAt: feed.generatedAt || now, items: feed.tidings.map((t) => ({ ...t, made: made.get(t.id) || '' })) };
  }
  for (const [k, ed] of Object.entries(inbox.tidings)) if (ed.day !== today) delete inbox.tidings[k];

  const counts = out.same && before ? { added: before.added, left: before.left, ticked: before.ticked } : { added: out.added, left: out.left, ticked: out.ticked.length };
  inbox.feeds[key] = {
    key,
    owner: feed.owner,
    project: feed.project,
    generatedAt: feed.generatedAt,
    readAt: out.same && before ? before.readAt : now,
    checkedAt: now,
    modified: modified || before?.modified || 0,
    source,
    place: place || (source === before?.source ? before?.place : '') || '',
    ...counts,
  };
  return out;
}

/** Letters still recent enough to count; the rest wait in the fold. */
export const isFresh = (letter, now = Date.now()) => now - letter.arrived < FRESH_DAYS * 864e5;
