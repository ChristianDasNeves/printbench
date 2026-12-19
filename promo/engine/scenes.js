// Scene types a reel is built from. Each takes its entry from the reel file and
// returns { el, update(local, len) }, where local is seconds into the scene.
// update may return a promise (a footage frame decoding); render waits for it.

import { clamp, inCubic, inOutCubic, lerp, markup, outBack, outCubic, seg } from './core.js'
import { logo } from './brand.js'

const html = (markup) => {
  const el = document.createElement('div')
  el.className = 'scene'
  el.innerHTML = markup
  return el
}

/** Lines that rise in one after another, and leave together at the end of the scene. */
function riseIn(parts, local, len, { delay = 0.05, step = 0.12, exit = 0.25 } = {}) {
  const out = seg(local, len - exit, len, inCubic)
  parts.forEach((part, i) => {
    const k = seg(local, delay + i * step, delay + i * step + 0.55)
    part.style.opacity = k * (1 - out)
    part.style.transform = `translateY(${(1 - k) * 50 - out * 30}px)`
  })
}

function headline(scene) {
  const kicker = scene.kicker ? `<div class="kicker grad line">${scene.kicker}</div>` : ''
  const lines = String(scene.head ?? '')
    .split('\n')
    .map((line) => `<span class="line">${markup(line)}</span>`)
    .join('')
  return `<div class="head">${kicker}${lines}</div>`
}

// ---------------------------------------------------------------- hook

const FILES = [
  'bin_4x2_FINAL.stl',
  'bin_4x2_FINAL_v2.stl',
  'gear-set (1).3mf',
  'pendant_fixed_REAL.stl',
  'untitled-7.obj',
  'phone stand NEW.stl',
  'vase_spiral_0.4mm.3mf',
  'download (14).zip',
  'tower_supports_v3.stl',
  'Copy of planter.ply',
  'pawn_scaled_110%.stl',
  'clip_final_final.3mf',
  'keychain(2).stl',
  'organiser-remix.stl',
  'terrain_tile_B.obj',
  'bit_holder_v7.3mf',
  'New Folder (3)/',
  'rocket_DO_NOT_DELETE.stl',
  'pot_set_print_me.3mf',
  'test_cube_17.stl',
]

function rng(seed) {
  let s = seed >>> 0
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
}

/** Big words that land one at a time: the first two seconds that stop the scroll. */
export function hook(scene) {
  const words = []
  const lines = scene.lines
    .map((line) => {
      // A highlight may span words (`*3D printer.*`), but each word animates alone.
      let open = false
      const spans = line.split(' ').map((word) => {
        words.push(word)
        const starts = word.startsWith('*')
        const text = markup(word.replace(/\*/g, ''))
        const grad = open || starts
        open = word.endsWith('*') ? false : open || starts
        return `<span class="word${grad ? ' grad' : ''}">${text}</span>`
      })
      return `<div>${spans.join('')}</div>`
    })
    .join('')
  const sub = scene.sub ? `<div class="hook-sub">${markup(scene.sub)}</div>` : ''
  const el = html(
    `${scene.chaos ? '<div class="chaos"></div>' : ''}<div class="hook">${lines}${sub}</div>`,
  )

  const chips = []
  if (scene.chaos) {
    const random = rng(scene.seed ?? 7)
    const box = el.querySelector('.chaos')
    for (let i = 0; i < 22; i++) {
      const chip = document.createElement('div')
      chip.className = 'file'
      chip.textContent = FILES[i % FILES.length]
      box.append(chip)
      chips.push({
        chip,
        x: -120 + random() * 1100,
        y: 120 + random() * 1700,
        r: (random() - 0.5) * 24,
        vx: (random() - 0.5) * 60,
        vy: (random() - 0.5) * 50,
        vr: (random() - 0.5) * 10,
        delay: random() * 0.6,
        blur: random() < 0.4 ? 3 : 0,
      })
    }
  }
  const wordEls = [...el.querySelectorAll('.word')]
  const subEl = el.querySelector('.hook-sub')

  return {
    el,
    update(local, len) {
      const out = seg(local, len - 0.22, len, inCubic)
      wordEls.forEach((word, i) => {
        const k = seg(
          local,
          0.02 + i * (scene.pace ?? 0.1),
          0.32 + i * (scene.pace ?? 0.1),
          (t) => t,
        )
        const pop = outBack(k)
        word.style.opacity = clamp(k * 2) * (1 - out)
        word.style.transform = `translateY(${(1 - pop) * 40}px) scale(${lerp(0.7, 1, pop) + out * 0.05})`
      })
      if (subEl) {
        const k = seg(
          local,
          0.15 + wordEls.length * (scene.pace ?? 0.1),
          0.6 + wordEls.length * (scene.pace ?? 0.1),
        )
        subEl.style.opacity = k * (1 - out)
        subEl.style.transform = `translateY(${(1 - k) * 24}px)`
      }
      for (const c of chips) {
        const k = seg(local, c.delay * 0.4, c.delay * 0.4 + 0.4)
        const t = local + (scene.chaosOffset ?? 0)
        c.chip.style.opacity = k * 0.55 * (1 - out)
        c.chip.style.filter = c.blur ? `blur(${c.blur}px)` : ''
        c.chip.style.transform = `translate(${c.x + c.vx * t}px, ${c.y + c.vy * t}px) rotate(${c.r + c.vr * t}deg) scale(${lerp(0.8, 1, k)})`
      }
    },
  }
}

