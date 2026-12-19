// The PrintBench mark (same paths as screenshots/logo.svg) and the moving backdrop
// every reel sits on, so the batch reads as one series.

const PATHS = [
  'M16,116 L16,12 L62,12 A39,39 0 0 1 62,90 L16,90',
  'M28,110 L28,24 L62,24 A27,27 0 0 1 62,78 L28,78',
  'M40,104 L40,36 L62,36 A15,15 0 0 1 62,66 L40,66',
  'M52,98 L52,48 L62,48 A3,3 0 0 1 62,54 L52,54',
]

let gradients = 0
export function logo(className = 'logo') {
  const id = `pbMark${++gradients}`
  return `<svg class="${className}" viewBox="0 0 128 128">
    <defs><linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0">
      <stop offset="0%" stop-color="#1B7FDB"/><stop offset="100%" stop-color="#2BBF9C"/>
    </linearGradient></defs>
    <rect width="128" height="128" rx="30" fill="#111a25" stroke="rgba(255,255,255,.08)"/>
    <g transform="translate(18.7 14.4) scale(0.775)" fill="none" stroke="url(#${id})" stroke-width="7"
       stroke-linecap="round" stroke-linejoin="round">
      ${PATHS.map((d) => `<path class="lp" d="${d}"/>`).join('')}
    </g>
  </svg>`
}

export function backdrop(stage) {
  stage.insertAdjacentHTML(
    'afterbegin',
    '<div id="grid"></div><div class="glow" id="glowA"></div><div class="glow" id="glowB"></div>',
  )
  const grid = stage.querySelector('#grid')
  const a = stage.querySelector('#glowA')
  const b = stage.querySelector('#glowB')
  return (t) => {
    a.style.transform = `translate(${-500 + Math.sin(t * 0.35) * 200}px, ${-300 + Math.cos(t * 0.27) * 260}px)`
    b.style.transform = `translate(${400 + Math.cos(t * 0.3) * 220}px, ${1200 + Math.sin(t * 0.22) * 260}px)`
    grid.style.transform = `translate(${(t * 12) % 72}px, ${(t * 8) % 72}px)`
  }
}
