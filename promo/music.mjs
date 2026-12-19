// Synthesises an original soundtrack for a reel from its own timeline, so the
// music is always cut to the picture: the drop lands on the first app scene,
// every cut gets a swell, and the outro resolves. Nothing is sampled or licensed,
// so the reels can be posted anywhere.
//
// Grown out of screenshots/intro-video/music.mjs. Presets change key, chords and
// groove, so a batch of reels does not sound like one track on repeat.

import { writeFileSync } from 'node:fs'
import { timeline } from './engine/core.js'

const SR = 48000

export const PRESETS = {
  // Major, bright plucks, four on the floor.
  bright: {
    prog: [
      { pad: [62, 66, 69, 74], bass: 38 },
      { pad: [61, 64, 69, 73], bass: 45 },
      { pad: [62, 66, 71, 74], bass: 47 },
      { pad: [62, 67, 71, 74], bass: 43 },
    ],
    intro: { pad: [62, 67, 71, 74], bass: 43 },
    end: { pad: [62, 66, 69, 74, 78], bass: 38 },
    bells: [74, 78, 81, 86],
    cutoff: 1500,
    bassEighths: false,
    arp: 'eighths',
    hats: 'offbeat',
    kick: 'four',
  },
  // Minor, pushier: eighth-note bass and busier hats.
  drive: {
    prog: [
      { pad: [57, 60, 64, 69], bass: 45 },
      { pad: [57, 60, 65, 69], bass: 41 },
      { pad: [55, 60, 64, 67], bass: 48 },
      { pad: [55, 59, 62, 67], bass: 43 },
    ],
    intro: { pad: [57, 60, 65, 69], bass: 41 },
    end: { pad: [57, 60, 64, 69, 72], bass: 45 },
    bells: [69, 72, 76, 81],
    cutoff: 1150,
    bassEighths: true,
    arp: 'sixteenths',
    hats: 'eighths',
    kick: 'four',
  },
  // Seventh chords, half-time kick, no hats: for calmer features.
  chill: {
    prog: [
      { pad: [57, 60, 64, 65], bass: 41 },
      { pad: [55, 57, 60, 64], bass: 45 },
      { pad: [57, 60, 62, 65], bass: 38 },
      { pad: [57, 58, 62, 65], bass: 46 },
    ],
    intro: { pad: [57, 58, 62, 65], bass: 46 },
    end: { pad: [57, 60, 64, 65, 67], bass: 41 },
    bells: [72, 76, 79, 84],
    cutoff: 1200,
    bassEighths: false,
    arp: 'quarters',
    hats: 'none',
    kick: 'half',
  },
}

const ROLE = { hook: 'intro', keys: 'lift', media: 'body', outro: 'outro' }

