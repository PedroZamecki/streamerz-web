import assert from "node:assert/strict";
import test from "node:test";
import { _resetMusicForTest, isMusicPlaying, musicOwner, onMusicChange, readSpectrum, startMusic, stopMusic } from "../src/lib/music.js";

function installFakeAudio() {
  const scheduled = [];
  let now = 0;
  let state = "running";
  let suspendedCount = 0;

  const param = (v = 0) => ({
    value: v,
    setValueAtTime(val) { this.value = val; },
    linearRampToValueAtTime(val) { this.value = val; },
    exponentialRampToValueAtTime(val) { this.value = val; },
    cancelScheduledValues() {},
  });
  const node = () => ({ connect(dest) { return dest; } });

  class FakeAudioContext {
    constructor() {
      this.sampleRate = 44100;
      this.destination = node();
    }
    get currentTime() { return now; }
    get state() { return state; }
    resume() { state = "running"; return Promise.resolve(); }
    suspend() { state = "suspended"; suspendedCount += 1; return Promise.resolve(); }
    createGain() { return { ...node(), gain: param(1) }; }
    createBiquadFilter() { return { ...node(), type: "lowpass", frequency: param(1000), Q: param(1) }; }
    createAnalyser() {
      return {
        ...node(),
        fftSize: 256,
        smoothingTimeConstant: 0.72,
        getByteFrequencyData(arr) { arr.fill(180); },
      };
    }
    createBuffer(channels, length) {
      const ch = new Float32Array(length);
      return { getChannelData: () => ch };
    }
    createOscillator() {
      const osc = { ...node(), type: "sine", frequency: param(440), start(t) { scheduled.push(t); }, stop() {} };
      return osc;
    }
    createBufferSource() {
      return { ...node(), buffer: null, start(t) { scheduled.push(t); }, stop() {} };
    }
  }

  const prev = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudioContext;
  return {
    scheduled,
    advance(sec) { now += sec; },
    state: () => state,
    suspendedCount: () => suspendedCount,
    restore() {
      if (prev === undefined) delete globalThis.AudioContext;
      else globalThis.AudioContext = prev;
    },
  };
}

test("music loops continuously beyond 9 seconds, notifies listeners, and suspends when stopped", async () => {
  _resetMusicForTest();
  const fake = installFakeAudio();
  const events = [];
  const off = onMusicChange((e) => events.push(e));
  try {
    assert.equal(startMusic("show"), true);
    assert.equal(isMusicPlaying("show"), true);
    assert.equal(musicOwner(), "show");

    const bins = new Uint8Array(128);
    assert.equal(readSpectrum(bins), true);
    assert.equal(bins[0], 180);

    // Advance virtual audio time past 12 seconds and let the lookahead loop keep scheduling.
    const before = fake.scheduled.length;
    fake.advance(12);
    await new Promise((r) => setTimeout(r, 140));
    assert.ok(fake.scheduled.length > before, "keeps scheduling new notes past 9 seconds");
    assert.equal(isMusicPlaying("show"), true);

    // Taking over from another owner switches ownership seamlessly.
    assert.equal(startMusic("machine"), true);
    assert.equal(isMusicPlaying("show"), false);
    assert.equal(isMusicPlaying("machine"), true);

    // Stopping by a non-owner does not stop the current owner.
    stopMusic("show");
    assert.equal(isMusicPlaying("machine"), true);

    // Stopping suspends the AudioContext cleanly.
    stopMusic("machine");
    assert.equal(isMusicPlaying(), false);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(fake.state(), "suspended");
    assert.ok(fake.suspendedCount() >= 1);
    assert.ok(events.length >= 3);
  } finally {
    off();
    _resetMusicForTest();
    fake.restore();
  }
});
