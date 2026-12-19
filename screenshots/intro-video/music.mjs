// Synthesises an original soundtrack timed to the intro's scene cuts, then muxes it with the
// rendered video into MP4 (H.264/AAC) and WebM (VP9/Opus). Needs a system ffmpeg.
// Usage: node music.mjs            (expects ../printbench-intro.webm from render.mjs)
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const SR = 44100
const DURATION = 32.5
const N = Math.ceil(DURATION * SR)

// Timeline, matching index.html: logo intro until 4.0, scene cuts every 4.8 s, outro from 28.0.
// 100 BPM makes each scene exactly two bars, so every cut lands on a downbeat.
const DROP = 4.0
const BEAT = 0.6
const BAR = BEAT * 4
const CUTS = [8.8, 13.6, 18.4, 23.2]
const OUTRO = 28.0

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12)
const lpCoef = (fc) => 1 - Math.exp((-2 * Math.PI * fc) / SR)
const rnd = (() => {
  let s = 1234567
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1
})()

// D major: I - V - vi - IV
const PROG = [
  { pad: [62, 66, 69, 74], bass: 38 }, // D
  { pad: [61, 64, 69, 73], bass: 45 }, // A
  { pad: [62, 66, 71, 74], bass: 47 }, // Bm
  { pad: [62, 67, 71, 74], bass: 43 }, // G
]
const G_INTRO = { pad: [62, 67, 71, 74], bass: 43 }

const pad = [new Float32Array(N), new Float32Array(N)]
const arp = [new Float32Array(N), new Float32Array(N)]
const drums = [new Float32Array(N), new Float32Array(N)]
const fx = [new Float32Array(N), new Float32Array(N)]

const env = (t, len, a, r) => (t < 0 || t > len ? 0 : Math.min(1, t / a, (len - t) / r))

// Detuned saw pad through a one-pole lowpass; cutoff may follow a function of absolute time.
function addPad(t0, t1, notes, gain, cutoff = () => 1400) {
  const s0 = Math.floor(t0 * SR),
    s1 = Math.min(N, Math.ceil((t1 + 0.8) * SR))
  notes.forEach((m, vi) => {
    const voices = [-9, 0, 9].map((cents, k) => ({
      f: midi(m) * Math.pow(2, cents / 1200),
      ph: (vi * 0.37 + k * 0.21) % 1,
      pan: k === 0 ? 0.2 : k === 2 ? 0.8 : 0.5,
    }))
    const y = [0, 0, 0, 0]
    for (let i = s0; i < s1; i++) {
      const t = i / SR
      const e = env(t - t0, t1 - t0 + 0.8, 0.5, 0.8) * gain
      if (e === 0) continue
      const a = lpCoef(cutoff(t))
      let l = 0,
        r = 0
      for (const v of voices) {
        v.ph += v.f / SR
        if (v.ph >= 1) v.ph -= 1
        const x = 2 * v.ph - 1
        l += x * (1 - v.pan)
        r += x * v.pan
      }
      y[0] += a * (l - y[0])
      y[1] += a * (y[0] - y[1])
      y[2] += a * (r - y[2])
      y[3] += a * (y[2] - y[3])
      pad[0][i] += y[1] * e
      pad[1][i] += y[3] * e
    }
  })
}

function addBass(t0, len, m, gain) {
  const f = midi(m),
    s0 = Math.floor(t0 * SR),
    s1 = Math.min(N, Math.ceil((t0 + len) * SR))
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR
    const e =
      Math.min(1, t / 0.01) *
      (0.55 + 0.45 * Math.exp(-t / 0.15)) *
      Math.min(1, (len - t) / 0.05) *
      gain
    const ph = 2 * Math.PI * f * t
    const x = Math.sin(ph) + 0.25 * Math.sin(2 * ph) + 0.08 * Math.sin(3 * ph)
    pad[0][i] += x * e
    pad[1][i] += x * e
  }
}

function addPluck(t0, m, gain, pan) {
  const f = midi(m),
    s0 = Math.floor(t0 * SR),
    s1 = Math.min(N, s0 + Math.floor(1.2 * SR))
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR
    const e = Math.min(1, t / 0.004) * Math.exp(-t / 0.22) * gain
    const ph = 2 * Math.PI * f * t
    const x =
      Math.sin(ph) +
      0.35 * Math.sin(2 * ph) * Math.exp(-t / 0.06) +
      0.12 * Math.sin(3 * ph) * Math.exp(-t / 0.04)
    arp[0][i] += x * e * (1 - pan)
    arp[1][i] += x * e * pan
  }
}

