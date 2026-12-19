// The same library on a phone.

export default {
  id: 'mobile',
  title: 'Your library on your phone',
  bpm: 116,
  music: 'bright',
  cover: 1.5,
  scenes: [
    { type: 'hook', bars: 1, lines: ['Your whole', 'library,', 'on your *phone.*'] },
    {
      type: 'media',
      bars: 4,
      device: 'phone',
      clip: 'mobile-browse',
      kicker: 'Mobile',
      head: 'Browse it from\n*the workshop.*',
      push: 0,
      cam: [{ at: 0, full: true }],
    },
    {
      type: 'media',
      bars: 2,
      device: 'phone',
      clip: 'mobile-filament',
      kicker: 'Filament',
      head: 'Check the spool\n*before you print.*',
      push: 0,
      cam: [
        { at: 0, x: 0, y: 0, w: 390 },
        { at: 3.4, x: 0, y: 560, w: 390, move: 2.4 },
      ],
    },
    { type: 'outro', bars: 2, chips: ['Phone', 'Tablet', 'Desktop'] },
  ],
  post: {
    caption:
      'PrintBench works on your phone too: browse the library, check a model or a spool from next to the printer. Self-hosted and open source.',
    hashtags: ['3dprinting', 'selfhosted', 'homelab', 'mobile', 'printbench'],
  },
}
