// Pomodoro engine. Time is tracked with timestamps (not by counting ticks), so it
// stays accurate when the tab is in the background or the laptop sleeps, and it
// survives a page refresh.
//
// Two ways of working (state.mode), plus meetings:
//   classic   focus for a set time, then a break; every few, a long break
//   deep      focus with no set end: the clock counts up, a soft bell rings now
//             and then ('bell' event), one reminder at your limit ('limit'), and
//             when you stop, the rest is sized to the work
//   meeting   its own phase, started by hand: counts up, earns no XP, and is
//             followed by a short break if it ran long
// Each stretch of work (focus or meeting, from start to pause or end) is written
// to the timesheet log as it happens (store.logBlock).

import { state, save, creditFocus, completeSession, logBlock } from './store.js';
import { clamp } from './util.js';

export const PHASES = {
  focus: 'Focus',
  short: 'Short break',
  long: 'Long break',
  meeting: 'Meeting',
};

export const MODES = { classic: 'Classic', deep: 'Deep focus' };

/** Phases that are work: they count up a block in the timesheet. */
const WORK = new Set(['focus', 'meeting']);
/** Deep focus and meetings count up, to at most four hours. */
const CAP = 4 * 3600e3;
const MIN = 60000;

/** True only for real phase names (not inherited keys like "toString"). */
export const isPhase = (p) => typeof p === 'string' && Object.hasOwn(PHASES, p);

export class Timer extends EventTarget {
  constructor() {
    super();
    const r = state.run || {};
    this.override = null; // durations shared by a buddy room, when following it
    this.phase = isPhase(r.phase) ? r.phase : 'focus';
    this.cycle = r.cycle || 0;
    this.total = r.total || this.durationOf(this.phase);
    this.running = !!r.running;
    this.endsAt = r.endsAt || 0;
    this.remainingMs = r.remaining ?? this.total;
    this.lastAccount = r.lastAccount ?? null;
    this.pending = 0; // focused ms not yet credited to stats
    this.phaseFocus = r.phaseFocus || 0; // ms worked in the current focus or meeting phase
    this.rest = r.rest || 0; // a break sized to what came before it (deep focus, a long meeting), in ms
    this.restFrom = r.restFrom || ''; // 'deep' or 'meeting': what that break follows
    this.bells = r.bells || 0; // soft bells rung so far in this deep focus
    this.limitRung = !!r.limitRung; // the deep focus limit reminder has been given
    this.block = r.block || null; // the stretch of work being timed for the timesheet
    // What you're working on, for the timesheet (main.js fills in the task).
    this.describe = () => ({ project: state.category, task: '' });
  }

  get deep() {
    return state.mode === 'deep';
  }

  /** Deep focus and meetings show time spent, not time left. */
  get countsUp() {
    return this.phase === 'meeting' || (this.phase === 'focus' && this.deep);
  }

  get elapsed() {
    return Math.max(0, this.total - this.remaining);
  }

  get label() {
    return this.phase === 'focus' && this.deep ? 'Deep focus' : PHASES[this.phase];
  }

  get fresh() {
    return !this.running && this.remaining >= this.total - 500;
  }

  /** The main button's words. */
  get toggleLabel() {
    if (this.running) return 'Pause';
    if (!this.fresh) return 'Resume';
    if (this.phase === 'meeting') return 'Start meeting';
    if (this.phase === 'focus') return this.deep ? 'Start deep focus' : 'Start focus';
    return 'Start break';
  }

  /** The quiet button beside it: skip ahead, or end a phase that counts up. */
  get skipLabel() {
    if (this.phase === 'meeting') return 'End meeting';
    if (this.countsUp) return 'Rest now';
    return 'Skip';
  }

  durations() {
    return this.override || state.timer;
  }

  durationOf(phase) {
    if (phase === 'meeting' || (phase === 'focus' && this.deep)) return CAP;
    if (phase === 'short' && this.rest > 0) return this.rest;
    return Math.round((+this.durations()[phase] || 25) * 60000);
  }

  get remaining() {
    return this.running ? Math.max(0, this.endsAt - Date.now()) : this.remainingMs;
  }

  get progress() {
    return this.total ? 1 - this.remaining / this.total : 0;
  }

  /** Sessions a finished focus counts as: one, or for deep focus, one per focus length worked. */
  sessionsEarned() {
    if (this.phase !== 'focus') return 0;
    if (!this.deep) return this.countsAsSession() ? 1 : 0;
    const unit = Math.max(15, +state.timer.focus || 25) * MIN;
    return Math.round(this.phaseFocus / unit);
  }

  snapshot() {
    return {
      phase: this.phase,
      running: this.running,
      remaining: Math.round(this.remaining),
      total: this.total,
      cycle: this.cycle,
    };
  }