function addBell(t0, notes, gain) {
  notes.forEach((m, k) => {
    const f = midi(m),
      s0 = Math.floor((t0 + k * 0.07) * SR),
      s1 = Math.min(N, s0 + Math.floor(3.5 * SR))
    const pan = 0.25 + 0.5 * (k / Math.max(1, notes.length - 1))
    for (let i = s0; i < s1; i++) {
      const t = (i - s0) / SR
      const e = Math.min(1, t / 0.003) * gain
      const x =
        Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 1.4) +
        0.4 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t / 0.4) +
        0.2 * Math.sin(2 * Math.PI * f * 5.4 * t) * Math.exp(-t / 0.15)
      fx[0][i] += x * e * (1 - pan)
      fx[1][i] += x * e * pan
    }
  })
}

const kickTimes = []
function addKick(t0, gain) {
  kickTimes.push(t0)
  const s0 = Math.floor(t0 * SR),
    s1 = Math.min(N, s0 + Math.floor(0.5 * SR))
  let ph = 0
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR
    const f = 45 + 95 * Math.exp(-t / 0.035)
    ph += (2 * Math.PI * f) / SR
    const x = Math.sin(ph) * Math.exp(-t / 0.16) * gain
    drums[0][i] += x
    drums[1][i] += x
  }
}

function addHat(t0, gain, pan) {
  const s0 = Math.floor(t0 * SR),
    s1 = Math.min(N, s0 + Math.floor(0.12 * SR))
  let prev = 0
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR
    const n = rnd(),
      hp = n - prev
    prev = n
    const x = hp * Math.exp(-t / 0.03) * gain
    drums[0][i] += x * (1 - pan)
    drums[1][i] += x * pan
  }
}

// Filtered-noise swell that peaks exactly on `peak`.
function addWhoosh(peak, rise, fall, gain, fLo, fHi) {
  const s0 = Math.max(0, Math.floor((peak - rise) * SR)),
    s1 = Math.min(N, Math.ceil((peak + fall) * SR))
  let yl = 0,
    yr = 0
  for (let i = s0; i < s1; i++) {
    const t = i / SR
    const k =
      t < peak ? Math.pow((t - (peak - rise)) / rise, 2) : Math.exp(-(t - peak) / (fall / 3))
    const a = lpCoef(fLo + (fHi - fLo) * k)
    yl += a * (rnd() - yl)
    yr += a * (rnd() - yr)
    fx[0][i] += yl * k * gain
    fx[1][i] += yr * k * gain
  }
}

// ---------------- arrangement ----------------
// Intro: IV chord swelling open while the logo draws, sparkle on the logo, riser into the drop.
addPad(0, DROP, G_INTRO.pad, 0.05, (t) => 300 + 1300 * Math.min(1, t / DROP))
addBell(0.35, [74, 78, 81, 86], 0.05)
addBell(1.6, [86, 90, 93], 0.03)
addWhoosh(DROP, 2.6, 0.5, 0.22, 200, 5000)

// Body: one chord per bar from the drop until the outro.
const bars = Math.round((OUTRO - DROP) / BAR)
for (let b = 0; b < bars; b++) {
  const t0 = DROP + b * BAR,
    ch = PROG[b % 4]
  addPad(t0, t0 + BAR, ch.pad, 0.045, (t) => 1500 + 500 * Math.sin(t * 0.8))
  for (let q = 0; q < 4; q++) {
    const bt = t0 + q * BEAT
    addBass(bt, BEAT * 0.9, ch.bass, 0.22)
    addKick(bt, b === 0 && q === 0 ? 0.75 : 0.55)
    if (bt >= CUTS[0] - 0.01) addHat(bt + BEAT / 2, 0.09, 0.4 + 0.2 * (q % 2))
    // eighth-note arpeggio an octave up, from the second bar
    if (b > 0) {
      const tones = ch.pad.map((m) => m + 12)
      const order = [0, 2, 1, 3, 2, 0, 3, 1]
      for (let e = 0; e < 2; e++)
        addPluck(bt + (e * BEAT) / 2, tones[order[(q * 2 + e) % 8]], 0.06, e ? 0.7 : 0.3)
    }
  }
}
for (const c of CUTS) addWhoosh(c, 0.55, 0.35, 0.12, 400, 6000)
addWhoosh(OUTRO, 1.0, 0.6, 0.16, 300, 6000)

