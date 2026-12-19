// Your files, your server: libraries point at folders you already have.

export default {
  id: 'selfhosted',
  title: 'Your files, your server',
  bpm: 112,
  music: 'chill',
  cover: 1.6,
  scenes: [
    { type: 'hook', bars: 1, lines: ['Free.', 'Open source.', '*Self-hosted.*'] },
    { type: 'hook', bars: 1, lines: ['Your files', 'stay on', '*your* server.'] },
    {
      type: 'media',
      bars: 2,
      clip: 'add-library',
      kicker: 'Self-hosted',
      head: 'Point it at the folders\n*you already have.*',
      cam: [{ at: 0, x: 262, y: 0, w: 800 }],
    },
    {
      type: 'media',
      bars: 2,
      clip: 'add-library',
      from: 4.4,
      kicker: 'Read-only',
      head: 'Mounted read-only.\n*Nothing gets moved.*',
      cam: [{ at: 0, x: 262, y: 0, w: 800 }],
    },
    {
      type: 'outro',
      bars: 2,
      tagline: 'Runs on hardware\n*you control.*',
      chips: ['Local disk', 'NAS', 'S3'],
    },
  ],
  post: {
    caption:
      'PrintBench is free, open source and runs on hardware you control. Point it at the folders you already have; existing libraries are mounted read-only, so nothing gets moved.',
    hashtags: ['selfhosted', 'homelab', 'docker', 'opensource', '3dprinting', 'nas', 'printbench'],
  },
}
