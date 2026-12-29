// Continuous procedural synth loop ("Midnight Toast") generated with Web Audio.
// Loops until stopped, pauses when hidden or off screen, and suspends the AudioContext so nothing stays running.

const BPM = 114;
const STEP = 60 / BPM / 4; // 16th note (~0.1316s)
const LOOKAHEAD_MS = 90;
const SCHEDULE_AHEAD = 0.28;
const LOOP_STEPS = 128; // 8 bars of 16th notes

// Warm Am9 -> Fmaj7 -> Cmaj9 -> G6 progression (2 bars each).
const CHORDS = [
  { bass: 110.0, pad: [220.0, 261.63, 329.63, 493.88], arp: [329.63, 392.0, 493.88, 523.25, 493.88, 392.0] },
  { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], arp: [261.63, 329.63, 392.0, 440.0, 392.0, 329.63] },
  { bass: 130.81, pad: [261.63, 329.63, 392.0, 587.33], arp: [392.0, 493.88, 523.25, 587.33, 523.25, 493.88] },
  { bass: 98.0, pad: [196.0, 246.94, 293.66, 329.63], arp: [293.66, 392.0, 440.0, 493.88, 440.0, 392.0] },
];

// Sparse bell melody across the 8 bars (step index -> frequency in Hz).
const MELODY = new Map([
  [0, 659.25], [6, 587.33], [10, 523.25], [14, 493.88], [20, 523.25], [26, 587.33],
  [32, 659.25], [38, 523.25], [44, 440.0], [50, 523.25], [56, 587.33],
  [64, 783.99], [70, 659.25], [76, 587.33], [82, 523.25], [88, 659.25],
  [96, 587.33], [102, 523.25], [108, 493.88], [114, 440.0], [120, 493.88], [124, 587.33],
]);

let audio = null;
let ear = null;
let out = null;
let tone = null;
let noiseBuffer = null;
let playing = false;
let owner = null;
let timer = 0;
let suspendTimer = 0;
let stepIndex = 0;
let nextTime = 0;
let startedAt = 0;
const listeners = new Set();

function notify() {
  for (const fn of listeners) fn({ playing, owner });
}

function makeNoise(ctx) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.16));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buf;
}

function ensureGraph() {
  if (!audio) {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) return false;
    audio = new Ctx();
    ear = audio.createAnalyser();
    ear.fftSize = 256;
    ear.smoothingTimeConstant = 0.72;
    tone = audio.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 3800;
    tone.Q.value = 0.7;
    out = audio.createGain();
    out.gain.value = 0.0001;
    out.connect(tone);
    tone.connect(ear);
    ear.connect(audio.destination);
    noiseBuffer = makeNoise(audio);
  }
  return true;
}

