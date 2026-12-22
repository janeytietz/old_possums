// Tests for the bells (js/sound.js), with a pretend speaker.
//   node --test tools/sound-test.mjs

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

// What the pretend browser allows, and every connection it was asked for.
const world = { allowed: true, stuck: false, made: [] };
const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = (extra = {}) => ({ connect: (to) => to, ...extra });

class FakeContext {
  constructor() {
    this.state = 'suspended';
    this.click = world.click;      // opened by a click
    this.stuck = false;
    this.notes = 0;
    this.clock = 0;
    this.destination = node();
    world.made.push(this);
  }
  get currentTime() { return this.state === 'running' && !this.stuck && !world.stuck ? (this.clock += 0.01) : this.clock; }
  resume() {
    if (!world.allowed && !this.click) return new Promise(() => {});
    this.state = 'running';
    return Promise.resolve();
  }
  async suspend() { this.state = 'suspended'; }
  async close() { this.state = 'closed'; }
  createGain() { return node({ gain: param() }); }
  createOscillator() { return node({ frequency: param(), start: () => { this.notes += 1; }, stop() {} }); }
}

const heard = {};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { AudioContext: FakeContext, addEventListener: (ev, fn) => { (heard[ev] ||= []).push(fn); } };
const click = () => { world.click = true; heard.pointerdown.forEach((fn) => fn()); world.click = false; };

const { state } = await import('../js/store.js');
const { play, hush } = await import('../js/sound.js');
const open = () => world.made.filter((c) => c.state === 'running').length;
const last = () => world.made.at(-1);
const settle = () => new Promise((r) => setImmediate(r));

/** Let the pretend clock run on, with everything waiting on it. */
async function pass(ms) {
  for (let t = 0; t < ms; t += 50) { mock.timers.tick(50); now += 50; await settle(); }
}
let now = 0;
performance.now = () => now;
mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const ring = async (name = 'break') => { const p = play(name); await pass(2500); return p; };

test('a bell plays, and the connection closes once it has died away', async () => {
  assert.equal(await ring(), true);
  assert.ok(last().notes > 0);
  assert.equal(open(), 1);
  await pass(7000);
  assert.equal(open(), 0);
});

test('the next bell uses a new connection', async () => {
  const before = world.made.length;
  assert.equal(await ring('focus'), true);
  assert.equal(world.made.length, before + 1);
});

test('one that says it is running but has stopped is replaced', async () => {
  const dead = last();
  dead.stuck = true;
  assert.equal(await ring('long'), true);
  assert.notEqual(last(), dead);
  assert.equal(dead.state, 'closed');
  assert.ok(last().notes > 0);
  await pass(7000);
});

test('one failure does not silence the next bell', async () => {
  world.stuck = true;
  assert.equal(await ring(), false);
  world.stuck = false;
  assert.equal(await ring(), true);
  await pass(7000);
  assert.equal(open(), 0);
});

test('a browser that wants a click gets one opened by a click, every time', async () => {
  world.allowed = false;
  assert.equal(await ring(), false);
  click();
  await pass(1000);
  assert.equal(open(), 0, 'it rests until needed');
  for (let i = 0; i < 2; i++) {
    assert.equal(await ring(), true);
    await pass(7000);
    assert.equal(open(), 0);
  }
  world.allowed = true;
});

test('two at once share one connection', async () => {
  const both = [play('long'), play('levelup')];
  await pass(500);
  assert.deepEqual(await Promise.all(both), [true, true]);
  assert.equal(open(), 1);
  await pass(7000);
});

test('no sound in a meeting, or with sound off', async () => {
  const before = world.made.length;
  hush(true);
  assert.equal(await ring(), false);
  hush(false);
  state.sound.on = false;
  assert.equal(await ring(), false);
  state.sound.on = true;
  assert.equal(world.made.length, before);
});
