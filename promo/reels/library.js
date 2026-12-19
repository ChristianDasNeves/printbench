// The folder of badly named files, and what PrintBench turns it into.

export default {
  id: 'library',
  title: 'Your STL folder is chaos',
  bpm: 112,
  music: 'bright',
  cover: 1.6,
  scenes: [
    { type: 'hook', bars: 1, lines: ['Your', '*downloads*', 'folder:'], chaos: true },
    {
      type: 'hook',
      bars: 1,
      lines: ['*final_v2_FINAL*', '(3).stl'],
      chaos: true,
      chaosOffset: 2,
      seed: 23,
    },
    {
      type: 'media',
      bars: 3,
      clip: 'models-browse',
      kicker: 'Library',
      head: 'Every file thumbnailed,\n*named and sorted.*',
      cam: [
        { at: 0, x: 256, y: 0, w: 1024 },
        { at: 3.6, focus: 'card', pad: 120, move: 1 },
        { at: 5.4, x: 268, y: 30, w: 700, move: 0.8 },
      ],
    },
    {
      type: 'outro',
      bars: 2,
      tagline: 'Point it at your folders.\n*It does the rest.*',
      chips: ['STL', '3MF', 'OBJ', 'PLY'],
    },
  ],
  post: {
    caption:
      'Point PrintBench at the folders (or NAS) you already have. Every STL, 3MF, OBJ and PLY gets a thumbnail, its size and a proper name. Self-hosted and open source.',
    hashtags: [
      '3dprinting',
      'stl',
      '3dprintingcommunity',
      'selfhosted',
      'homelab',
      'organization',
      'printbench',
    ],
  },
}
