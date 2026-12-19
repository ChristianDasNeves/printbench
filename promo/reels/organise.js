// Collections, tags and creators.

export default {
  id: 'organise',
  title: 'Collections, creators and tags',
  bpm: 112,
  music: 'bright',
  cover: 1.6,
  scenes: [
    {
      type: 'hook',
      bars: 1,
      lines: ['Folders inside', 'folders inside', '*folders.*'],
      chaos: true,
    },
    {
      type: 'media',
      bars: 3,
      clip: 'collections-browse',
      kicker: 'Collections',
      head: 'Group models\n*your way.*',
      cam: [{ at: 0, x: 262, y: 0, w: 640 }],
    },
    {
      type: 'media',
      bars: 2,
      image: 'screenshots/2026-12-03/creators.png',
      imageHeight: 1024,
      url: 'printbench.local/creators',
      kicker: 'Creators',
      head: 'Find everything by\n*who made it.*',
      cam: [
        { at: 0, x: 250, y: 0, w: 760 },
        { at: 3.2, x: 640, y: 0, w: 760, move: 2 },
      ],
    },
    { type: 'outro', bars: 2, chips: ['Collections', 'Tags', 'Creators'] },
  ],
  post: {
    caption:
      'Collections (inside collections), tags and creators, without moving a single file on disk. PrintBench is self-hosted and open source.',
    hashtags: ['3dprinting', 'stl', 'organization', 'selfhosted', 'printbench'],
  },
}
