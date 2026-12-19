// Builds a reel from promo/reels/<id>.js and exposes window.render(t) for render.mjs.
// Open reel.html?reel=<id> in a browser to watch it; &t=<seconds> holds one moment,
// &safe shows the areas TikTok and Instagram cover with their own buttons.

import { inCubic, seg, timeline } from './core.js'
import { backdrop } from './brand.js'
import { SCENES } from './scenes.js'

const params = new URLSearchParams(location.search)
const id = params.get('reel')
if (!id) throw new Error('Add ?reel=<id> (a file in promo/reels/)')
const reel = (await import(`../reels/${id}.js`)).default
const tl = timeline(reel)
const stage = document.getElementById('stage')
const drift = backdrop(stage)

const clips = {}
await Promise.all(
  [...new Set(reel.scenes.map((s) => s.clip).filter(Boolean))].map(async (name) => {
    const response = await fetch(`/promo/footage/out/${name}/clip.json`)
    if (!response.ok) throw new Error(`No footage for ${name}: run npm run promo:footage`)
    clips[name] = await response.json()
  }),
)
const ctx = { clips, beat: tl.beat, bar: tl.bar }

const scenes = tl.scenes.map((scene) => {
  const make = SCENES[scene.type]
  if (!make) throw new Error(`Unknown scene type ${scene.type}`)
  const built = make(scene, ctx)
  stage.append(built.el)
  return { ...scene, ...built }
})

if (params.has('safe')) {
  // TikTok and Reels overlays, combined: top bar, caption and audio strip, action column.
  stage.insertAdjacentHTML(
    'beforeend',
    `<div class="safe"><div style="left:0;right:0;top:0;height:220px"></div>
     <div style="left:0;right:0;bottom:0;height:440px"></div>
     <div style="right:0;top:220px;bottom:440px;width:130px"></div></div>`,
  )
}

async function render(t) {
  drift(t)
  const waits = []
  for (const s of scenes) {
    const active = t >= s.start && t < s.end
    s.el.style.display = active ? 'block' : 'none'
    if (active) waits.push(s.update(t - s.start, s.end - s.start))
  }
  stage.style.opacity = 1 - seg(t, tl.duration - 0.5, tl.duration, inCubic)
  await Promise.all(waits)
}

window.REEL = { ...reel, duration: tl.duration, cuts: tl.scenes.map((s) => s.start) }
window.DURATION = tl.duration
window.render = render
window.ready = document.fonts.ready

const hold = params.get('t')
if (hold !== null) await render(Number(hold))
else if (!navigator.webdriver) {
  const t0 = performance.now()
  const loop = async () => {
    await render(((performance.now() - t0) / 1000) % tl.duration)
    requestAnimationFrame(loop)
  }
  loop()
} else await render(0)
