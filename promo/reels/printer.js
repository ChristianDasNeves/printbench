// Printer status on the dashboard, next to the queue and the latest prints.

export default {
  id: 'printer',
  title: 'Is it still printing?',
  bpm: 116,
  music: 'drive',
  cover: 1.5,
  scenes: [
    { type: 'hook', bars: 1, lines: ['Is it', '*still*', 'printing?'] },
    {
      type: 'media',
      bars: 3,
      clip: 'dashboard-printer',
      kicker: 'Printers',
      head: 'Your printer,\n*on the dashboard.*',
      cam: [
        { at: 0, x: 276, y: 110, w: 460 },
        { at: 2.5, x: 262, y: 40, w: 760, move: 1 },
        // The page only scrolls so far: this is its lower part, with the latest prints.
        { at: 4.6, x: 262, y: 290, w: 760, move: 1 },
      ],
    },
    {
      type: 'media',
      bars: 2,
      clip: 'queue-add',
      kicker: 'Queue',
      head: 'And what is\n*up next.*',
      cam: [{ at: 0, x: 262, y: 0, w: 800 }],
    },
    { type: 'outro', bars: 2, chips: ['Status', 'Queue', 'History'] },
  ],
  post: {
    caption:
      'See what is on the printer and how long is left, next to the queue and your latest prints. PrintBench is self-hosted and open source.',
    hashtags: ['3dprinting', '3dprinter', 'bambulab', 'selfhosted', 'homelab', 'printbench'],
  },
}