  /** Call once at startup. Returns the phase that finished while the app was closed, if any. */
  restore() {
    if (this.running && Date.now() >= this.endsAt) {
      const finished = this.phase;
      this.settle(this.endsAt);
      const earned = this.sessionsEarned();
      if (earned) completeSession(earned);
      this.advance(true, { allowAuto: false });
      return finished;
    }
    if (!this.running) this.lastAccount = null;
    return null;
  }

  persist() {
    state.run = {
      phase: this.phase,
      cycle: this.cycle,
      total: this.total,
      running: this.running,
      endsAt: this.endsAt,
      remaining: this.remainingMs,
      lastAccount: this.lastAccount,
      phaseFocus: this.phaseFocus,
      rest: this.rest,
      restFrom: this.restFrom,
      bells: this.bells,
      limitRung: this.limitRung,
      block: this.block,
    };
    save();
  }

  changed(reason) {
    this.openBlock();
    this.persist();
    this.dispatchEvent(new CustomEvent('change', { detail: { reason } }));
  }

  start(reason = 'start') {
    if (this.running) return;
    if (this.remainingMs <= 0) this.remainingMs = this.total;
    this.endsAt = Date.now() + this.remainingMs;
    this.running = true;
    this.lastAccount = Date.now();
    this.changed(reason);
  }

  pause(reason = 'pause') {
    if (!this.running) return;
    this.settle();
    this.remainingMs = Math.max(0, this.endsAt - Date.now());
    this.running = false;
    this.lastAccount = null;
    this.changed(reason);
  }

  toggle() {
    if (this.running) this.pause();
    else this.start();
  }

  reset() {
    this.settle();
    this.running = false;
    this.total = this.durationOf(this.phase);
    this.remainingMs = this.total;
    this.lastAccount = null;
    this.phaseFocus = 0;
    this.bells = 0;
    this.limitRung = false;
    this.changed('reset');
  }

  /** Skip ahead. A phase that counts up has no end of its own, so this ends it, as finished. */
  skip() {
    if (this.countsUp) return this.finish();
    this.settle();
    this.advance(false);
  }

  /** End deep focus or a meeting now, as if it had run its course. */
  finish() {
    if (!this.countsUp) return this.skip();
    if (this.running) {
      this.account();
      this.endsAt = Date.now();
    }
    this.complete();
  }

  setPhase(phase) {
    if (!isPhase(phase)) return;
    this.settle();
    this.phase = phase;
    this.rest = 0;
    this.restFrom = '';
    this.total = this.durationOf(phase);
    this.remainingMs = this.total;
    this.running = false;
    this.lastAccount = null;
    this.phaseFocus = 0;
    this.bells = 0;
    this.limitRung = false;
    this.changed('phase');
  }

  /** Settings changed: refresh an untouched (not started) phase to the new length. */
  refreshDurations() {
    const fresh = !this.running && this.remainingMs === this.total;
    if (fresh) {
      this.total = this.durationOf(this.phase);
      this.remainingMs = this.total;
      this.changed('durations');
    }
  }

  /** Follow a buddy room's timer. */
  apply(remote, durations) {
    // Deep focus and meetings keep their own clock.
    if (this.deep || this.phase === 'meeting' || remote.phase === 'meeting') return;
    this.settle();
    this.override = durations || null;
    const phase = isPhase(remote.phase) ? remote.phase : 'focus';
    if (phase !== this.phase) this.phaseFocus = 0;
    this.phase = phase;
    this.cycle = remote.cycle ?? this.cycle;
    this.total = remote.total || this.durationOf(this.phase);
    this.running = !!remote.running;
    this.remainingMs = clamp(+remote.remaining || 0, 0, this.total);
    this.endsAt = this.running ? Date.now() + this.remainingMs : 0;
    this.lastAccount = this.running ? Date.now() : null;
    this.changed('sync');
  }

  release() {
    this.override = null;
  }

  // Accrue time spent running in a work phase. Only focus earns XP (pending).
  account(now = Date.now()) {
    if (!this.running || !WORK.has(this.phase) || this.lastAccount == null) return;
    const t = Math.min(now, this.endsAt);
    if (t > this.lastAccount) {
      if (this.phase === 'focus') this.pending += t - this.lastAccount;
      this.phaseFocus += t - this.lastAccount;
      this.lastAccount = t;
    }
  }

  /** Count the time up to now (or `at`), and close the timesheet block there. */
  settle(at = Date.now()) {
    this.account(at);
    this.flush();
    this.closeBlock(at);
  }

