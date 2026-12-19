// Filament tracking: the spool list, the low one, and what it was used for.

export default {
  id: 'filament',
  title: 'How much is left on that spool?',
  bpm: 120,
  music: 'drive',
  cover: 1.5,
  scenes: [
    { type: 'hook', bars: 1, lines: ['How much is', '*left*', 'on that spool?'] },
    {
      type: 'media',
      bars: 2,
      clip: 'filament-spools',
      url: 'printbench.local/filaments',
      kicker: 'Filament',
      head: 'Every spool,\n*every gram.*',
      cam: [
        { at: 0, x: 270, y: 60, w: 1000 },
        { at: 1.9, focus: 'low', pad: 40, move: 1.2 },
        // Back out before the spool's page replaces the list.
        { at: 3.3, x: 270, y: 0, w: 760, move: 0.5 },
      ],
    },
    {
      type: 'media',
      bars: 2,
      clip: 'filament-spools',
      from: 3.6,
      url: 'printbench.local/filaments',
      kicker: 'Usage',
      head: 'Updated after\n*every print.*',
      cam: [
        { at: 0, x: 270, y: 0, w: 760 },
        { at: 5.6, focus: 'usage', pad: 30, minW: 760, anchor: 'top', move: 1.2 },
      ],
    },
    { type: 'outro', bars: 2, chips: ['Spools', 'Low stock', 'Usage'] },
  ],
  post: {
    caption:
      'Know what is on the shelf before you start a 9-hour print. PrintBench tracks every spool, where it lives and how much is left after each print. Self-hosted and open source.',
    hashtags: ['3dprinting', 'filament', 'pla', 'petg', 'selfhosted', 'printbench'],
  },
}
