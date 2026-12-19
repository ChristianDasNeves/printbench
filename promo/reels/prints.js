// Print history, failures included.

export default {
  id: 'prints',
  title: 'Every print logged, failures included',
  bpm: 108,
  music: 'chill',
  cover: 1.6,
  scenes: [
    { type: 'hook', bars: 1, lines: ['That print', 'that *failed*', 'at 3am?'] },
    {
      type: 'media',
      bars: 4,
      clip: 'prints-failures',
      kicker: 'Print history',
      head: 'Every print logged.\n*Failures too.*',
      cam: [{ at: 0, x: 262, y: 0, w: 760 }],
    },
    {
      type: 'outro',
      bars: 2,
      tagline: 'Know what worked,\n*and what did not.*',
      chips: ['Printer', 'Material', 'Rating'],
    },
  ],
  post: {
    caption:
      'Log every print with the printer, material, time and how it came out, then filter to the failures to see what went wrong. PrintBench is self-hosted and open source.',
    hashtags: ['3dprinting', '3dprintfail', '3dprinter', 'selfhosted', 'printbench'],
  },
}
