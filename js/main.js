// Old Possum’s Book of Productivity: wires the timer, your buddy (the possum,
// or a beast you've earned), the planner and buddy rooms together.
//
// Three screens, picked from the timer:
//   idle  – not started (or paused): choose what you're working on
//   work  – focusing: your buddy writing, the time, this session's tasks, and friends shown quietly
//   break – the fun opens up: level, a break idea, friends and chat
// Anything that would interrupt you while working (reminders, paws, chat,
// people joining) waits and shows up on your break.
//
// What kind of time it is (picked on the idle and break screens): classic,
// deep focus (counts up, soft bells, rest sized to the work) or a meeting
// (counts up, silent, Do Not Disturb if Quiet my Mac is on). Deep focus and
// meetings keep their own clock, apart from a room's shared one.

import { state, update, on, currentCategory, todayStats, liveStreak, xpForNext, BREAK_IDEAS, setReadOnly } from './store.js';
import { Timer, PHASES, MODES } from './timer.js';
import { play, hush } from './sound.js';
import { $, $$, el, fmtClock, daysBetween, dayKey, pick, icon, inscribe, cleanText, clamp } from './util.js';
import { initSettings } from './ui/settings.js';
import { initPlanner } from './ui/planner-view.js';
import { initSession } from './ui/session.js';
import { initCards } from './ui/cards-view.js';
import { initPig } from './ui/pig-view.js';
import { pourIntoNotes } from './pig.js';
import { initWindowDrag } from './window-drag.js';
import { startInbox, bringIn } from './inbox.js';
import { postNoteText, reportBrought } from './ui/post-view.js';
import * as cards from './cards.js';
import { toast } from './ui/toast.js';
import { createScene, buddyPreview, buddyFace } from './scene/scene.js';
import { beastShort } from './coats.js';
import { BuddyRoom, newRoomCode, parseRoomCode, inviteLink } from './room.js';
import { initPip } from './pip.js';
import { isMac, send as sendMac, onCommand, shareState } from './native.js';
import { sessionTasks, currentSessionTask, nextSessionTask, setStatus, startSession, dueReminders, markReminded, archiveOld, taskById, addTask, addToSession } from './planner.js';

const USER_REASONS = new Set(['start', 'pause', 'reset', 'skip', 'phase']);