// Outro: resolve to D, bell over the logo, let it ring out with the video's fade.
addPad(OUTRO, DURATION - 1.0, [62, 66, 69, 74, 78], 0.05, (t) =>
  Math.max(400, 1800 - (t - OUTRO) * 250),
)
addBass(OUTRO, DURATION - OUTRO, 38, 0.22)
addKick(OUTRO, 0.7)
addBell(OUTRO + 0.05, [74, 78, 81, 86, 90], 0.05)

// ---------------- mix ----------------
// Ping-pong delay on the arp (dotted eighth), ducking of pad/arp against the kick.
const D = Math.round(BEAT * 0.75 * SR)
for (let i = D; i < N; i++) {
  arp[0][i] += arp[1][i - D] * 0.35
  arp[1][i] += arp[0][i - D] * 0.35
}
const duck = new Float32Array(N).fill(1)
for (const k of kickTimes) {
  const s0 = Math.floor(k * SR)
  for (let i = s0; i < Math.min(N, s0 + SR * 0.4); i++)
    duck[i] = Math.min(duck[i], 1 - 0.4 * Math.exp(-(i - s0) / SR / 0.1))
}
// Cheap stereo "room": a few short feedback-free taps on pad + fx.
const taps = [
  [0.031, 0.25],
  [0.047, 0.2],
  [0.073, 0.15],
  [0.113, 0.1],
].map(([d, g]) => [Math.round(d * SR), g])

const out = [new Float32Array(N), new Float32Array(N)]
let peak = 0
for (let i = 0; i < N; i++) {
  for (let c = 0; c < 2; c++) {
    let room = 0
    for (const [d, g] of taps) if (i >= d) room += (pad[1 - c][i - d] + fx[1 - c][i - d]) * g
    const x = (pad[c][i] + arp[c][i]) * duck[i] + drums[c][i] + fx[c][i] + room * 0.6
    out[c][i] = Math.tanh(x * 1.1)
    peak = Math.max(peak, Math.abs(out[c][i]))
  }
}
const norm = 0.89 / peak // about -1 dBFS
for (let i = 0; i < N; i++) {
  const t = i / SR
  const fade = Math.min(1, t / 0.05, (DURATION - t) / 1.5)
  out[0][i] *= norm * fade
  out[1][i] *= norm * fade
}

// ---------------- write WAV ----------------
const buf = Buffer.alloc(44 + N * 4)
buf.write('RIFF', 0)
buf.writeUInt32LE(36 + N * 4, 4)
buf.write('WAVE', 8)
buf.write('fmt ', 12)
buf.writeUInt32LE(16, 16)
buf.writeUInt16LE(1, 20)
buf.writeUInt16LE(2, 22)
buf.writeUInt32LE(SR, 24)
buf.writeUInt32LE(SR * 4, 28)
buf.writeUInt16LE(4, 32)
buf.writeUInt16LE(16, 34)
buf.write('data', 36)
buf.writeUInt32LE(N * 4, 40)
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(out[0][i] * 32767), 44 + i * 4)
  buf.writeInt16LE(Math.round(out[1][i] * 32767), 46 + i * 4)
}
const wav = join(here, 'music.wav')
writeFileSync(wav, buf)
console.log('wrote', wav)

// ---------------- mux ----------------
const silent = join(here, '../printbench-intro.webm')
const mp4 = join(here, '../printbench-intro.mp4')
const webm = join(here, '../printbench-intro-music.webm')
const ff = (args) =>
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: 'inherit',
  })
ff([
  '-i',
  silent,
  '-i',
  wav,
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-c:v',
  'libx264',
  '-preset',
  'slow',
  '-crf',
  '18',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  '-movflags',
  '+faststart',
  '-shortest',
  mp4,
])
ff([
  '-i',
  silent,
  '-i',
  wav,
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-c:v',
  'copy',
  '-c:a',
  'libopus',
  '-b:a',
  '160k',
  '-shortest',
  webm,
])
console.log('wrote', mp4)
console.log('wrote', webm)