// ---------------------------------------------------------------- keys

/** Keycaps that drop in and get pressed on the beat. */
export function keys(scene, ctx) {
  const caps = scene.keys.map((key) => `<div class="cap">${key}</div>`).join('')
  const el = html(`${headline({ ...scene, head: scene.head })}<div class="keys">${caps}</div>`)
  el.querySelector('.head').style.cssText =
    'top: 480px; text-align: center; left: 60px; right: 60px'
  const parts = [...el.querySelectorAll('.head .line')]
  const capEls = [...el.querySelectorAll('.keys .cap')]
  const press = scene.pressAt ?? ctx.beat * 2
  return {
    el,
    update(local, len) {
      riseIn(parts, local, len)
      const out = seg(local, len - 0.22, len, inCubic)
      capEls.forEach((cap, i) => {
        const k = seg(local, 0.1 + i * 0.14, 0.55 + i * 0.14, (t) => t)
        const drop = outBack(k)
        const down =
          seg(local, press, press + 0.06, outCubic) * (1 - seg(local, press + 0.18, press + 0.4))
        cap.style.opacity = clamp(k * 2) * (1 - out)
        cap.style.transform = `translateY(${(1 - drop) * -160 + down * 18}px) scale(${1 - out * 0.08})`
        cap.style.boxShadow = `0 ${22 - down * 16}px 0 #070b11, 0 ${40 - down * 20}px 80px rgba(0,0,0,.6), 0 0 ${down * 90}px rgba(43,191,156,${down * 0.7})`
      })
    },
  }
}

// ---------------------------------------------------------------- media

const CARD = { w: 960, h: 900, bar: 54 }
// A phone: the view sits inside a 16px bezel.
const PHONE = { w: 568, h: 928, bar: 0 }
const CURSOR = `<svg class="cursor" viewBox="0 0 24 24"><path d="M4 2 L4 19 L8.6 14.8 L11.6 21.4 L14.6 20 L11.7 13.6 L18 13.4 Z"
  fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>`

const KEY_NAMES = {
  ControlOrMeta: '⌘',
  Meta: '⌘',
  Control: 'Ctrl',
  Shift: '⇧',
  Enter: '↵',
  Escape: 'Esc',
}
const keyCaps = (combo) => combo.split('+').map((k) => KEY_NAMES[k] ?? k.toUpperCase())

