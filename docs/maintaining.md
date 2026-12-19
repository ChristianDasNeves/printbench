# Maintaining PrintBench

## Main branch

Changes go through a pull request. Require the `verify` and `docker` checks from
GitHub Actions and an up-to-date branch before merging. Resolve review threads.
These requirements apply to administrators too; force pushes and branch deletion
are blocked. Keep the check names stable, or update branch protection when
renaming jobs. Release publication is not a required PR check.

The `branch-name` check (`.github/workflows/branch-name.yml`) fails a pull request
whose branch is not `<type>/<slug>` (see "Workflow" in `CLAUDE.md`). It skips
forks and Dependabot. It is not required yet. It was held back while older
`codex/...` branches had open PRs; on 2026-12-17 the only open PR was from
Dependabot, so it can be added to the required checks.

CI checks the changed paths on pull requests and pushes to `main`. When only
repository documentation, screenshots, local tooling, or GitHub templates and
Dependabot configuration change, GitHub reports `verify` and `docker` as
skipped. App code, Docker and Compose files, build dependencies, and workflow
changes run both jobs. Tagged releases always run full CI.

There is currently one collaborator. No approving review is required, so the
maintainer can merge their own PR after CI passes. Add a reviewer requirement
and CODEOWNERS when another willing reviewer with write access is available.
A CODEOWNERS entry for the sole maintainer would add no independent review.

Protection is a repository ruleset named `main` (Settings → Rules → Rulesets),
not classic branch protection, so the branch protection API reports `main` as
unprotected. The ruleset has no bypass actors. Read it with
`gh api repos/PrintBench/printbench/rules/branches/main` before changing it.

`printbench-docs` has a ruleset of the same shape requiring its `verify` check
(`.github/workflows/docs.yml`), which builds the site against this repository's
`main`.

## Issue triage

Use a small working set of labels:

| Label               | When to use it                                                               |
| ------------------- | ---------------------------------------------------------------------------- |
| `bug`               | Broken behaviour with a report to investigate.                               |
| `enhancement`       | Proposed new or changed behaviour.                                           |
| `documentation`     | Documentation changes.                                                       |
| `question`          | Setup or usage help.                                                         |
| `needs information` | Waiting for reproduction steps, logs or clarification. Remove when answered. |
| `help wanted`       | A scoped task where contributions are welcome.                               |
| `good first issue`  | A small task with clear acceptance criteria and setup guidance.              |

Existing dependency/ecosystem labels remain useful for automated PRs. Keep
`approved`, `changes needed` and `do not merge` for the existing review process;
`approved` records acceptance of scope and does not waive CI. Check these labels
before merging. `do not merge` is a manual hold, not an automated merge gate.

For each new issue, check for duplicates, choose its type, and ask for any
missing reproduction information. Confirm bugs against the supported release.
Do not label work `good first issue` until its scope and expected result are clear.
Close duplicates with a link; explain completed or declined requests. Avoid
automatic stale closure of unresolved bugs. A label is not a delivery promise.

Contributors can use `/assign-me` on open issues labelled `good first issue`
and `/unassign-me` to release an assignment. The assignment workflow sends a
reminder and expires its assignments after 30 days. Add `keep assignment` to
exempt an issue from expiry. Set the `ISSUE_ASSIGNMENT_MAINTAINERS` Actions
variable to a comma-separated list of GitHub usernames to enable the maintainer
assignment commands.

Apply `needs information` when asking for a reply. A PR author's conversation
reply clears the label automatically. For issues, remove the label when the
requested information arrives. The daily stale workflow considers items with
this label after 90 inactive days and closes them 14 days after the reminder if
they remain inactive. Bugs, contributor-ready issues, approved or held PRs,
draft PRs, PRs labelled `dependencies`, and items with assignees or milestones
are exempt. The response workflow ignores Dependabot PRs. Before a live stale
run, the workflow restores any missing `dependencies` label on open Dependabot
PRs labelled `needs information`. A manual stale run
previews the results by default. Enable **Apply** to update live items.

Use **List PR checks awaiting approval** to find pending CI runs. Review and
approve fork runs in GitHub.

## Support and security

Public setup questions use the question issue form and [SUPPORT.md](../SUPPORT.md).
Discussions remain disabled while Issues provide a single public help route.
Private vulnerability reporting is enabled on the app repository; reports go
through [SECURITY.md](../SECURITY.md). Conduct reports use the separate contact
in [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md).

Dependabot security updates and secret scanning are enabled; secret scanning
push protection is not. The `Gitleaks` workflow also scans every pull request
and push to `main`. Review these under Settings → Advanced Security, separately
from the branch and triage settings.

## Automation

Beyond CI and the release workflow, these workflows run on their own. Each
lists what it needs; a missing secret or variable makes it fail or do nothing,
as noted.

| Workflow                        | When                                   | What it does                                                                                                                                                 | Needs                                                                                    |
| ------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `Screenshots`                   | PRs touching the app                   | Captures the docs screens on the base branch and the PR, and compares them. Never blocks merging.                                                            | Nothing                                                                                  |
| `Comment on screenshot changes` | After `Screenshots`                    | Comments on the PR with the screens that changed and the docs pages that show them. Separate so fork PRs never get write access.                             | Nothing                                                                                  |
| `Explain Test guard failures`   | After `CI`                             | Comments on the PR explaining a `test:guard` failure.                                                                                                        | Nothing                                                                                  |
| `Labeler`                       | PRs opened or updated                  | Adds area labels from `.github/labeler.yml`. Runs as `pull_request_target`: never add a checkout step.                                                       | Nothing                                                                                  |
| `Docs screenshots`              | After `Release`, or by hand            | Captures the released code and opens a `printbench-docs` PR with the images that changed.                                                                    | `DOCS_APP_CLIENT_ID` variable, `DOCS_APP_PRIVATE_KEY` secret; opens nothing without them |
| `Docs draft`                    | By hand only (a trial)                 | Has Copilot CLI draft the written docs changes since a release, reviews the draft in a second pass, and opens a draft `printbench-docs` PR.                  | `COPILOT_GITHUB_TOKEN` secret, plus the docs GitHub App above                            |
| `GitLab mirror`                 | Daily at 03:17 London time, or by hand | Pushes branches (except Dependabot's) and tags to `gitlab.com/printbench/printbench`.                                                                        | `GITLAB_DEPLOY_KEY` secret; fails without it                                             |
| `Gitleaks`                      | PRs and pushes to `main`               | Scans new commits for secrets.                                                                                                                               | Nothing                                                                                  |
| `Welcome new contributors`      | Issues and PRs opened                  | Comments on someone's first issue and first PR with what to know next. Skips maintainers and bots. Runs as `pull_request_target`: never add a checkout step. | Nothing                                                                                  |

The docs GitHub App is installed on `printbench-docs` only, with read and write
access to contents and pull requests. `COPILOT_GITHUB_TOKEN` is a fine-grained
personal access token with only the Copilot Requests permission; its usage counts
against the owner's Copilot allowance.