// ── Theme ───────────────────────────────────────────────────────────────────
function applyTheme() {
  if (state.theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = state.theme;
}
applyTheme();
on('theme', applyTheme);

// ── One window at a time ────────────────────────────────────────────────────
const STEAL_KEY = 'pomocat:take-over';
let inactive = false;
function stepAside() {
  if (inactive) return;
  inactive = true;
  setReadOnly();
  if (room) leaveRoom(true);
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  document.body.append(
    el('div', { class: 'elsewhere', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'elsewhereTitle' },
      el('div', { class: 'card' },
        el('h2', { id: 'elsewhereTitle' }, 'The app is open in another window'),
        el('p', {}, 'To keep your timer and tasks from getting mixed up, only one window runs at a time.'),
        el('button', { class: 'btn btn-main', type: 'button', onclick: () => { sessionStorage.setItem(STEAL_KEY, '1'); location.reload(); } }, 'Use it here instead'))),
  );
}
if (navigator.locks) {
  const takeOver = sessionStorage.getItem(STEAL_KEY) === '1';
  sessionStorage.removeItem(STEAL_KEY);
  navigator.locks
    .request('pomocat-app', takeOver ? { steal: true } : { ifAvailable: true }, (lock) => {
      if (!lock) return stepAside();
      return new Promise(() => {});
    })
    .catch(() => stepAside());
}

// ── Core objects ────────────────────────────────────────────────────────────
const timer = new Timer();
const finishedAway = timer.restore();
let room = null;
let hiddenSince = document.hidden ? Date.now() : 0;
let lastStatus = null;
let lastScreen = null;
let postNoteShown = false;
let breakIdea = pick(BREAK_IDEAS);

const scene = createScene($('#scene'), { onBuddyClick: () => pet() });
const buddy = () => beastShort(state.profile.beast);
const pip = initPip({
  timer,
  buddies: () => room?.peers.size || 0,
  task: () => currentSessionTask(),
  next: () => nextSessionTask(),
  complete: (id) => completeFromMini(id),
  look: () => ({ beast: state.profile.beast, coat: state.profile.coat, status: myStatus(), backdrop: state.scene.backdrop }),
});
// Finishing tasks tells the room (on their break).
function finishedTasks(titles) {
  tellBuddies(titles);
}
const planner = initPlanner({ onFinished: finishedTasks });
const session = initSession({ onFinished: finishedTasks, onOpenTask: (id) => planner.edit(id) });
const cardsView = initCards();

// ── Status ──────────────────────────────────────────────────────────────────
const onBreak = () => timer.phase === 'short' || timer.phase === 'long';

function screen() {
  if (onBreak()) return 'break';
  return timer.running ? 'work' : 'idle'; // a running meeting gets the calm work screen
}

function myStatus() {
  if (timer.running) return timer.phase === 'meeting' ? 'meeting' : timer.phase === 'focus' ? 'focus' : 'break';
  if (document.hidden && hiddenSince && Date.now() - hiddenSince > 5 * 60e3) return 'away';
  if (onBreak()) return 'break';
  if (timer.remaining < timer.total - 1000) return 'paused';
  return 'idle';
}

const currentTaskText = () => currentSessionTask()?.title || '';
// The timesheet notes the project and the task you're on.
timer.describe = () => ({ project: state.category, task: timer.phase === 'meeting' ? '' : currentTaskText() });

/** Ticked off in the mini player: done, and it moves on to the next in this session. */
function completeFromMini(id) {
  const t = currentSessionTask();
  if (!t || (id && t.id !== id)) return; // it changed in the meantime: don't tick the wrong one
  const titles = setStatus(t.id, 'done');
  if (titles.length) finishedTasks(titles);
}

function myPresence() {
  const cat = currentCategory();
  const share = state.room.shareTask;
  return {
    name: state.profile.name || 'A buddy',
    beast: state.profile.beast,
    coat: state.profile.coat,
    status: myStatus(),
    phase: timer.phase,
    running: timer.running,
    remaining: Math.round(timer.remaining),
    category: share ? cat.name : '',
    prop: cat.prop,
    task: share ? currentTaskText() : '',
    sessions: todayStats().sessions,
    follow: state.room.follow,
    countsUp: timer.countsUp, // deep focus or a meeting: no "minutes left" to show
  };
}

let presenceQueued = false;
function sharePresence() {
  if (!room || presenceQueued) return;
  presenceQueued = true;
  setTimeout(() => { presenceQueued = false; room?.sendPresence(); }, 150);
}

// ── Holding things until your break ─────────────────────────────────────────
const working = () => screen() === 'work';

function hold(text, { sound } = {}) {
  if (working()) {
    update('held', (s) => { s.held.push({ text, at: Date.now() }); s.held = s.held.slice(-30); });
    return;
  }
  if (sound) play(sound);
  toast(text, { timeout: 4500 });
}

// What you fed the pig during the session goes on the Notes page once it's
// over. On a break that's said in "While you focused"; otherwise in a toast.
function handOverPigThoughts(s) {
  const moved = pourIntoNotes().map((t) => t.text);
  if (!moved.length) return;
  const shown = moved.length > 3 ? `${moved.slice(0, 3).join('; ')} and ${moved.length - 3} more` : moved.join('; ');
  const line = `The pig put ${moved.length === 1 ? 'this' : `these ${moved.length}`} on your Notes page: ${shown}`;
  if (s === 'break') update('held', (st) => { st.held.push({ text: line, at: Date.now() }); st.held = st.held.slice(-30); });
  else toast(line, { timeout: 6000 });
}

function renderHeld() {
  const box = $('#heldBox');
  box.replaceChildren(state.held.length
    ? el('ul', {}, ...state.held.map((h) => el('li', {}, h.text)))
    : el('p', { class: 'none' }, 'Nothing waited for you. A quiet session.'));
}

// ── Letters in the post ─────────────────────────────────────────────────────
// Said once a day at most, and only when you're choosing what to do next:
// before you start, or when a break has ended. Never during focus, never as a
// break begins (a break is for getting away from work).
function renderPostNote(s) {
  const text = s === 'idle' && state.inbox.noted !== dayKey() ? postNoteText() : '';
  postNoteShown = !!text;
  $('#postNote').hidden = !text;
  $('#postNoteText').textContent = text;
}
const openPost = () => planner.open('post');
$('#openPost').addEventListener('click', openPost);
on('inbox', () => renderPostNote(screen()));

// A feed file dropped anywhere on the page comes in as letters. (Without this,
// the browser would open the file in place of Old Possum.)
const carriesFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', (e) => { if (carriesFiles(e)) e.preventDefault(); });
document.addEventListener('drop', async (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  const files = [...e.dataTransfer.files].filter((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
  if (!files.length) return toast('Old Possum takes task inbox files here: they end in _possum_inbox.json.');
  const results = [];
  for (const file of files) {
    try {
      results.push(bringIn(await file.text(), { name: file.name, source: 'file' }));
    } catch (err) {
      results.push({ error: err.message, name: file.name });
    }
  }
  reportBrought(results, openPost);
});

// ── Fitting the page ────────────────────────────────────────────────────────
// The header can wrap and the timer block changes height with the screen, so
// measure them: the timer sits under the header, the buddy under the timer.
function fitLayout() {
  const topH = $('.topbar').offsetHeight;
  const root = document.documentElement.style;
  root.setProperty('--top-h', `${topH}px`);
  root.setProperty('--timer-bottom', `${Math.ceil(36 + topH + $('#timerCard').offsetHeight)}px`);
}
const fitter = new ResizeObserver(fitLayout);
fitter.observe($('.topbar'));
fitter.observe($('#timerCard'));
addEventListener('resize', fitLayout);

// ── Screen + scene ──────────────────────────────────────────────────────────
function renderScreen() {
  const s = screen();
  document.body.dataset.state = s;
  document.body.dataset.phase = timer.phase;
  document.body.dataset.backdrop = state.scene.backdrop;
  scene.update({ beast: state.profile.beast, coat: state.profile.coat, status: myStatus() });
  inscribe($('#caption'), captionFor(s));
  hush(timer.phase === 'meeting' && timer.running);
  syncQuiet();
  renderModes();

  if (s !== lastScreen) {
    const prev = lastScreen;
    lastScreen = s;
    session.closePopover();
    if (s === 'work') {
      scene.hush();
      update('held', (st) => { st.held = []; });
      // You saw the note about letters and started anyway: that's it for today.
      if (postNoteShown) update('inbox', (st) => { st.inbox.noted = dayKey(); });
    }
    if (prev === 'work') handOverPigThoughts(s);
    if (prev === 'work' && state.held.length) {
      play('chat');
      toast(state.held.length === 1 ? 'One thing waited for your break.' : `${state.held.length} things waited for your break.`, { timeout: 4000 });
    }
    if (s === 'break') {
      breakIdea = pick(BREAK_IDEAS);
      if (state.catTalks) setTimeout(() => { if (screen() === 'break') scene.say(pick(['Tea time.', 'Nice work. Stretch with me?', 'Quill down. Break!', 'You earned this one.']), 7000); }, 900);
    }
    if (s === 'idle' && prev && state.catTalks && Math.random() < 0.6) {
      setTimeout(() => { if (screen() === 'idle') scene.say(pick(['What are we working on next?', 'Ready when you are.', 'One small step, then another.']), 7000); }, 700);
    }
    renderFriends();
  }
  $('#breakIdea').textContent = breakIdea;
  renderHeld();
  renderPostNote(s);
  pip.update();
  tellMac();
}

function renderTimer() {
  const clock = fmtClock(timer.countsUp ? timer.elapsed : timer.remaining);
  $('#time').textContent = clock;
  $('#phaseLabel').textContent = timer.label;
  $('#plannerClock').replaceChildren(timer.label, el('b', {}, clock));
  $('#startBtn').textContent = timer.toggleLabel;
  // Skip, or for deep focus and meetings, "Rest now" / "End meeting" once started.
  const skip = $('#skipBtn');
  skip.textContent = timer.skipLabel;
  skip.title = timer.countsUp ? (timer.phase === 'meeting' ? 'End the meeting' : 'Stop and rest, sized to what you worked') : 'Skip to the next phase';
  skip.setAttribute('aria-label', skip.title);
  skip.hidden = timer.countsUp && timer.fresh;
  const every = timer.durations().longEvery || 4;
  const filled = timer.phase === 'long' ? every : timer.cycle % every;
  const cycle = $('#cycle');
  if (cycle.childElementCount !== every) cycle.replaceChildren(...Array.from({ length: every }, () => el('span')));
  [...cycle.children].forEach((d, i) => d.classList.toggle('on', i < filled));
  cycle.setAttribute('aria-label', `${filled} of ${every} focus sessions before a long break`);
  cycle.hidden = timer.deep || timer.phase === 'meeting'; // long breaks are a classic thing
  document.title = timer.running ? `${clock} ${timer.label} | Old Possum` : 'Old Possum’s Book of Productivity';
  tellMac();
}

function captionFor(s) {
  const task = currentTaskText();
  const fresh = timer.fresh;
  const { bell, limit } = state.deep;
  if (timer.phase === 'meeting') {
    if (s === 'work') return `In a meeting. Your ${buddy()} is keeping quiet.`;
    return fresh ? `Ready for your meeting. Your ${buddy()} will keep quiet.` : 'Meeting paused.';
  }
  if (s === 'work' && timer.deep) {
    if (timer.limitRung) return `Past ${limit} minutes. Rest at the next stopping point.`;
    return task ? `${task}. A soft bell every ${bell} minutes.` : `Deep focus. A soft bell every ${bell} minutes.`;
  }
  if (s === 'work') return task ? `${task}. Your ${buddy()} is writing too.` : `Focus time. Your ${buddy()} is writing too.`;
  if (s === 'break') {
    const mins = Math.round(timer.total / 60e3);
    if (!timer.running && timer.restFrom === 'deep' && fresh) return `Rest for ${mins} minutes: one for every five you worked.`;
    if (!timer.running && timer.restFrom === 'meeting' && fresh) return `A long meeting. Take ${mins} before the next thing.`;
    return timer.running ? `Break. Your ${buddy()} has put its quill down.` : 'Break time. Start it when you’re ready.';
  }
  if (!fresh) return `Paused. Your ${buddy()} is waiting for you.`;
  if (timer.deep) return `No set end. A soft bell every ${bell} minutes, and a reminder to rest at ${limit}.`;
  return 'Ready when you are.';
}

// ── What kind of time it is ─────────────────────────────────────────────────
// Classic and deep focus are how you work until you change them; a meeting is
// one-off, and afterwards you're back to how you were working.
const MODE_CHOICES = [['classic', 'Classic'], ['deep', 'Deep focus'], ['meeting', 'Meeting']];
function renderModes() {
  const box = $('#modes');
  const chosen = timer.phase === 'meeting' ? 'meeting' : state.mode;
  if (!box.childElementCount) {
    box.append(...MODE_CHOICES.map(([id, name]) => el('button', {
      class: 'mode', type: 'button', role: 'radio', dataset: { mode: id }, onclick: () => chooseMode(id),
    }, name)));
  }
  for (const b of box.children) b.setAttribute('aria-checked', String(b.dataset.mode === chosen));
}

function chooseMode(id) {
  if (id === 'meeting') {
    if (timer.phase === 'meeting') return;
    timer.release();
    timer.setPhase('meeting');
    return;
  }
  if (!MODES[id]) return;
  const switched = state.mode !== id;
  update('mode', (s) => { s.mode = id; });
  if (id === 'deep') timer.release();
  // On a break, the next focus is the new kind; otherwise start afresh in it.
  if (timer.phase === 'meeting' || (switched && !onBreak())) timer.setPhase('focus');
  else renderScreen();
  rejoinRoomClock();
}

// Inside the Mac app: the menu-bar countdown and the floating scene window.
function tellMac() {
  if (!isMac) return;
  shareState({
    phase: timer.phase,
    phaseLabel: timer.label,
    running: timer.running,
    fresh: timer.fresh,
    remaining: Math.round(timer.remaining),
    endsAt: timer.running ? Date.now() + timer.remaining : 0,
    // deep focus and meetings count up from total - remaining
    countsUp: timer.countsUp,
    total: timer.total,
    toggleLabel: timer.toggleLabel,
    skipLabel: timer.skipLabel,
    task: currentTaskText(),
    taskId: currentSessionTask()?.id || '',
    next: nextSessionTask()?.title || '',
    // for the menu bar's menu: this session's tasks, and the timer lengths (minutes)
    session: sessionTasks().slice(0, 10).map((t) => ({ id: t.id, title: t.title, done: t.status === 'done' })),
    durations: { focus: state.timer.focus, short: state.timer.short, long: state.timer.long },
    beast: state.profile.beast,
    coat: state.profile.coat,
    status: myStatus(),
    backdrop: state.scene.backdrop,
    buddies: room?.peers.size || 0,
  });
}
// Quiet my Mac: Do Not Disturb (through the person's own shortcuts) while a
// meeting runs, and, unless they chose meetings only, while they focus.
let quietNow = null;
function syncQuiet() {
  if (!isMac) return;
  const q = state.quiet;
  const want = !!(q.on && timer.running && (timer.phase === 'meeting' || (!q.meetingsOnly && timer.phase === 'focus')));
  if (want === quietNow) return;
  quietNow = want;
  sendMac({ type: 'quiet', on: want, onName: q.onName, offName: q.offName });
}
on('quiet', () => { quietNow = null; syncQuiet(); });

onCommand('toggle', () => timer.toggle());
onCommand('skip', () => timer.skip());
onCommand('completeTask', (id) => completeFromMini(id));
// From the menu bar's menu (Mac app): add a task to this session, tick one off or
// back on, and change how long focus and breaks are.
onCommand('addTask', (title) => {
  const clean = cleanText(title, 120);
  if (!clean) return;
  const t = addTask({ title: clean, status: screen() === 'work' ? 'doing' : 'todo' });
  addToSession(t.id);
});
onCommand('toggleTask', (id) => {
  const t = taskById(id);
  if (!t || !state.session.taskIds.includes(id)) return;
  const titles = setStatus(id, t.status === 'done' ? 'doing' : 'done');
  if (titles.length) finishedTasks(titles);
});
const LIMITS = { focus: [1, 240], short: [1, 60], long: [1, 120] };
onCommand('setDuration', (arg) => {
  const range = LIMITS[arg?.which];
  if (!range) return;
  update('timer', (s) => { s.timer[arg.which] = clamp(Math.round(+arg.minutes || 0), ...range); });
  timer.refreshDurations();
});
on('timer', tellMac); // lengths changed: the menu shows the new ones

// Level, streak, and how far to the next level.
function roman(n) {
  const marks = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, m] of marks) while (n >= v) { out += m; n -= v; }
  return out || 'I';
}
function renderProgress() {
  const lvl = state.stats.level;
  const need = xpForNext(lvl);
  const left = Math.max(0, Math.ceil(need - state.stats.xp));
  const streak = liveStreak();
  $('#levelNote').textContent = `${left} more ${left === 1 ? 'minute' : 'minutes'} of focus to level ${lvl + 1}.`;
  // Five lozenges in the header, inked in as the level fills.
  const share = Math.max(0, Math.min(1, state.stats.xp / need));
  const inked = Math.floor(share * 5 + 0.0001);
  $('#levelChip').textContent = `Level ${roman(lvl)}`;
  $('#streakChip').textContent = streak === 0 ? 'A fresh start' : streak === 1 ? 'One day running' : `${streak} days running`;
  $('#levelBar').innerHTML = Array.from({ length: 5 }, (_, i) => {
    const x = 7 + i * 15;
    return `<path d="M${x} 1.6 L${x + 5.6} 7.2 L${x + 0.3} 12.6 L${x - 5.4} 6.8 Z" class="${i < inked ? 'on' : ''}"/>`;
  }).join('');
  $('#levelBar').setAttribute('aria-label', `Level ${lvl}, ${Math.round(share * 100)} percent of the way to level ${lvl + 1}`);
}
on('stats', renderProgress);

function renderCountdown() {
  const box = $('#countdown');
  const { on: enabled, label, date } = state.countdown;
  if (!enabled || !date) return void (box.hidden = true);
  const days = daysBetween(dayKey(), date);
  const what = label || 'Deadline';
  box.hidden = false;
  box.textContent = days > 0 ? `${what} in ${days} day${days === 1 ? '' : 's'}` : days === 0 ? `${what} is today` : `${what} was ${-days} day${days === -1 ? '' : 's'} ago`;
}
on('countdown', renderCountdown);

// ── Timer controls ──────────────────────────────────────────────────────────
$('#startBtn').addEventListener('click', () => timer.toggle());
$('#resetBtn').addEventListener('click', () => timer.reset());
$('#skipBtn').addEventListener('click', () => timer.skip());

timer.addEventListener('change', (e) => {
  const reason = e.detail.reason;
  if (reason === 'start' && timer.phase === 'focus') {
    startSession();
    if (cards.beginFocus()) toast('Double Ink: this session counts twice toward your level.', { timeout: 4500 });
  }
  if (timer.phase !== 'focus') cards.endFocus();
  renderTimer();
  renderScreen();
  pip.update();
  if (room && sharesClock() && USER_REASONS.has(reason)) room.shareTimer(timer.snapshot(), timer.durations());
  sharePresence();
});

timer.addEventListener('complete', (e) => {
  const { phase, next, cards: counts } = e.detail;
  if (phase === 'meeting') {
    // No bell: you ended it yourself. A long one is followed by a break, offered.
    if (next === 'short') toast(`That was a long meeting. Take ${Math.round(timer.total / 60e3)} minutes before the next thing?`, { action: 'Start break', onAction: () => timer.start(), timeout: 10000 });
    rejoinRoomClock();
    return;
  }
  if (phase === 'focus') {
    play(next === 'long' ? 'long' : 'break');
    notify(next === 'long' ? 'Long break time' : 'Break time', breakIdea);
    // Every fourth finished session earns a card; that break opens with it.
    // A long deep focus counts as more than one.
    cards.endFocus();
    let won = false;
    for (let i = 0; i < counts; i++) won = cards.sessionDone() || won;
    if (won) setTimeout(() => cardsView.offer(), 900);
  } else {
    play('focus');
    toast('Break’s over. Ready when you are.');
    notify('Back to focus', `Your ${buddy()} is picking up its quill.`);
  }
});

// Deep focus: a soft bell now and then (two on the hour), so time never slips
// by unseen; at your limit, three strikes and a reminder to rest.
timer.addEventListener('bell', (e) => play(e.detail.minutes % 60 === 0 ? 'hour' : 'bell'));
timer.addEventListener('limit', (e) => {
  const mins = e.detail.minutes;
  play('limit');
  toast(`That’s ${mins} minutes of deep focus. Rest at the next stopping point.`, { action: 'Rest now', onAction: () => timer.finish(), timeout: 15000 });
  notify(`${mins} minutes of deep focus`, 'Time to rest when you reach a stopping point.');
  renderScreen();
});

function notify(title, body) {
  // In the Mac app: a macOS notification whenever the app isn't in front.
  if (isMac) {
    if (state.notify && (document.hidden || !document.hasFocus())) sendMac({ type: 'notify', title, body });
    return;
  }
  if (!state.notify || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, icon: 'assets/icons/icon-192.png', tag: 'pomocat' });
  } catch {
    /* some platforms only allow notifications from a service worker */
  }
}