/**
 * The real app in a card: a recorded clip (`clip`) or a screenshot (`image`), with
 * a camera that glides between regions. Camera keyframes are in clip seconds:
 *   { at, focus: 'mark-name', pad }   frame something the recorder marked
 *   { at, x, y, w }                   an explicit region, in the page's CSS pixels
 *   { at, full: true }                the whole width
 * `move` is how long the glide into a keyframe takes (default 0.7 s).
 */
export function media(scene, ctx) {
  const phone = scene.device === 'phone'
  const bar = !phone && scene.bar !== false
  const size = phone ? PHONE : CARD
  const el = html(`${headline(scene)}
    <div class="card${phone ? ' phone' : ''}">
      ${bar ? `<div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>${scene.url ?? 'printbench.local'}</span></div>` : ''}
      <div class="view"><img>${CURSOR}<div class="ripple"></div><div class="keytoast"></div></div>
    </div>`)
  if (scene.cardTop) el.querySelector('.card').style.top = `${scene.cardTop}px`
  const view = el.querySelector('.view')
  if (!bar) view.style.top = '0'
  const viewW = size.w
  const viewH = size.h - (bar ? size.bar : 0)
  const aspect = viewW / viewH
  const card = el.querySelector('.card')
  const img = el.querySelector('img')
  const cursor = el.querySelector('.cursor')
  const touch = Boolean(scene.clip && ctx.clips[scene.clip]?.touch)
  if (touch) cursor.outerHTML = '<div class="cursor touch"></div>'
  const ripple = el.querySelector('.ripple')
  const pointer = el.querySelector('.cursor')
  const toast = el.querySelector('.keytoast')
  const parts = [...el.querySelectorAll('.head .line')]

  const clip = scene.clip ? ctx.clips[scene.clip] : null
  const page = clip
    ? { width: clip.width, height: clip.height }
    : { width: scene.imageWidth ?? 1440, height: scene.imageHeight ?? 2000 }
  img.style.width = `${page.width}px`
  if (scene.image) img.src = `/${scene.image}`

  const region = (k) => {
    if (k.full) return { x: 0, y: k.y ?? 0, w: page.width }
    if (k.focus) {
      const box = clip?.marks[k.focus]
      if (!box) throw new Error(`clip ${scene.clip} has no mark ${k.focus}`)
      const pad = k.pad ?? 40
      const w = Math.min(
        page.width,
        Math.max(box.width + 2 * pad, (box.height + 2 * pad) * aspect, k.minW ?? 0),
      )
      const h = w / aspect
      const x = clamp(box.x + box.width / 2 - w / 2, 0, Math.max(0, page.width - w))
      const y = clamp(
        box.y + (k.anchor === 'top' ? h / 2 - pad : box.height / 2) - h / 2,
        0,
        Math.max(0, page.height - h),
      )
      return { x, y, w }
    }
    return { x: k.x ?? 0, y: k.y ?? 0, w: k.w ?? page.width }
  }
  const cam = (scene.cam ?? [{ at: 0, full: true }]).map((k) => ({ ...k, r: region(k) }))
  const mix = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t) })

  let shown = -1
  return {
    el,
    update(local, len) {
      riseIn(parts, local, len)
      const enter = seg(local, 0, 0.7)
      const out = seg(local, len - 0.25, len, inCubic)
      card.style.opacity = enter * (1 - out)
      card.style.transform = `perspective(2400px) translateY(${(1 - enter) * 120 - out * 40}px) rotateX(${(1 - enter) * 8}deg) scale(${lerp(0.94, 1, enter) - out * 0.03})`

      const ct = (scene.from ?? 0) + local * (scene.rate ?? 1)
      let r = cam[0].r
      for (const k of cam.slice(1)) {
        const p = seg(ct, k.at - (k.move ?? 0.7), k.at, inOutCubic)
        if (p > 0) r = mix(r, k.r, p)
      }
      // A slow push-in keeps even a held shot alive.
      const push = 1 - (scene.push ?? 0.04) * (local / len)
      const w = r.w * push
      const x = r.x + (r.w - w) / 2
      const y = r.y + (r.w - w) / (2 * aspect)
      const s = viewW / w
      img.style.transform = `translate(${-x * s}px, ${-y * s}px) scale(${s})`

      if (!clip) {
        pointer.style.opacity = 0
        ripple.style.opacity = 0
        return img.decode().catch(() => {})
      }
      const f = clamp(Math.floor(ct * clip.fps), 0, clip.frames - 1)
      const [cx, cy, down, visible] = clip.cursor[f]
      pointer.style.opacity = visible ? (touch ? 0.9 : 1) : 0
      pointer.style.transform = touch
        ? `translate(${(cx - x) * s - 34}px, ${(cy - y) * s - 34}px) scale(${down ? 0.8 : 1})`
        : `translate(${(cx - x) * s - 6}px, ${(cy - y) * s - 4}px) scale(${down ? 0.86 : 1})`

      const click = clip.events
        .filter((e) => e.type === 'click' && f >= e.frame && f < e.frame + 14)
        .at(-1)
      if (click) {
        const k = (f - click.frame) / 14
        ripple.style.opacity = 1 - k
        ripple.style.transform = `translate(${(click.x - x) * s}px, ${(click.y - y) * s}px) scale(${lerp(0.3, 1.2, outCubic(k))})`
      } else ripple.style.opacity = 0

      const key = clip.events
        .filter((e) => e.type === 'key' && f >= e.frame && f < e.frame + clip.fps * 1.4)
        .at(-1)
      if (key && scene.keyToast !== false) {
        const k = (f - key.frame) / (clip.fps * 1.4)
        if (toast.dataset.key !== key.key) {
          toast.dataset.key = key.key
          toast.innerHTML = keyCaps(key.key)
            .map((c) => `<div class="cap">${c}</div>`)
            .join('')
        }
        toast.style.opacity = seg(k, 0, 0.1) * (1 - seg(k, 0.75, 1))
        toast.style.transform = `translateY(${(1 - outBack(seg(k, 0, 0.25, (t) => t))) * 30}px)`
      } else toast.style.opacity = 0

      if (f === shown) return
      shown = f
      img.src = `/promo/footage/out/${scene.clip}/frames/${String(f + 1).padStart(5, '0')}.jpg`
      return img.decode().catch(() => {})
    },
  }
}

