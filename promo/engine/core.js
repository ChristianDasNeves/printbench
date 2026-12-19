// Timing and easing shared by every scene, and by music.mjs in Node: no DOM here.

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const lerp = (a, b, t) => a + (b - a) * t
export const outCubic = (t) => 1 - Math.pow(1 - t, 3)
export const inCubic = (t) => t * t * t
export const inOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
export const outBack = (t) => {
  const c = 1.70158
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
}
/** Progress of t through [a, b], eased. */
export const seg = (t, a, b, ease = outCubic) => ease(clamp((t - a) / (b - a)))

/**
 * Scenes are measured in bars so every cut lands on a downbeat of the music.
 * Returns the scenes with start/end in seconds, and the reel's length.
 */
export function timeline(reel) {
  const bar = (60 / reel.bpm) * 4
  let at = 0
  const scenes = reel.scenes.map((scene, index) => {
    const start = at
    at += scene.bars * bar
    return { ...scene, index, start, end: at }
  })
  return { bar, beat: bar / 4, scenes, duration: at }
}

/** `*word*` marks the words drawn in the brand gradient; `\n` breaks a line. */
export function markup(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/\*([^*]+)\*/g, '<span class="grad">$1</span>')
    .replace(/\n/g, '<br>')
}

export const plain = (text) => String(text).replace(/\*/g, '').replace(/\n/g, ' ')
