// Soft, synthesized chimes (Web Audio) — no audio files needed, all original.

import { state } from './store.js';

const AC = window.AudioContext || window.webkitAudioContext;
const RINGS = 6000;            // longer than any sound here lasts
const LEAD = 0.08;             // speakers that were asleep swallow the first moment
const STALE = 30 * 60e3;
const PATIENCE = window.possumMac ? 3000 : 800;   // headphones can be slow to wake

let ctx = null;                // the connection in use, while something is ringing
let master = null;
let warm = null;               // one opened by a click, for browsers that insist on it
let warmAt = 0;
let warmFirst = false;         // it was needed last time
let opening = null;
let quiet = 0;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Running, and really running: a connection can say "running" while its clock
// stands still.
async function started(a) {
  if (a.state === 'closed') return false;
  if (a.state !== 'running') a.resume().catch(() => {});   // not awaited: if refused, it may never answer
  const from = a.currentTime;
  const until = performance.now() + PATIENCE;
  for (;;) {
    if (a.state === 'running' && a.currentTime > from) return true;
    if (performance.now() >= until) return false;
    await wait(15);
  }
}

const shut = (a) => { if (a && a.state !== 'closed') a.close().catch(() => {}); };

async function fresh() {
  const a = new AC();
  if (await started(a)) return a;
  shut(a);
  return null;
}
const woken = async () => (warm && await started(warm) ? warm : null);

// Each sound gets a fresh connection, closed once it has died away. One kept
// open for days can fall silent after a sleep, a call or a change of speakers,
// and it stops the Mac from going to sleep.
async function open() {
  if (ctx && await started(ctx)) return ctx;
  if (ctx !== warm) shut(ctx);
  ctx = warmFirst ? await woken() || await fresh() : await fresh() || await woken();
  if (!ctx) return null;
  warmFirst = ctx === warm;
  master = ctx.createGain();
  master.connect(ctx.destination);
  return ctx;
}

function connect() {
  if (!AC) return Promise.resolve(null);
  clearTimeout(quiet);
  opening ||= open().catch(() => null).finally(() => {
    opening = null;
    quiet = setTimeout(rest, RINGS);
  });
  return opening;
}

function rest() {
  if (ctx === warm) warm?.suspend().catch(() => {});
  else shut(ctx);
  ctx = null;
  master = null;
}

// Some browsers only allow sound that starts from a click. Open one then and
// rest it; it can be woken later without another click.
function warmUp() {
  if (!AC || window.possumMac || ctx || opening || (warm && Date.now() - warmAt < STALE)) return;
  shut(warm);
  const a = new AC();
  warm = a;
  warmAt = Date.now();
  started(a).then(() => { if (warm === a && ctx !== a && !opening) a.suspend().catch(() => {}); });
}
['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, warmUp, { passive: true }));

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note → Hz

// A mellow marimba-ish pluck: fundamental + quiet overtone, fast attack, soft decay.
function pluck(midi, at, { dur = 0.9, gain = 0.22, type = 'sine' } = {}) {
  const a = ctx;
  const t = a.currentTime + LEAD + at;
  const out = a.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  out.connect(master);
  [
    [1, 1],
    [4, 0.12],
    [2.01, 0.18],
  ].forEach(([mult, g]) => {
    const o = a.createOscillator();
    const og = a.createGain();
    o.type = type;
    o.frequency.value = NOTE(midi) * mult;
    og.gain.value = g;
    o.connect(og).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  });
}

function glide(from, to, at, dur = 0.18, gain = 0.18) {
  const a = ctx;
  const t = a.currentTime + LEAD + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.2);
}

// A small handbell, struck once: low, with a long soft ring, so it can pass
// unnoticed if you're deep in something and still tell you time has moved.
function bell(at = 0, gain = 0.13) {
  pluck(67, at, { dur: 2.6, gain });
  pluck(79, at + 0.004, { dur: 1.8, gain: gain * 0.35 });
}

const SOUNDS = {
  focus: () => { pluck(64, 0); pluck(69, 0.14); },
  break: () => { pluck(84, 0); pluck(79, 0.16); pluck(76, 0.32, { dur: 1.4 }); },
  long: () => { pluck(72, 0); pluck(76, 0.15); pluck(79, 0.3); pluck(84, 0.45, { dur: 1.6 }); },
  levelup: () => [72, 76, 79, 84, 88].forEach((n, i) => pluck(n, i * 0.09, { dur: 1.1, gain: 0.18 })),
  paw: () => { glide(720, 520, 0); glide(900, 640, 0.12, 0.12, 0.1); },
  join: () => { pluck(76, 0, { gain: 0.14 }); pluck(81, 0.12, { gain: 0.14 }); },
  leave: () => { pluck(81, 0, { gain: 0.1 }); pluck(76, 0.12, { gain: 0.1 }); },
  chat: () => pluck(88, 0, { dur: 0.35, gain: 0.08 }),
  // deep focus: one strike every so often, two on the hour; three at your limit
  bell: () => bell(),
  hour: () => { bell(); bell(1.1); },
  limit: () => { bell(0, 0.16); bell(0.9, 0.16); bell(1.8, 0.16); },
};

// In a meeting the app makes no sound at all.
let hushed = false;
export const hush = (on) => { hushed = !!on; };

/** Ring one. Resolves to whether it could be played. */
export async function play(name) {
  if (hushed || !state.sound.on || !SOUNDS[name]) return false;
  const a = await connect();
  if (!a || hushed) return false;
  clearTimeout(quiet);
  quiet = setTimeout(rest, RINGS);
  try {
    master.gain.value = state.sound.volume;
    SOUNDS[name]();
    return true;
  } catch {
    return false;
  }
}
