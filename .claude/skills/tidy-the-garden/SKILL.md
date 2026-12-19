---
name: tidy-the-garden
description: Weekly clean-up pass over the PrintBench codebase. Removes unused code, merges duplicated logic, simplifies over-complicated code, renames poorly named internals, drops comments that add nothing and proposes removing tests that prove nothing, then opens a reviewable PR. Use when asked to "tidy the garden", run the weekly tidy, or do a general clean-up sweep.
---

# Tidy the garden

A weekly, behaviour-preserving clean-up of PrintBench. The output is one small pull request a
maintainer can review in one sitting (plus, if needed, a separate one for test removals). Nothing a
user can see or rely on changes.

Read `CLAUDE.md`, `CONTRIBUTING.md` and `docs/testing.md` before starting. Everything below works
inside those rules; where this skill and those files disagree, they win.

## Ground rules

- **Behaviour does not change.** Every edit is a refactor. If a change would alter output, timing,
  error messages, API shape, stored data or a render, it is not a tidy: leave it and note it in the
  PR under "Noticed, not changed".
- **Small beats complete.** Stop at roughly 400 changed lines (excluding pure deletions of dead
  files). The garden is tidied weekly; next week's run picks up the rest.
- **When unsure, leave it.** A missed clean-up costs nothing. A wrong one costs a bisect.
- **No new dependencies**, no config changes, no edits to files that need a maintainer's agreement
  (`docs/testing.md`, `AGENTS.md`, `tests/scenarios/**`, `scripts/test-map/**`, Vitest/Playwright
  config, `.claude/settings.json`, `.github/workflows/**`).

## Never touch

These look like candidates and are not. See "Invariants" in `CLAUDE.md` for why.

- `reference/` (AGPL, gitignored): do not read, lint or import it.
- Generated output: `packages/db/migrations/**`, `docs/api/openapi*.json`,
  `packages/filament-catalog/data/**`, `packages/db/src/schema/auth.ts`.
- The scan safety guards (20%-missing abort, all-missing prune guard) and read-only mount defaults.
- The web tier's "no heavy I/O" routing (nginx X-Accel, S3 presigned URLs).
- The mesh rasteriser's determinism, and golden-image fixtures.
- Search query construction: read `docs/search-notes.md` first; the "odd" code there is deliberate.
- Anything public: REST paths and fields in `packages/api` / `apps/web/app/api/v1`, DB table and
  column names, environment variables, sidecar file formats, webhook payloads, job names in
  `packages/jobs`, exports the clipper or worker consume across packages.

## 1. Set up

```bash
git fetch origin
git switch -c chore/tidy-the-garden-$(date +%Y-%m-%d) origin/main
```

If `.env` is missing (a fresh worktree), copy it in from the main checkout.

## 2. Pick this week's patch

Do not sweep the whole repo. Work on:

1. **Files changed on `main` in the last 7 days**:
   `git log origin/main --since='7 days ago' --name-only --pretty=format: | sort -u`
   (fresh code is where new mess lands, and its author still remembers it), and
2. **One rotating area**, chosen by ISO week number modulo 7 (`date +%V`):

| week % 7 | area                                                                            |
| -------- | ------------------------------------------------------------------------------- |
| 0        | `packages/core`                                                                 |
| 1        | `apps/web` (components, lib, app routes)                                        |
| 2        | `apps/worker`                                                                   |
| 3        | `packages/mesh`                                                                 |
| 4        | `packages/api`, `packages/db` (non-generated), `packages/jobs`, `packages/auth` |
| 5        | `apps/clipper`, `packages/filament-catalog` (code only)                         |
| 6        | `scripts/` (not `scripts/test-map`)                                             |

Write the plan down (the units below, and the files in scope) before editing, as `CLAUDE.md`'s
test cadence asks.

## 3. Find candidates (read-only)

Survey the patch for each category and keep a list. Do not edit yet.

**Unused code.** Exports, functions, types, components, constants, files and npm scripts nothing
references. Start with `git grep -n '<name>'` across the whole repo, not just the patch. Before
calling something unused, rule out the ways this codebase uses things indirectly:

- Next.js conventions: `page.tsx`, `layout.tsx`, `route.ts`, `loading.tsx`, `generateMetadata`,
  `middleware`, default exports, `'use server'` actions.
