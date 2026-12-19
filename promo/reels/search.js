// Pilot reel: ⌘K search, then the 3D preview. Scenes are measured in bars of the
// music (120 BPM, so a bar is 2 s) and every cut lands on a downbeat.

export default {
  id: 'search',
  title: 'Find any model in one keystroke',
  bpm: 120,
  music: 'bright',
  // The frame used as the cover image: the hook, fully on screen.
  cover: 1.5,
  scenes: [
    {
      type: 'hook',
      bars: 1,
      lines: ['Where did I', 'save that', '*model?*'],
      chaos: true,
    },
    {
      type: 'hook',
      bars: 1,
      lines: ['*4,000* files.', 'No idea.'],
      chaos: true,
      chaosOffset: 2,
      seed: 11,
    },
    {
      type: 'keys',
      bars: 1,
      head: 'Just press',
      keys: ['⌘', 'K'],
    },
    {
      type: 'media',
      bars: 3,
      clip: 'command-search',
      from: 0.45,
      kicker: 'Search',
      head: 'Type a few letters.\n*It is already there.*',
      cam: [
        { at: 0, focus: 'menu-empty', pad: 60, minW: 760 },
        { at: 2.3, focus: 'menu', pad: 30, move: 0.8 },
        // Heading, actions and preview: the page's sidebar and side panel are cropped out.
        { at: 4.1, x: 268, y: 30, w: 700, move: 0.9 },
      ],
    },
    {
      type: 'media',
      bars: 2,
      clip: 'viewer-spin',
      from: 0.3,
      kicker: 'Preview',
      head: 'Spin it in *3D*\nbefore you print.',
      push: 0.06,
      cam: [{ at: 0, focus: 'viewer', pad: 10 }],
    },
    {
      type: 'outro',
      bars: 2,
      tagline: 'Your 3D print library,\n*self-hosted.*',
      chips: ['STL', '3MF', 'OBJ', 'PLY'],
      url: 'printbench.app',
    },
  ],
  post: {
    caption:
      'Somewhere in that folder is the model you want. PrintBench finds it in a keystroke, and shows it in 3D before you print. Self-hosted and open source.',
    hashtags: [
      '3dprinting',
      '3dprinter',
      'selfhosted',
      'homelab',
      'opensource',
      'stl',
      'bambulab',
      'printbench',
    ],
  },
}
