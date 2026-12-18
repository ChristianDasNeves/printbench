# Plan: Blink camera snapshots for Bambu prints (v1)

Status: **built, in review** · Written 2026-12-18 · Branch: `feat/blink-camera-snapshots`

PrintBench can follow a Bambu print through Bambu Cloud, but it cannot show you the printer. Many people
already have a Blink camera on their printer. This plan connects a Blink account, puts a recent picture
beside each monitored print on the Dashboard, and keeps the pictures taken during a job with that print's
history.

Blink has no public API. The client is a TypeScript port of the parts of
[fronzbot/blinkpy](https://github.com/fronzbot/blinkpy) (MIT) that we need. A spike on 2026-12-18 ran that
port against a real account (§3).

---

## 1. Decisions already made

| Topic          | Decision                                                                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scope          | **Still snapshots only.** No live view in v1 (§9).                                                                                                     |
| Where it shows | **Beside Bambu Cloud-monitored printers** on the Dashboard. OctoPrint, Moonraker and PrusaLink hosts are send-only today, so they have no job to show. |
| Language       | **TypeScript in `packages/core`, no Python sidecar.** Postgres stays the only dependency.                                                              |
| Shape          | **Modelled on the Bambu Cloud monitor:** opt-in in Admin → Printers, beta, one account per instance, the worker does all Blink traffic.                |
| Camera link    | **One camera per Bambu printer.** A camera is linked to at most one printer.                                                                           |

## 2. Goals and non-goals

**Goals**

- An admin connects a Blink account, picks a camera and links it to a Bambu printer in a few clicks.
- While a linked printer is printing, the Dashboard shows a picture no older than the chosen interval.
- The pictures from a job can be attached to the print when it is logged, and appear with it in print history.
- Be gentle with Blink and with battery cameras: few API calls, few wake-ups, and no retry storms.

**Non-goals for v1**

- Live view (§9), clips, motion events, arming or disarming, and other Blink settings.
- Cameras beside non-Bambu print hosts, or cameras with no printer at all.
- More than one Blink account per instance.
- Timelapse video assembled from snapshots (a natural v1.x; the stored frames make it possible).

---

## 3. What the spike proved

The spike used a self-contained script with no dependencies and Node 24's built-in `fetch`, so it tested
exactly what the worker would send. It ran against one Blink Indoor camera (`catalina_indoor`) on a sync
module, and the account also had a doorbell.

| Question                     | Answer                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Will Blink accept Node?      | **Yes.** blinkpy issue #1329 (sign-in rejected by TLS fingerprint) did not affect us.                                                                               |
| How is the code delivered?   | **By SMS** on this account (`tsv_state: "sms"`, `tsv_methods: ["sms","whatsapp","voice"]`), not email. The UI must name the channel Blink reports, not assume one.  |
| Token lifetime               | 240 minutes. The refresh-token grant works and **rotates the refresh token**, so the new one must be saved every time.                                              |
| Snapshot time                | 4.5 to 8 s from request to "complete".                                                                                                                              |
| Image                        | 1280×720 JPEG, about 75 KB.                                                                                                                                         |
| First-ever snapshot          | **Failed** with command `status_code: 524` "Thumbnail failed" (`state_condition: "error"` from the device). A retry 20 s later worked. The client must expect this. |
| Download straight after done | **400 `{"code":723,"message":"Media corrupt"}`** until the upload lands, then 200. "Complete" means captured, not uploaded, so the download must retry.             |
| Disarmed camera              | Snapshots work with motion detection off (`enabled: false`).                                                                                                        |
| Power                        | The camera reported `ac_power: false` and a battery level. Both are readable, so the UI can warn when a camera is on batteries.                                     |

### 3.1 The Blink calls v1 needs

Base host after sign-in: `https://rest-{tier}.immedia-semi.com`, with `tier` and `account_id` taken from
`GET https://rest-prod.immedia-semi.com/api/v1/users/tier_info`.

| Purpose               | Call                                                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in               | OAuth 2 authorisation code + PKCE at `api.oauth.blink.com`: `GET /oauth/v2/authorize`, `GET` + `POST /oauth/v2/signin`, `POST /oauth/v2/2fa/verify` |
| Tokens                | `POST /oauth/token` (`authorization_code`, then `refresh_token`), `client_id=ios`, with a fixed `hardware_id` UUID                                  |
| Cameras               | `GET /api/v3/accounts/{account}/homescreen`: `cameras` (battery and Indoor), `owls` (Mini, wired floodlight), `doorbells`                           |
| Snapshot (default)    | `POST /network/{network}/camera/{camera}/thumbnail`                                                                                                 |
| Snapshot (Mini, bell) | `POST /api/v1/accounts/{account}/networks/{network}/{owls\|doorbells}/{camera}/thumbnail`                                                           |
| Wait for it           | `GET /network/{network}/command/{command}` until `complete`. Any `status_code` other than 908 is a failure.                                         |
| Image                 | Re-read the homescreen. The camera's `thumbnail` is the path of the new image. `GET` it with the bearer token.                                      |
| Power and battery     | `GET /network/{network}/camera/{camera}/config` (`last_connect.ac_power`, `battery_state`)                                                          |

---

## 4. Architecture

```
Admin → Printers (web) ── server actions ──▶ packages/core/services/blink-monitor*.ts ──▶ Postgres
                                                     │
                                                     └── blink-cloud.ts (HTTP client, no DB)
                                                                ▲
worker: apps/worker/src/blink/monitor.ts ── tick ───────────────┘
   reads bambu_cloud_status ─▶ decides which cameras are due ─▶ snaps ─▶ @pb/mesh renderPhoto ─▶ photo store
                                                                                          └─▶ print_job_snapshots

Dashboard (web) ── /api/printer-status (extended) ──▶ latest snapshot per printer
                ── /api/camera-snapshots/{id}/{variant} ──▶ image, served like model photos
```

| Piece                                                                     | Location                                                | Why                                                                                                                   |
| ------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Blink HTTP client: sign-in steps, refresh, homescreen, snapshot, download | **new** `packages/core/src/services/blink-cloud.ts`     | Framework-free. The web runs sign-in and the worker runs snapshots, so both need it.                                  |
| Connection, sign-in state, camera selection, linking, settings            | **new** `blink-monitor.ts`, `blink-monitor-sign-in.ts`  | Mirrors `bambu-monitor.ts` and `bambu-monitor-sign-in.ts`, including the advisory lock and `printhost:manage` checks. |
| Snapshot scheduling (pure: given state and time, what is due?)            | **new** `packages/core/src/services/blink-schedule.ts`  | A pure function is testable without Blink or Postgres.                                                                |
| Snapshot rows, retention, linking to print runs                           | **new** `packages/core/src/services/print-snapshots.ts` | The print form and the worker both write here.                                                                        |
| The loop                                                                  | **new** `apps/worker/src/blink/monitor.ts`              | Long-running outbound HTTP belongs off the web tier, like the Bambu monitor.                                          |
| Admin UI                                                                  | `apps/web/app/(app)/admin/printers/blink-*.tsx`         | Next to `bambu-cloud-settings.tsx`. The camera link is only meaningful against those printers.                        |

Image rendering reuses `renderPhoto` from `@pb/mesh` (WebP display and thumb renditions) and the existing
photo store under `DATA_DIR`. A 75 KB JPEG passes easily through the photo size limits.

---

## 5. Data model

All tables are generated by `npm run db:generate`.

**`blink_connection`**: single row, `id = 'instance'`, like `bambu_cloud_connection`.

| Column               | Notes                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `credentials`        | `encryptSecret({ accessToken, refreshToken, expiresAt })`. Nullable: a backup without a passphrase leaves it empty and the admin signs in again. |
| `hardware_id`        | The UUID we present as our "phone". Kept across sign-ins so Blink does not treat each sign-in as a new device.                                   |
| `account_id`, `tier` | From `tier_info`.                                                                                                                                |
| `generation`         | New UUID on every sign-in, as Bambu does, so a worker holding old tokens notices.                                                                |
| `status`             | `ok`, `sign-in-required` or `unreachable`, with `status_at` and `last_error` (short text, never a token).                                        |

The password is never stored. Mid-sign-in state (cookies, CSRF token, PKCE verifier) goes in the
`verification` table, encrypted, under a `printbench:blink:sign-in` id, exactly as `BAMBU_SIGN_IN_ID` does.

**`blink_cameras`**: one row per camera on the account.

| Column                       | Notes                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `blink_id`, `network_id`     | Unique together.                                                                                            |
| `kind`                       | `default`, `mini` or `doorbell`, which picks the endpoint family.                                           |
| `product_type`, `name`       | For display (`catalina_indoor`, "3D Printer Monitor").                                                      |
| `bambu_printer_id`           | Nullable, unique, FK to `bambu_cloud_printers` with `on delete set null`. Set means the camera is in use.   |
| `interval_min`               | Default 10, minimum 5, maximum 60.                                                                          |
| `on_battery`, `battery`      | Last seen. Drives the battery warning.                                                                      |
| `missing`                    | Linked, but absent from the latest homescreen. Same rule as Bambu printers: marked, never deleted silently. |
| `snap_requested_at`          | Set by "Take one now". The worker picks it up on its next tick.                                             |
| `last_snap_at`, `last_error` | For the schedule and the admin status line.                                                                 |

**`print_job_snapshots`**: one row per picture.

| Column                                                               | Notes                                                                                                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `bambu_printer_id`                                                   | FK, `on delete cascade`.                                                                                                             |
| `job_key`                                                            | From `BambuPrintStatus`: `jobId`, else `subtaskId`, else `fileName` with the job's first-seen time. It groups pictures into one job. |
| `job_name`                                                           | `subtaskName` or `fileName`, for the print form's picker.                                                                            |
| `moment`                                                             | `start`, `progress`, `paused`, `end` or `manual`.                                                                                    |
| `progress`                                                           | Percent at the time, when known.                                                                                                     |
| `print_run_id`                                                       | Nullable, FK to `print_runs` with `on delete set null`, mirroring `model_photos`.                                                    |
| `image_key`, `thumb_key`, `width`, `height`, `byte_size`, `taken_at` | As in `model_photos`.                                                                                                                |

Index on `(bambu_printer_id, job_key, taken_at)` and on `print_run_id`.

**Why not `model_photos`?** It needs a `model_id`, and a live Bambu job knows only a job name, not a model.
Snapshots attach to a model only once someone logs the print (§7.3).

### 5.1 Retention and backups

- One 10-hour print at the default interval is about 62 pictures, roughly 3–4 MB as WebP.
- **Unlinked snapshots are deleted after 14 days** by a daily worker job, along with their stored files. A
  job nobody logged is not history.
- **Linked snapshots are kept** with the print. Each job is capped at 150 pictures. Past the cap, every
  other progress picture is thinned out, and `start`, `end` and `manual` are always kept.
- Backups: `blink_connection` credentials follow the same passphrase rule as Bambu. `print_job_snapshots`
  rows and linked images are backed up like `model_photos`. Unlinked ones are left out (open question 1).

---

## 6. The worker loop

`apps/worker/src/blink/monitor.ts` runs a tick every 5 s, alongside the Bambu monitor. Most ticks touch only
Postgres.

### 6.1 What is due

`blink-schedule.ts` decides from each linked camera's state and its printer's `bambu_cloud_status`:

| Printer state change                         | Picture                                            |
| -------------------------------------------- | -------------------------------------------------- |
| Enters `printing` (new `job_key`)            | `start`, about 60 s in, so the first layer is down |
| Still `printing`, `interval_min` elapsed     | `progress`                                         |
| Enters `paused`                              | `paused`, once                                     |
| Enters `finished` or `failed`                | `end`, once                                        |
| `snap_requested_at` set                      | `manual`, at any state, subject to the cooldown    |
| `idle`, `offline`, `stale`, sign-in required | Nothing                                            |

Limits apply regardless of what is due:

- At most one command in flight per camera, because Blink queues commands per sync module.
- At least 60 s between pictures from one camera, and a `manual` request inside that window is ignored.
- Account-wide, at most one Blink API call every 5 s on average. blinkpy's README advises against polling
  faster than 60 s, and we only call Blink when a picture is due.

### 6.2 Taking a picture

1. Refresh the access token if it has under 5 minutes left. Save the rotated refresh token in the same
   transaction that records the new access token. If refresh fails with 400 or 401, set the connection to
   `sign-in-required` and stop all cameras.
2. `POST …/thumbnail`, then poll the command every 1 s for up to 60 s.
3. If the command fails (`status_code` other than 908), retry **once** after 30 s. If that also fails, record
   `last_error` and wait for the next due time. Never retry in a loop: every attempt wakes a battery camera.
4. Read the homescreen and take the camera's new `thumbnail` path. This read also refreshes `on_battery`,
   `battery`, the name and `missing`.
5. Download it. On 400 with code 723, retry every 1 s for up to 15 s.
6. `renderPhoto` → photo store → `print_job_snapshots` row.

Blink being down or slow (network errors, 5xx, 429) backs off from 30 s to 5 minutes with jitter, using the
same `TIMING` pattern as the Bambu monitor. The worker heartbeat and the "worker stopped" status reuse the
Bambu monitor's approach.

---

## 7. User interface

### 7.1 Admin → Printers → Blink cameras (beta)

Shown below the Bambu Cloud section, and only offered once at least one Bambu printer is selected.

1. **Connect:** email and password. Blink replies that a code is needed and names the channel. We show
   "Enter the code Blink sent by SMS to the phone ending 07" using `tsv_state` and the masked `phone`, and
   fall back to "by email" or a generic message for other channels.
2. **Cameras:** every camera on the account, with type, whether it is on batteries, and battery state. Each
   has a printer drop-down (Bambu printers that have no camera yet), an interval (5, 10, 15, 30 or 60 min)
   and "Take a test picture".
3. **Status line:** connected, sign-in required, Blink unreachable, or worker stopped, as for Bambu.
4. **Battery warning** on any linked camera with `on_battery`: "This camera is running on batteries. Each
   picture wakes it, so a 10-minute interval during long prints will drain them faster. Plug it in by USB or
   choose a longer interval."
5. **Disconnect:** deletes the connection, camera rows and sign-in state. Snapshots stay; they are history.

A note under the section says the integration uses Blink's unofficial app API, may stop working when Blink
changes it, and that Blink may list PrintBench as a new phone signed in to the account.

### 7.2 Dashboard

`BambuPrinterStatus` gains a picture for a printer with a linked camera:

- Shown while the printer is `preparing`, `printing` or `paused`, and for 30 minutes after `finished` or
  `failed` so the end picture can be seen.
- The thumb rendition sits beside the progress row, with "Taken 4 min ago". Selecting it opens the display
  rendition.
- **Take one now** (members with `printhost:view-status`) sets `snap_requested_at`. The button is disabled
  during the 60 s cooldown and shows "Taking a picture…" until a newer snapshot appears on the next 10 s
  refresh.
- `/api/printer-status` adds `{ snapshot: { id, takenAt, width, height } | null, cameraIssue }` per printer.
  Images come from a route that serves them the same way model photos are served, so nothing large passes
  through Node.

### 7.3 Print history

- **Log a print:** when the chosen printer has a linked camera and there are unlinked jobs from the last 14
  days, the form shows "Camera pictures" with those jobs (name, time and a strip of thumbs). It preselects
  the job whose `job_name` matches the model's file name, or the most recent one. Saving sets
  `print_run_id` on that job's snapshots.
- **Print record:** the pictures show as a strip in the print's entry in the model's print history, and in
  the print timeline (`apps/web/app/(app)/prints/print-timeline.tsx`).
- **Save to photos:** copies one snapshot into `model_photos` with `print_run_id` set, so it joins the
  model's gallery. The snapshot row stays.

---

## 8. Permissions, demo mode, diagnostics

| Action                                          | Permission                                 |
| ----------------------------------------------- | ------------------------------------------ |
| Connect, disconnect, link cameras, set interval | `printhost:manage` (admin)                 |
| See snapshots on the Dashboard                  | `printhost:view-status` (member)           |
| Take one now                                    | `printhost:view-status`, with the cooldown |
| Attach snapshots when logging a print           | Whoever may log the print                  |
| See attached snapshots                          | Whoever may see the print                  |

- **Demo mode:** the Blink section is hidden and `DemoPrinterStatus` shows a bundled sample picture, so the
  demo and the screenshots look complete without an account.
- **Debug report** (`packages/core/src/diagnostics/debug-report.ts`) adds connection status, camera count,
  kinds, `on_battery`, last snapshot age and last error. No ids, names or tokens.

---

## 9. Live view, deliberately left out

blinkpy proves live view is possible: `POST …/liveview` returns an `immis://` server, and a small
proprietary TLS framing protocol carries MPEG-TS (H.264 plus AAC). It is not in v1 because:

- Browsers cannot play MPEG-TS. We would need ffmpeg in the image to repackage it as HLS or fMP4, and a
  streaming path through nginx, not Next.js.
- Sessions take 30 s to 2 minutes to start and end after about 5 minutes.
- It is the heaviest battery and bandwidth cost Blink has (about 1–1.5 Mbps).
- blinkpy disables certificate verification for the relay. We would want to understand why before
  copying that.

The snapshot tables and camera link carry over unchanged if live view is added later.

---

## 10. Risks

| Risk                                                                                    | Mitigation                                                                                                                     |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Blink changes its sign-in or endpoints (blinkpy shipped several such fixes in 2025–26). | Beta label. Every Blink call is in `blink-cloud.ts`. Failures become a visible status, never a crash. Watch blinkpy releases.  |
| Blink rejects Node later (TLS fingerprinting).                                          | The spike passed today. If it changes, the status says Blink refused the sign-in, and the rest of PrintBench is unaffected.    |
| The account is flagged for unusual traffic.                                             | Pictures only while printing, a 5-minute minimum interval, a cooldown on manual pictures, and no polling when nothing is due.  |
| Battery drain on battery cameras.                                                       | Warning in Admin, conservative defaults, one retry at most.                                                                    |
| The verification code is sent again and again (blinkpy had this bug in 0.17).           | A stable `hardware_id`, and the refresh token is saved on every rotation. A new sign-in happens only when an admin starts one. |
| Tokens leak through logs or backups.                                                    | Encrypted at rest with `secret-box`, never logged, redacted in the debug report, and left out of backups without a passphrase. |

---

## 11. Delivery: pull requests in order

Each is one subject, with tests, docs and screenshots as `CLAUDE.md` requires.

1. **`feat/blink-cloud-client`**: `blink-cloud.ts` ported from the spike and blinkpy, with MIT attribution in
   the file header. Unit tests run against recorded fixtures with `fetch` stubbed: sign-in with and without
   a code, the 202 and 412 code responses, refresh rotation, a 524 command failure, and the 723 download
   retry. No UI.
2. **`feat/blink-camera-settings`**: schema and migration, `blink-monitor*.ts`, the Admin section, linking
   and a test picture (run by the worker through `snap_requested_at`). Integration tests for sign-in state,
   selection and the advisory lock.
3. **`feat/blink-snapshot-worker`**: `blink-schedule.ts` (pure, unit-tested across every row of §6.1),
   the worker loop, `print_job_snapshots`, the retention job and the backup rules.
4. **`feat/dashboard-camera-snapshot`**: the `/api/printer-status` extension, the image route, the Dashboard
   picture and Take one now, the demo sample picture, and `shots.ts` entries.
5. **`feat/print-camera-pictures`**: the print-form picker, the history and timeline strips, and Save to
   photos.

**Documentation impact:** a new "Blink cameras" page in `printbench-docs` next to the Bambu Cloud monitoring
page, plus updates to the Dashboard and print history pages. New screenshots: Admin Blink section (connected,
code entry, battery warning), the Dashboard with a picture, and the print form picker. Scenarios go in
`tests/scenarios/catalogue.json` with each PR.

---

## 12. Questions answered

1. **Back up unlinked snapshots?** Yes, as built. Pictures live in the photo store, which a backup copies
   whole, and the retention period bounds how many there are. Filtering them out would mean filtering
   table rows on export and restore as well, for little saving.
2. **Retention period:** an admin setting, `cameraSnapshotRetentionDays` (default 14, 1–365), on the Blink
   card and in the settings API.
3. **Link automatically?** No. When exactly one unclaimed job's name matches one of the model's files, the
   log-a-print form preselects it and says why. The person logging the print confirms it.
4. **Doorbells:** not listed.
5. **One camera per printer:** kept for the beta, and documented as a deliberate choice with a request
   for feedback.

## 13. Where the build differs from this plan

- **One branch, not five pull requests**, as asked. The commits follow the order in §11.
- **Jobs have their own table**, `print_camera_jobs`, holding the link to the print. Pictures hang off a
  job, and attaching a job to a print is one update.
- **Each camera keeps its latest picture** (`blink_cameras.latest_*`), so a test picture taken between
  jobs has somewhere to go. The Dashboard shows that picture.
- **The Bambu status now records the job id** (`jobId` in the status snapshot), so two prints of the same
  file are two jobs.
- **Deleting a photo checks every table that holds photo keys**, because "Save to photos" shares the
  camera picture's file rather than copying it.
- **No debug report section**: the report has none for Bambu either.
- **No demo-mode sample picture**: the Blink card is hidden in demo mode, and the simulated printer has
  no camera.