- Worker job handlers and webhook events registered by string name.
- Drizzle schema exports read by `drizzle-kit`; zod contracts read by `scripts/openapi.mts`.
- Screenshot shots and fixtures in `scripts/screenshots/`, smoke specs, `verify-phase*` scripts.
- Anything referenced from `docker/`, compose files, `package.json` scripts or the docs.

**Duplicated logic.** The same rule written twice, especially a rule written once in `packages/`
and again in `apps/web` or `apps/worker`. The fix is almost always to keep the `packages/` copy and
call it from the app (domain logic belongs in `packages/`). Two pieces of code that merely look
alike but would change for different reasons are not duplicates; leave them.

**Over-complicated code.** Nesting that an early return flattens, a hand-rolled loop a standard
method replaces, a single-use abstraction or wrapper that only forwards, a flag argument that
splits a function into two behaviours, needless `async`/`await` layering, state derivable from
props. Simplify only when the result is clearly shorter _and_ clearer.

**Poor names.** Internal names that mislead or say nothing (`data2`, `handle`, `doStuff`, `tmp`,
a `get*` that writes, a boolean not phrased as a question). Match the surrounding module's
vocabulary (library, model, file, scan, sidecar...). Never rename anything listed under
"Never touch".

**Comments.** This codebase's comments explain **why**: a constraint, a trap, a past bug, a
trade-off. Those stay, even when long. Remove only:

- comments that restate the next line (`// increment count`),
- commented-out code (git keeps history),
- comments made false by the code around them: fix them if the _why_ still matters, else remove,
- resolved `TODO`/`FIXME`s (check the referenced issue or code first).

**Tests.** Judge each test only against `docs/testing.md`. A removal candidate is one that:
restates a constant; asserts which internal function was called rather than what happened; repeats
at one layer what another already proves; or mirrors the code beside it so closely that it cannot
fail without the code being rewritten. A test is **never** a candidate if it is the only test
claiming a scenario or contract (`npm run test:map` shows this), or if it is annotated `@bug`.

## 4. Edit, one unit at a time

Units, in this order, each its own commit:

1. Remove unused code
2. Merge duplicated logic
3. Simplify over-complicated code
4. Rename poor names
5. Remove needless comments

For each unit: make all its edits, then test it in a loop as `CLAUDE.md` describes:
`npx vitest related --run --mode unit <changed sources>` (add integration files with plain
`npx vitest run <files>` if the DB is up), fix every failure, re-run only what failed, repeat until
green. Run `npm run typecheck` after units 1, 2 and 4, since those are where a missed caller hides.
A unit that will not go green without changing behaviour or a test gets reverted, not forced.

Commit messages explain why, per repo convention, e.g.
`chore: drop formatBytesShort, unused since the size column moved to core's formatSize`.
End each with the attribution line the session gives.

If a rename or removal touches something a screenshot shot clicks or waits for, update
`scripts/screenshots/shots.ts` in the same commit.

## 5. Tests go in their own PR

`npm run test:guard` fails any PR that deletes tests until a maintainer adds the `test-policy`
label, and that label covers the whole PR. So test removals never ride along with the tidy:

- Put them on a second branch, `test/prune-tests-$(date +%Y-%m-%d)`, from `origin/main`.
- For each removed test, give in the PR body: the file and test name, which `docs/testing.md` rule
  it fails, and what still covers the behaviour (or why nothing needs to).
- Run `npm run test:map` and confirm no scenario or contract lost its last test.
- **Do not add the `test-policy` label** and do not edit any test rule. The maintainer decides.

If there are no strong candidates, skip this PR. That is the usual outcome.

## 6. Checkpoint and open the PR

```bash
npm run format
PB_CHECKPOINT=1 npm run check
npm run test:guard -- --base origin/main   # must be clean for the tidy PR
```

Run `npm run build` too if the patch touched `apps/web` or `apps/worker`. Fix anything red; if a
fix would need a behaviour change, revert the edit that caused it instead.

Then push and open the PR against `main`, titled `chore: tidy the garden (YYYY-MM-DD)`, with:

- **Area**: this week's rotating area and the recent-changes window.
- **What changed**, grouped by the five units, one line each with the reason.
- **Noticed, not changed**: bugs, behaviour changes or larger refactors worth an issue. Do not fix
  bugs here; they belong in their own `fix/` PR with a `@bug` test.
- **Documentation impact**: normally "None, internal refactor with no user-visible change".
- **Checks**: what ran and the result, quoted faithfully, including anything that failed.

Link the PR(s) once created. Do not merge them.

## If there is nothing worth doing

Say so and open no PR. An empty week means the garden is in good shape.
