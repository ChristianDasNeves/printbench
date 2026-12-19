// The overview: one bar per feature, for a first post or a pinned video.

// The page without the app's sidebar, in a 1280-wide clip.
const CONTENT = { at: 0, x: 256, y: 0, w: 1024 }

export default {
  id: 'teaser',
  title: 'What is PrintBench?',
  bpm: 120,
  music: 'drive',
  cover: 1.4,
  scenes: [
    {
      type: 'hook',
      bars: 1,
      lines: ['Your 3D prints', 'deserve better', 'than a *folder.*'],
      chaos: true,
    },
    {
      type: 'media',
      bars: 1,
      clip: 'models-browse',
      from: 0.4,
      kicker: 'Library',
      head: 'Every model,\n*one place.*',
      cam: [CONTENT],
    },
    {
      type: 'media',
      bars: 1,
      clip: 'command-search',
      from: 1.6,
      kicker: 'Search',
      head: 'Found in\n*a keystroke.*',
      cam: [{ at: 0, focus: 'menu', pad: 30 }],
    },
    {
      type: 'media',
      bars: 1,
      clip: 'viewer-spin',
      from: 0.6,
      kicker: 'Preview',
      head: 'Checked in *3D.*',
      cam: [{ at: 0, focus: 'viewer', pad: 10 }],
    },
    {
      type: 'media',
      bars: 1,
      clip: 'queue-add',
      from: 2.2,
      kicker: 'Queue',
      head: 'Requests,\n*sorted.*',
      cam: [{ at: 0, focus: 'form', pad: 24, minW: 560 }],
    },
    {
      type: 'media',
      bars: 1,
      clip: 'filament-spools',
      from: 0.3,
      url: 'printbench.local/filaments',
      kicker: 'Filament',
      head: 'Every spool\n*tracked.*',
      cam: [
        { at: 0, x: 270, y: 60, w: 1000 },
        { at: 1.9, focus: 'low', pad: 40, move: 1.2 },
      ],
    },
    { type: 'outro', bars: 2, chips: ['Self-hosted', 'Open source'] },
  ],
  post: {
    caption:
      'PrintBench is a self-hosted home for your 3D print files: a searchable library with 3D previews, a print queue, filament tracking and print history. Open source, runs on your own server.',
    hashtags: [
      '3dprinting',
      '3dprinter',
      'selfhosted',
      'homelab',
      'opensource',
      'stl',
      'printbench',
    ],
  },
}