/** Returns stereo float samples for the reel, and writes a WAV if `path` is given. */
export function compose(reel, path) {
  const preset = PRESETS[reel.music ?? 'bright']
  if (!preset) throw new Error(`Unknown music preset ${reel.music}`)
  const tl = timeline(reel)
  const DURATION = tl.duration
  const N = Math.ceil(DURATION * SR)
  const BEAT = tl.beat
  const BAR = tl.bar

  const midi = (m) => 440 * Math.pow(2, (m - 69) / 12)
  const lpCoef = (fc) => 1 - Math.exp((-2 * Math.PI * fc) / SR)
  let seed = 1234567 + reel.id.length
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1

  const pad = [new Float32Array(N), new Float32Array(N)]
  const arp = [new Float32Array(N), new Float32Array(N)]
  const drums = [new Float32Array(N), new Float32Array(N)]
  const fx = [new Float32Array(N), new Float32Array(N)]
  const env = (t, len, a, r) => (t < 0 || t > len ? 0 : Math.min(1, t / a, (len - t) / r))

  // Detuned saw pad through a two-pole lowpass; cutoff may follow a function of time.
  function addPad(t0, t1, notes, gain, cutoff = () => preset.cutoff) {
    const s0 = Math.floor(t0 * SR)
    const s1 = Math.min(N, Math.ceil((t1 + 0.6) * SR))
    notes.forEach((m, vi) => {
      const voices = [-9, 0, 9].map((cents, k) => ({
        f: midi(m) * Math.pow(2, cents / 1200),
        ph: (vi * 0.37 + k * 0.21) % 1,
        pan: k === 0 ? 0.2 : k === 2 ? 0.8 : 0.5,
      }))
      const y = [0, 0, 0, 0]
      for (let i = s0; i < s1; i++) {
        const t = i / SR
        const e = env(t - t0, t1 - t0 + 0.6, 0.35, 0.6) * gain
        if (e === 0) continue
        const a = lpCoef(cutoff(t))
        let l = 0
        let r = 0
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
    const f = midi(m)
    const s0 = Math.floor(t0 * SR)
    const s1 = Math.min(N, Math.ceil((t0 + len) * SR))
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
    const f = midi(m)
    const s0 = Math.floor(t0 * SR)
    const s1 = Math.min(N, s0 + Math.floor(1.2 * SR))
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
      const f = midi(m)
      const s0 = Math.floor((t0 + k * 0.07) * SR)
      const s1 = Math.min(N, s0 + Math.floor(3.5 * SR))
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
  function addKick(t0, gain, decay = 0.16) {
    kickTimes.push(t0)
    const s0 = Math.floor(t0 * SR)
    const s1 = Math.min(N, s0 + Math.floor(0.6 * SR))
    let ph = 0
    for (let i = s0; i < s1; i++) {
      const t = (i - s0) / SR
      const f = 45 + 95 * Math.exp(-t / 0.035)
      ph += (2 * Math.PI * f) / SR
      const x = Math.sin(ph) * Math.exp(-t / decay) * gain
      drums[0][i] += x
      drums[1][i] += x
    }
  }

  function addHat(t0, gain, pan) {
    const s0 = Math.floor(t0 * SR)
    const s1 = Math.min(N, s0 + Math.floor(0.12 * SR))
    let prev = 0
    for (let i = s0; i < s1; i++) {
      const t = (i - s0) / SR
      const n = rnd()
      const hp = n - prev
      prev = n
      const x = hp * Math.exp(-t / 0.03) * gain
      drums[0][i] += x * (1 - pan)
      drums[1][i] += x * pan
    }
  }

  // Filtered-noise swell that peaks exactly on `peak`.
  function addWhoosh(peak, rise, fall, gain, fLo, fHi) {
    const s0 = Math.max(0, Math.floor((peak - rise) * SR))
    const s1 = Math.min(N, Math.ceil((peak + fall) * SR))
    let yl = 0
    let yr = 0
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
  const ARP = {
    eighths: { per: 2, order: [0, 2, 1, 3, 2, 0, 3, 1] },
    sixteenths: { per: 4, order: [0, 1, 2, 3, 2, 1, 3, 0, 1, 2, 3, 2, 0, 3, 1, 2] },
    quarters: { per: 1, order: [0, 2, 1, 3] },
  }[preset.arp]

  let bodyBar = 0
  tl.scenes.forEach((scene, si) => {
    const role = ROLE[scene.type] ?? 'body'
    const next = tl.scenes[si + 1]
    if (role === 'intro' || role === 'lift') {
      // Each hook lands with a low hit; the pad opens up towards the drop.
      addKick(scene.start, si === 0 ? 0.7 : 0.55, 0.3)
      addBass(scene.start, BEAT * 1.5, preset.intro.bass, 0.2)
      addPad(
        scene.start,
        scene.end,
        preset.intro.pad,
        0.045,
        (t) => 350 + 1200 * Math.min(1, t / Math.max(BAR, scene.end)),
      )
      if (si === 0) addBell(0.05, preset.bells, 0.045)
      if (role === 'lift') {
        // Hats that speed up into the drop.
        const steps = scene.bars * 8
        for (let i = 0; i < steps; i++) {
          const k = i / steps
          const at = scene.start + (scene.end - scene.start) * (1 - Math.pow(1 - k, 1.6))
          addHat(at, 0.04 + 0.08 * k, 0.5)
        }
        addKick(scene.start + BEAT * 2, 0.6, 0.2)
      }
    } else if (role === 'body') {
      for (let b = 0; b < scene.bars; b++) {
        const t0 = scene.start + b * BAR
        const ch = preset.prog[bodyBar % preset.prog.length]
        addPad(t0, t0 + BAR, ch.pad, 0.042, (t) => preset.cutoff + 450 * Math.sin(t * 0.8))
        for (let q = 0; q < 4; q++) {
          const bt = t0 + q * BEAT
          if (preset.bassEighths) {
            addBass(bt, BEAT * 0.45, ch.bass, 0.2)
            addBass(bt + BEAT / 2, BEAT * 0.45, ch.bass + (q % 2 ? 12 : 0), 0.14)
          } else addBass(bt, BEAT * 0.9, ch.bass, 0.22)
          if (preset.kick === 'four' || q % 2 === 0)
            addKick(bt, bodyBar === 0 && q === 0 ? 0.78 : 0.55)
          if (preset.hats === 'offbeat') addHat(bt + BEAT / 2, 0.09, 0.4 + 0.2 * (q % 2))
          if (preset.hats === 'eighths') {
            addHat(bt, 0.05, 0.35)
            addHat(bt + BEAT / 2, 0.1, 0.65)
          }
          const tones = ch.pad.map((m) => m + 12)
          for (let e = 0; e < ARP.per; e++) {
            const n = ARP.order[(q * ARP.per + e) % ARP.order.length]
            addPluck(
              bt + (e * BEAT) / ARP.per,
              tones[n],
              ARP.per === 4 ? 0.045 : 0.06,
              e % 2 ? 0.7 : 0.3,
            )
          }
        }
        bodyBar += 1
      }
    } else {
      addPad(scene.start, DURATION - 0.8, preset.end.pad, 0.05, (t) =>
        Math.max(400, 1800 - (t - scene.start) * 250),
      )
      addBass(scene.start, DURATION - scene.start, preset.end.bass, 0.22)
      addKick(scene.start, 0.72)
      addBell(scene.start + 0.05, [...preset.bells, preset.bells[1] + 12], 0.05)
    }
    if (next) {
      const into = ROLE[next.type]
      if (into === 'body' && role !== 'body')
        addWhoosh(next.start, Math.min(2.4, scene.end - scene.start), 0.5, 0.22, 200, 5000)
      else if (into === 'outro') addWhoosh(next.start, 1.0, 0.6, 0.16, 300, 6000)
      else addWhoosh(next.start, 0.5, 0.35, 0.11, 400, 6000)
    }
  })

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
  const norm = 0.89 / peak
  for (let i = 0; i < N; i++) {
    const t = i / SR
    const fade = Math.min(1, t / 0.01, (DURATION - t) / 1.2)
    out[0][i] *= norm * fade
    out[1][i] *= norm * fade
  }

  if (path) writeFileSync(path, wav(out))
  return out
}

function wav([left, right]) {
  const N = left.length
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
    buf.writeInt16LE(Math.round(left[i] * 32767), 44 + i * 4)
    buf.writeInt16LE(Math.round(right[i] * 32767), 46 + i * 4)
  }
  return buf
}
