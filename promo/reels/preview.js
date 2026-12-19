// Look before you print: a model's parts, then the 3D viewer.

export default {
  id: 'preview',
  title: 'Check it in 3D before you print',
  bpm: 116,
  music: 'bright',
  cover: 1.5,
  scenes: [
    { type: 'hook', bars: 1, lines: ['Will it', '*actually*', 'print?'] },
    {
      type: 'media',
      bars: 3,
      clip: 'gallery-switch',
      kicker: 'Preview',
      head: 'Every part of a model,\n*at a glance.*',
      cam: [{ at: 0, x: 268, y: 160, w: 720 }],
    },
    {
      type: 'media',
      bars: 2,
      clip: 'viewer-spin',
      from: 0.3,
      kicker: '3D viewer',
      head: 'Spin it. Check it.\n*Then* print it.',
      push: 0.06,
      cam: [{ at: 0, focus: 'viewer', pad: 10 }],
    },
    { type: 'outro', bars: 2, chips: ['STL', '3MF', 'OBJ', 'PLY'] },
  ],
  post: {
    caption:
      'Open any model in the browser and turn it around before you slice it: size, parts, creator and licence alongside. PrintBench is self-hosted and open source.',
    hashtags: ['3dprinting', '3dmodel', 'stl', '3mf', 'selfhosted', 'printbench'],
  },
}