on('levelup', (level) => {
  if (working()) return hold(`You reached level ${level}.`);
  play('levelup');
  toast(`Level ${level}! Your ${buddy()} is proud of you.`, { timeout: 6000 });
});

on('streakMilestone', (days) => hold(`${days} days running.`));
on('shieldUsed', () => hold('Your Streak Shield kept your streak going through a missed day.'));

// ── Working on (project) ────────────────────────────────────────────────────
function renderCategories() {
  const sel = $('#category');
  sel.replaceChildren(...state.categories.map((c) => el('option', { value: c.id, selected: c.id === state.category }, c.name)));
}
$('#category').addEventListener('change', (e) => {
  timer.settle(); // time so far goes to the old project, in stats and the timesheet
  update('category', (s) => { s.category = e.target.value; });
  timer.changed('category');
});
on('category', () => { renderCategories(); renderScreen(); sharePresence(); });
on('categories', () => { renderCategories(); renderScreen(); sharePresence(); });
on('tasks', () => { renderScreen(); sharePresence(); if (timer.running) timer.noteTask(currentTaskText()); });
on('held', renderHeld);

// ── Planner ─────────────────────────────────────────────────────────────────
$('#plannerBtn').addEventListener('click', () => planner.open());
$$('[data-open-planner]').forEach((b) => b.addEventListener('click', () => planner.open(b.dataset.openPlanner)));