  // ── The timesheet: one block per stretch of work ──
  get kind() {
    return this.phase === 'meeting' ? 'meeting' : this.deep ? 'deep' : 'focus';
  }

  openBlock() {
    if (this.block || !this.running || !WORK.has(this.phase) || !state.timesheet?.on) return;
    const { project, task } = this.describe();
    this.block = { start: Date.now(), kind: this.kind, project: project || '', tasks: task ? [task] : [] };
  }

  /** The task you're on changed mid-block: note it on the block too. */
  noteTask(title) {
    const b = this.block;
    if (!b || !title || b.tasks.includes(title) || b.tasks.length >= 8) return;
    b.tasks.push(title);
    this.persist();
  }

  closeBlock(at = Date.now()) {
    const b = this.block;
    if (!b) return;
    this.block = null;
    const end = this.running && this.endsAt ? Math.min(at, this.endsAt) : at;
    if (end - b.start >= 30000) logBlock({ ...b, end });
  }

  /** Deep focus: a soft bell every so often, and one reminder at your limit. */
  chime() {
    const every = clamp(+state.deep?.bell || 30, 5, 240) * MIN;
    const limit = clamp(+state.deep?.limit || 90, 10, 240) * MIN;
    const bells = Math.floor(this.phaseFocus / every);
    if (!this.limitRung && this.phaseFocus >= limit) {
      this.limitRung = true;
      this.bells = bells;
      this.persist();
      this.dispatchEvent(new CustomEvent('limit', { detail: { minutes: Math.round(limit / MIN) } }));
    } else if (bells > this.bells) {
      this.bells = bells;
      this.persist();
      this.dispatchEvent(new CustomEvent('bell', { detail: { minutes: Math.round((bells * every) / MIN) } }));
    }
  }

  flush() {
    if (this.pending > 0) {
      creditFocus(this.pending / 60000);
      this.pending = 0;
      // Save the accounting position too, so a reload can't count this time again.
      this.persist();
    }
  }

  tick() {
    const now = Date.now();
    this.account(now);
    if (this.pending >= 60000) {
      this.flush();
      this.persist();
    }
    if (this.running && this.phase === 'focus' && this.deep) this.chime();
    if (this.running && now >= this.endsAt) this.complete();
  }

  /** Joined halfway through someone else's session? It only counts if you did at least half. */
  countsAsSession() {
    return this.phaseFocus >= this.total * 0.5;
  }

  complete() {
    const finished = this.phase;
    const deep = finished === 'focus' && this.deep;
    const worked = this.phaseFocus;
    this.settle(this.endsAt);
    const earned = this.sessionsEarned();
    if (earned) completeSession(earned);
    this.advance(true);
    // cards: how many sessions this counts as toward a bestiary card
    const cards = finished === 'focus' ? (deep ? earned : 1) : 0;
    this.dispatchEvent(new CustomEvent('complete', { detail: { phase: finished, next: this.phase, cards, worked } }));
  }

  advance(natural, { allowAuto = true } = {}) {
    const d = this.durations();
    const from = this.phase;
    let next;
    this.rest = 0;
    this.restFrom = '';
    if (from === 'meeting') {
      // A long meeting is followed by a short break (offered, not started).
      const m = state.meeting || {};
      const long = natural && m.offerBreak && this.phaseFocus >= clamp(+m.longAfter || 45, 5, 240) * MIN;
      next = long ? 'short' : 'focus';
      if (long) {
        this.rest = clamp(+m.breakMin || 5, 1, 30) * MIN;
        this.restFrom = 'meeting';
      }
    } else if (from === 'focus' && this.deep) {
      // A minute of rest for every five worked, from 5 to 30 minutes.
      next = 'short';
      this.rest = clamp(Math.round(this.phaseFocus / MIN / 5), 5, 30) * MIN;
      this.restFrom = 'deep';
    } else if (from === 'focus') {
      if (natural) this.cycle += 1;
      next = natural && this.cycle > 0 && this.cycle % (d.longEvery || 4) === 0 ? 'long' : 'short';
    } else {
      if (from === 'long') this.cycle = 0;
      next = 'focus';
    }
    this.phase = next;
    this.total = this.durationOf(next);
    this.remainingMs = this.total;
    this.running = false;
    this.lastAccount = null;
    this.phaseFocus = 0;
    this.bells = 0;
    this.limitRung = false;
    // After a meeting nothing starts by itself.
    const auto = from !== 'meeting' && (next === 'focus' ? d.autoFocus : d.autoBreak);
    if (natural && allowAuto && auto) {
      this.endsAt = Date.now() + this.remainingMs;
      this.running = true;
      this.lastAccount = Date.now();
    }
    this.changed(natural ? 'advance' : 'skip');
  }
}