function voice(type, freq, at, length, level, endFreq = freq, cutoff = 0) {
  const osc = audio.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), at + length);

  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(level, at + Math.min(0.018, length * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);

  if (cutoff > 0) {
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff, at);
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(out);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

function hitNoise(at, length, level, filterType, freq) {
  if (!noiseBuffer) return;
  const src = audio.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audio.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(freq, at);
  const gain = audio.createGain();
  gain.gain.setValueAtTime(level, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(at);
  src.stop(at + length + 0.01);
}

function scheduleStep(step, at) {
  const pos = step % LOOP_STEPS;
  const barStep = pos % 16;
  const chord = CHORDS[Math.floor(pos / 32) % CHORDS.length];

  // Warm chord swell on the downbeat of each 2-bar chord change (and soft re-attack at bar 2).
  if (pos % 32 === 0 || pos % 32 === 16) {
    const dur = STEP * 15.5;
    const gain = pos % 32 === 0 ? 0.085 : 0.055;
    for (const note of chord.pad) voice("triangle", note, at, dur, gain, note, 1450);
  }

  // Kick: 1, 3, plus a gentle syncopated kick on offbeat.
  if (barStep === 0 || barStep === 8 || (barStep === 14 && (pos % 32) >= 16)) {
    voice("sine", 132, at, 0.24, 0.85, 42);
  }

  // Snare / soft clap on 2 and 4.
  if (barStep === 4 || barStep === 12) {
    hitNoise(at, 0.12, 0.22, "bandpass", 1750);
    voice("triangle", 190, at, 0.07, 0.18, 95);
  }

  // Crisp 8th-note hi-hat with alternating accents.
  if (barStep % 2 === 0) {
    const open = barStep === 10;
    hitNoise(at, open ? 0.09 : 0.035, open ? 0.11 : barStep % 4 === 2 ? 0.085 : 0.045, "highpass", 7400);
  }

  // Pulsing bass groove.
  if (barStep === 0 || barStep === 6 || barStep === 8 || barStep === 12) {
    const octave = barStep === 12 ? 2 : 1;
    voice("triangle", chord.bass * octave, at, STEP * 2.4, 0.34, chord.bass * octave, 620);
  }

  // Gentle arpeggio pulse.
  if (barStep % 2 === 0) {
    const note = chord.arp[(barStep / 2) % chord.arp.length];
    voice("sine", note, at, STEP * 1.4, 0.075);
  }

  // Expressive bell melody with a subtle quiet echo 3 steps later.
  const lead = MELODY.get(pos);
  if (lead) {
    voice("sine", lead, at, STEP * 3.4, 0.14);
    voice("triangle", lead * 2, at, STEP * 1.2, 0.03);
    voice("sine", lead, at + STEP * 3, STEP * 2.2, 0.048);
  }
}

function pump() {
  if (!playing || !audio) return;
  while (nextTime < audio.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(stepIndex, nextTime);
    stepIndex = (stepIndex + 1) % LOOP_STEPS;
    nextTime += STEP;
  }
  timer = setTimeout(pump, LOOKAHEAD_MS);
}

/** Starts (or takes over) the continuous loop for `who`. */
export function startMusic(who = "show") {
  clearTimeout(suspendTimer);
  suspendTimer = 0;
  if (!ensureGraph()) return false;
  if (playing && owner === who) return true;
  clearTimeout(timer);
  audio.resume?.();
  const now = audio.currentTime;
  out.gain.cancelScheduledValues(now);
  out.gain.setValueAtTime(Math.max(0.0001, out.gain.value || 0.0001), now);
  out.gain.linearRampToValueAtTime(0.24, now + 0.08);
  if (!playing) {
    stepIndex = 0;
    startedAt = performance.now();
  }
  nextTime = now + 0.05;
  playing = true;
  owner = who;
  pump();
  notify();
  return true;
}

/** Stops playback and suspends the AudioContext so nothing stays running. */
export function stopMusic(who) {
  if (who && owner && owner !== who) return;
  clearTimeout(timer);
  timer = 0;
  const wasPlaying = playing || owner !== null;
  playing = false;
  owner = null;
  if (audio && out) {
    const now = audio.currentTime;
    out.gain.cancelScheduledValues(now);
    out.gain.setValueAtTime(Math.max(0.0001, out.gain.value || 0.0001), now);
    out.gain.linearRampToValueAtTime(0.0001, now + 0.06);
    clearTimeout(suspendTimer);
    suspendTimer = setTimeout(() => {
      suspendTimer = 0;
      if (!playing && audio && audio.state === "running") audio.suspend?.();
    }, 110);
  }
  if (wasPlaying) notify();
}

export function isMusicPlaying(who) {
  return playing && (!who || owner === who);
}

export function musicOwner() {
  return owner;
}

export function musicElapsed() {
  if (!playing) return 0;
  return Math.max(0, (performance.now() - startedAt) / 1000);
}

/** Copies live FFT frequency bins into `target` when playing. Returns true if live audio is active. */
export function readSpectrum(target) {
  if (!playing || !ear || !audio || audio.state !== "running") return false;
  ear.getByteFrequencyData(target);
  return true;
}

export function onMusicChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Test helper: resets module state cleanly between unit tests. */
export function _resetMusicForTest() {
  clearTimeout(timer);
  clearTimeout(suspendTimer);
  timer = suspendTimer = 0;
  playing = false;
  owner = null;
  audio = ear = out = tone = noiseBuffer = null;
  stepIndex = nextTime = startedAt = 0;
  listeners.clear();
}

if (typeof document !== "undefined" && typeof addEventListener === "function") {
  addEventListener("visibilitychange", () => { if (document.hidden) stopMusic(); });
  addEventListener("pagehide", () => stopMusic());
}