// Reminders: shown now, or held until your break if you're focusing.
function checkReminders() {
  const due = dueReminders();
  if (!due.length) return;
  markReminded(due.map((t) => t.id));
  for (const t of due) {
    if (working()) hold(`Reminder: ${t.title}`);
    else {
      play('chat');
      toast(`Reminder: ${t.title}`, { action: 'Open', onAction: () => planner.edit(t.id), timeout: 8000 });
      notify('Reminder', t.title);
    }
  }
}

// Tell buddies (on their break) when you finish something.
function tellBuddies(titles) {
  if (!room || !state.room.shareTask) return;
  for (const title of titles) room.sendNews(`finished “${title}”`);
}

// ── Your buddy ──────────────────────────────────────────────────────────────
let lastPet = 0;
const PET_LINES = {
  possum: ['Hm? Oh, hello.', 'A pat! Back to the book?', 'Grinning, as ever.', 'Still awake. Promise.'],
  cat: ['prrr…', 'Purr. Back to work?', 'Mrrp!', 'Head boop accepted.'],
};
function pet() {
  if (Date.now() - lastPet < 1500) return;
  lastPet = Date.now();
  scene.heart();
  if (!working()) scene.say(pick(PET_LINES[state.profile.beast] || PET_LINES.possum), 3500);
}
on('profile', () => { renderScreen(); sharePresence(); renderFriends(); });

