# Promo reels

Vertical (1080×1920, 30 fps) promo videos for TikTok, Instagram Reels, Facebook Reels and
YouTube Shorts. They show the real app: interaction clips recorded from the sample instance
the docs screenshots use, plus stills, set to original music generated for each reel.

```
footage/   clips.ts (what to record), recorder.ts, record.mts -> footage/out/<clip>/ (gitignored)
engine/    reel.html + main.js, scenes.js (hook, keys, media, outro), brand.js, core.js, style.css
reels/     one file per reel: scenes measured in bars, camera keyframes, post copy
music.mjs  synthesised soundtrack cut to the reel's own timeline (presets: bright, drive, chill)
render.mjs frames -> MP4, music mux, cover, post text -> out/<reel>/ (gitignored)
```

## Making the videos

Needs ffmpeg with libx264 (`brew install ffmpeg`), a web build, and an **empty, migrated**
database. The recorder refuses a database that already has data, so recreate it before each run:

```bash
npm run build -w @pb/web
docker exec printbench-dev-db psql -U printbench -d printbench \
  -c "DROP DATABASE IF EXISTS printbench_promo" -c "CREATE DATABASE printbench_promo"
export DATABASE_URL=postgres://printbench:<password>@localhost:5433/printbench_promo
npm run db:migrate
npm run promo:footage                 # or: npm run promo:footage -- command-search

npm run promo -- search               # out/search/search.mp4, -no-music.mp4, -cover.jpg, -post.txt
npm run promo -- --all
```

Footage only needs recording again when a clip or the app's UI changes. Reels re-render from
it in under a minute each.

## Checking a reel

- `npm run promo -- search --stills` writes two stills per scene and `out/search/sheet.jpg`.
- `npm run promo -- search --at=6.3,7,7.8` writes stills at those seconds instead.
- Add `--safe` to shade what TikTok and Instagram cover with their own buttons and captions.
  Text must stay clear of it.
- `npm run promo -- --serve` serves the engine. Open the printed URL to play a reel in a
  browser (`&t=<seconds>` holds one moment, `&safe` shows the overlay).

## Writing a reel

Copy `reels/search.js`. A reel has a `bpm` and every scene has a length in `bars`, so cuts
land on the beat. A typical reel is:

1. a `hook` (1–2 bars): the first two seconds are what stops the scroll
2. one or more `media` scenes: a recorded `clip` or a screenshot `image`, with a headline
3. an `outro` (2 bars)

A media scene's `cam` keyframes point the camera at things the recorder `mark`ed in the clip,
by name, so a layout change moves the camera with it. If a reel needs a new interaction, add
a clip to `footage/clips.ts` and record it.

The recorder runs the page on a fake clock and takes one screenshot per frame, so clips are
smooth and the same on every run. The browser draws no pointer in screenshots, so the
recorder logs the pointer and the engine draws it, along with click ripples and key badges.