// ---------------------------------------------------------------- outro

export function outro(scene) {
  const chips = (scene.chips ?? []).map((c) => `<div class="chip">${c}</div>`).join('')
  const el = html(`<div class="center">
      ${logo()}
      <div class="word-mark">PrintBench</div>
      <div class="tagline">${markup(scene.tagline ?? 'Your 3D print library,\n*self-hosted.*')}</div>
      ${chips ? `<div class="chips">${chips}</div>` : ''}
      <div class="url-big grad">${scene.url ?? 'printbench.app'}</div>
    </div>`)
  const mark = el.querySelector('.logo')
  const strokes = [...el.querySelectorAll('.lp')]
  const items = [...el.querySelectorAll('.word-mark, .tagline, .chips, .url-big')]
  return {
    el,
    update(local) {
      const k = seg(local, 0, 0.7)
      mark.style.opacity = k
      mark.style.transform = `scale(${lerp(0.7, 1, outBack(clamp(local / 0.7)))}) rotate(${(1 - k) * -10}deg)`
      strokes.forEach((p, i) => {
        const length = p.getTotalLength()
        const d = seg(local, 0.1 + i * 0.12, 0.9 + i * 0.12, inOutCubic)
        p.style.strokeDasharray = length
        p.style.strokeDashoffset = length * (1 - d)
      })
      items.forEach((item, i) => {
        const d = seg(local, 0.45 + i * 0.18, 1.05 + i * 0.18)
        item.style.opacity = d
        item.style.transform = `translateY(${(1 - d) * 30}px)`
      })
    },
  }
}

export const SCENES = { hook, keys, media, outro }