// ── Ambience ────────────────────────────────────────────────────────────────
function timeOfDay() {
  if (state.scene.time !== 'auto') return state.scene.time;
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  if (h >= 5.5 && h < 8) return 'dawn';
  if (h >= 8 && h < 17.5) return 'day';
  if (h >= 17.5 && h < 20) return 'dusk';
  return 'night';
}
const applyAmbience = () => scene.ambience({ time: timeOfDay(), weather: state.scene.weather });
on('scene', () => { applyAmbience(); renderScreen(); });

// ── Buddy rooms ─────────────────────────────────────────────────────────────
const roomDialog = $('#roomDialog');
let unread = 0;
const pawTimes = new Map();
const STATUS_LINE = { focus: 'focusing', break: 'on a break', paused: 'paused', idle: 'hanging out', away: 'away', meeting: 'in a meeting' };

/** Share and follow the room's clock: classic only. Deep focus and meetings keep their own. */
const sharesClock = () => state.room.follow && state.mode === 'classic' && timer.phase !== 'meeting';

/** Back from a meeting or deep focus: pick up the room's clock again, if following it. */
function rejoinRoomClock() {
  if (room?.timerState && sharesClock()) timer.apply(room.liveTimer(), room.timerState.durations);
  renderSync();
}

function openRoomDialog(prefill = '') {
  $('#roomName').value = state.profile.name;
  $('#joinInput').value = prefill;
  renderRoomDialog();
  if (!roomDialog.open) roomDialog.showModal();
  if (!room && !state.profile.name) $('#roomName').focus();
}
$('#roomBtn').addEventListener('click', () => openRoomDialog());
$('#roomName').addEventListener('input', (e) => update('profile', (s) => { s.profile.name = e.target.value.trim().slice(0, 24); }));

