// Print requests from the household, typed however people ask.

export default {
  id: 'queue',
  title: 'Print requests from the whole household',
  bpm: 104,
  music: 'chill',
  cover: 1.8,
  scenes: [
    { type: 'hook', bars: 1, lines: ['“Can you', 'print me *one*', 'of those?”'] },
    { type: 'hook', bars: 1, lines: ['Every house', 'with a *3D printer.*'] },
    {
      type: 'media',
      bars: 4,
      clip: 'queue-add',
      kicker: 'Print queue',
      head: 'Paste the wish list.\n*PrintBench sorts it.*',
      cam: [
        { at: 0, x: 256, y: 0, w: 1024 },
        { at: 1.8, focus: 'form', pad: 24, minW: 560, move: 0.8 },
        { at: 6.4, focus: 'preview', pad: 60, minW: 620, anchor: 'top', move: 0.9 },
      ],
    },
    { type: 'outro', bars: 2, chips: ['Requests', 'Queue', 'History'] },
  ],
  post: {
    caption:
      '“Can you print me one of those?” Paste the requests in however they arrive and PrintBench matches them to models in your library and queues them up. Self-hosted, open source.',
    hashtags: ['3dprinting', '3dprinter', 'printqueue', 'selfhosted', 'homelab', 'printbench'],
  },
}