function needName() {
  if (state.profile.name) return false;
  $('#roomName').focus();
  toast('Add your name first so buddies know who you are.');
  return true;
}

$('#createRoom').addEventListener('click', () => { if (!needName()) joinRoom(newRoomCode(), true); });
$('#joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = parseRoomCode($('#joinInput').value);
  if (!code) return toast('That doesn’t look like a room code or invite link.');
  if (!needName()) joinRoom(code);
});
$('#leaveRoom').addEventListener('click', () => { leaveRoom(); roomDialog.close(); });
$('#copyInvite').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#inviteLink').value);
    toast('Invite link copied. Send it to a friend.');
  } catch {
    $('#inviteLink').select();
    toast('Press ⌘C or Ctrl+C to copy.');
  }
});
$('#shareTask').addEventListener('change', (e) => { update('room', (s) => { s.room.shareTask = e.target.checked; }); sharePresence(); });
$('#followToggle').addEventListener('change', (e) => {
  update('room', (s) => { s.room.follow = e.target.checked; });
  if (e.target.checked && room?.timerState && sharesClock()) timer.apply(room.liveTimer(), room.timerState.durations);
  else if (!e.target.checked) {
    timer.release();
    timer.refreshDurations();
    toast('Using your own timer. Buddies still see how you’re doing.');
  }
  renderSync();
  sharePresence();
});

async function joinRoom(code, created = false) {
  if (room) leaveRoom(true);
  const r = new BuddyRoom(code, myPresence);
  room = r;
  r.getLiveTimer = () => (sharesClock() ? timer.snapshot() : null);
  const listen = (type, fn) => r.addEventListener(type, (e) => { if (room === r) fn(e); });

  listen('status', renderRoomStatus);
  listen('peers', () => { renderFriends(); renderRoomStatus(); });
  listen('join', (e) => hold(`${e.detail.name} joined the room.`, { sound: 'join' }));
  listen('leave', (e) => hold(`${e.detail.name} left.`));
  listen('timer', (e) => {
    if (!sharesClock()) return renderSync();
    const t = e.detail;
    const wasRunning = timer.running;
    timer.apply(t, t.durations);
    renderSync();
    const who = r.peers.get(t.from)?.name;
    if (who && t.running !== wasRunning && !working()) toast(t.running ? `${who} started the room timer` : `${who} paused the room timer`, { timeout: 3000 });
  });
  listen('chat', (e) => {
    appendChat(e.detail);
    unread += 1;
    renderBadge();
    if (!working()) play('chat');
  });
  listen('news', (e) => hold(`${e.detail.name} ${e.detail.text}.`));
  listen('paw', (e) => {
    const { to, name } = e.detail;
    if (to !== r.selfId) return;
    if (working()) return hold(`${name} sent you a paw.`);
    scene.heart();
    play('paw');
    toast(`${name} sent you a paw`, { timeout: 3000 });
  });

  update('room', (s) => { s.room.last = code; });
  history.replaceState(null, '', `#room=${encodeURIComponent(code)}`);
  renderRoomDialog();
  renderRoomStatus();
  $('#syncRow').hidden = false;
  $('#chatLog').replaceChildren(el('p', { class: 'hint' }, 'Chat is quiet. A quick “hi, working on X” goes a long way.'));
  renderFriends();
  renderSync();

  try {
    await r.join();
  } catch (err) {
    if (room === r) leaveRoom(true);
    toast(err.message || 'Couldn’t join the room.');
    return;
  }
  if (room !== r) return;
  if (created) {
    toast('Room ready. Copy the invite link and send it to a friend.');
    if (sharesClock() && (timer.running || timer.remaining < timer.total)) r.shareTimer(timer.snapshot(), timer.durations());
  } else if (roomDialog.open) roomDialog.close();
}

function leaveRoom(quiet = false) {
  if (!room) return;
  room.leave();
  room = null;
  timer.release();
  timer.refreshDurations();
  history.replaceState(null, '', location.pathname + location.search);
  $('#syncRow').hidden = true;
  unread = 0;
  renderBadge();
  renderRoomDialog();
  renderRoomStatus();
  renderFriends();
  if (!quiet) toast('You left the room.');
}

function renderRoomDialog() {
  $('#roomOut').hidden = !!room;
  $('#roomIn').hidden = !room;
  if (room) {
    $('#inviteLink').value = inviteLink(room.code);
    $('#roomCode').textContent = room.code;
    $('#shareTask').checked = state.room.shareTask;
  }
}

function renderRoomStatus() {
  const btn = $('#roomBtn');
  btn.classList.toggle('live', !!room);
  const n = room?.peers.size || 0;
  btn.querySelector('.label').textContent = room ? (n ? `${n + 1} in the room` : 'Room: just you') : 'Buddy room';
  if (!room) return;
  const text = {
    connecting: 'Connecting…',
    waiting: 'Connected. Waiting for buddies: share the link below.',
    connected: `${n + 1} of you studying together`,
    offline: 'Can’t reach the matchmaking relays. Check your connection; it keeps retrying.',
  }[room.status === 'connected' && !n ? 'waiting' : room.status];
  $('#roomStatus').textContent = text;
  $('#roomStatusDot').className = `dot ${room.status === 'connected' ? 'ok' : room.status === 'offline' ? 'bad' : 'wait'}`;
}

function renderSync() {
  $('#followToggle').checked = state.room.follow;
  const t = room?.timerState;
  const d = t?.durations;
  $('#syncNote').textContent = !room ? ''
    : timer.phase === 'meeting' ? 'In a meeting your clock steps out of the room’s, and rejoins after.'
    : state.mode === 'deep' ? 'Deep focus keeps its own clock. The room sees you’re focusing.'
    : state.room.follow
      ? t ? `Everyone focuses and breaks together (${d.focus} and ${d.short} min).` : 'Start the timer and buddies who join will follow it.'
      : 'You’re on your own timer.';
}

// Friends, on the left: quiet faces while you work; paws and chat on breaks.
function renderFriends() {
  const peers = room ? [...room.peers.entries()] : [];
  $('#roomSide').hidden = !room;
  const box = $('#roomPeople');
  if (!room) return void box.replaceChildren();
  if (!peers.length) return void box.replaceChildren(el('p', { class: 'hint' }, 'No one else yet. Share the invite link from Buddy room.'));
  box.replaceChildren(...peers.map(([id, p]) => {
    const focusing = p.status === 'focus' || p.status === 'meeting'; // paws wait for either
    const mins = Math.ceil((p.remaining || 0) / 60e3);
    // Deep focus and meetings have no set end: just say what they're doing.
    const bits = [p.status === 'focus' && mins && mins <= 240 && !p.countsUp ? `focusing, ${mins} min left` : STATUS_LINE[p.status]];
    if (p.category && focusing) bits.push(p.category);
    if (p.task) bits.push(p.task);
    return el('div', { class: `person${p.status === 'away' ? ' away' : ''}` },
      el('div', { class: 'medal', 'aria-hidden': 'true' }, buddyFace(p.beast, p.coat, { size: 74 })),
      el('div', { class: 'who' },
        el('div', { class: 'nm' }, p.name),
        el('div', { class: 'st' }, bits.join(', ')),
        el('button', {
          class: 'tab-btn paw-btn', type: 'button',
          title: focusing ? `${p.name} will see it on their break` : `Send ${p.name} a paw`,
          onclick: () => sendPaw({ id, name: p.name, focusing }),
        }, focusing ? 'Paw waits for their break' : 'Send a paw')));
  }));
}

function sendPaw(p) {
  if (!room) return;
  if (Date.now() - (pawTimes.get(p.id) || 0) < 3000) return;
  pawTimes.set(p.id, Date.now());
  room.sendPaw(p.id);
  play('paw');
  toast(p.focusing ? `Paw sent. ${p.name} will see it on their break.` : `You sent ${p.name} a paw`, { timeout: 2500 });
}

function appendChat(m) {
  const log = $('#chatLog');
  log.querySelector('.hint')?.remove();
  const when = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  log.append(el('div', { class: 'msg' }, el('b', {}, m.self ? 'You' : m.name), m.text, el('span', { class: 'when' }, when)));
  while (log.childElementCount > 150) log.firstElementChild.remove();
  log.scrollTop = 1e6;
}

function renderBadge() {
  const b = $('#chatBadge');
  b.hidden = !unread;
  b.textContent = unread > 9 ? '9+' : String(unread);
}
$('#friendsPanel').addEventListener('pointerenter', () => { unread = 0; renderBadge(); });
$('#chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#chatInput');
  const msg = room?.sendChat(input.value);
  if (msg) appendChat(msg);
  input.value = '';
});

// ── Settings ────────────────────────────────────────────────────────────────
initSettings({ timer, buddyPreview, openPost });

// ── The hungry pig ──────────────────────────────────────────────────────────
initPig({ working, hold });
initWindowDrag();
// Thoughts left with the pig from before (or from a session that ended while closed).
if (!working()) handOverPigThoughts(screen());

// ── Keyboard ────────────────────────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.querySelector('dialog[open]') || planner.isOpen || cardsView.isOpen() || !$('#planner').hidden) return;
  if (e.target.closest('input, textarea, select, button, [contenteditable]')) return;
  e.preventDefault();
  timer.toggle();
});

// ── Ticking ─────────────────────────────────────────────────────────────────
document.addEventListener('visibilitychange', () => {
  hiddenSince = document.hidden ? Date.now() : 0;
  timer.tick();
  renderTimer();
  sharePresence();
});

function loop() {
  if (inactive) return;
  timer.tick();
  renderTimer();
  pip.update();
}
try {
  const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 250);'], { type: 'text/javascript' })));
  ticker.onmessage = loop;
} catch {
  setInterval(loop, 250);
}

setInterval(() => {
  if (inactive) return;
  const s = myStatus();
  if (s !== lastStatus) { lastStatus = s; renderScreen(); sharePresence(); }
  applyAmbience();
  renderCountdown();
  checkReminders();
}, 20000);
setInterval(() => { if (!inactive) archiveOld(); }, 3600e3);

// ── Start up ────────────────────────────────────────────────────────────────
on('all', () => {
  applyTheme();
  renderCategories();
  renderCountdown();
  applyAmbience();
  timer.refreshDurations();
  renderTimer();
  renderScreen();
  renderProgress();
});

archiveOld();
renderCategories();
renderCountdown();
applyAmbience();
renderTimer();
renderScreen();
renderProgress();
lastStatus = myStatus();
setTimeout(checkReminders, 1500);
startInbox({ onPicked: (results) => reportBrought(results.length ? results : [{ error: `No task inbox files in “${state.inbox.folder}” yet. They end in _possum_inbox.json.` }], openPost) });

if (state._migrated) toast('Brought over your tasks, notes and stats from the old version.', { timeout: 7000 });
if (finishedAway) toast(`Your ${PHASES[finishedAway].toLowerCase()} finished while you were away.`, { timeout: 7000 });
if (!state.profile.name && !state._migrated) {
  setTimeout(() => toast('Welcome! Meet your possum, and add your name in Settings.', { action: 'Open', onAction: () => $('#settingsBtn').click(), timeout: 9000 }), 800);
}

const invited = parseRoomCode(location.hash);
if (invited) {
  if (state.profile.name) joinRoom(invited);
  else openRoomDialog(invited);
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
