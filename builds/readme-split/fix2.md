# README split, fix round 2: three review findings

Same worktree and branch (`readme-split`, now at 38bc254, with main b451a70 merged in). Work only inside this checkout. Never read or write under `.git/`. Commit with `git commit -F .commit-msg.txt`; the file is already ignored. Delete `.commit-msg.txt` after your last commit, because `tests/no-personal-paths.mjs` scans untracked files. Never push, open a PR, or run reviews or other models.

## DONE MEANS

Review 2026-12-14-19-35-56-a8c7c8 (Astra) found three gaps in this branch's tests. Each one lets a broken README pass. Close each one, and prove it the way the reviewer did: the mutation fails the test, and the test passes once the mutation is removed. Do mutations in memory or on a temp copy, never on README.md or docs/guide.md.

1. **f1 MEDIUM (likelihood 4/10 × impact 5/10)**, `tests/guide-moved.mjs:89`: "The README link check silently ignores links that lose the expected GitHub prefix. Replacing the Troubleshooting URL with `docs/guide.md#missing` left all nine guide-moved assertions passing. The remaining nine links satisfy the minimum of eight."
   **Goal:** every link in README.md is checked. A full-GitHub link has its file and anchor checked as today. A relative link must resolve to a file that exists, and its anchor must exist where it has one. Any other link must be in an explicit allowed list of external URLs. The README's "Learn more" links must stay full GitHub URLs, because npm shows the README; a relative link there fails.
2. **f2 MEDIUM (3/10 × 5/10)**, `tests/readme.mjs:53`: "The command-table assertions discard the CLI names and column assignments. Swapping `claude auth login` and `codex login` in the README passed all 68 readme assertions."
   **Goal:** in both CLI tables (README "What you need" and the guide's "Get started"), each row's install and sign-in cells must equal commands.md's entries for that row's CLI. Swapping two rows' commands must fail.
3. **f3 MEDIUM (3/10 × 4/10)**, `tests/readme.mjs:118`: "The new README inline-command audit excludes `npx`. Changing the documented stop command to `npx agent-config-studio stoop` passed all 68 assertions."
   **Goal:** README inline `npx agent-config-studio <sub>` spans are checked. `<sub>` must be a real `acs` subcommand from `acs help`, the same set the audit already uses, or nothing. `npx agent-config-studio stoop` must fail.

## READ FIRST
- The review findings are in `reviews/2026-12-14-19-35-56-a8c7c8/code-review.md` under the repo's review folder, if it is readable inside the checkout. The quotes above are enough.
- Filed, not for this round: f4 (`localhost:87870` passes the port check) and f5 (pre-existing `-1` index in roles-pause).
- The gate runs each `tests/*.mjs` file on its own.

## OWNS
`tests/readme.mjs`, `tests/guide-moved.mjs`, `tests/fixtures/readme.mjs`, `builds/readme-split/report.md`.

## MUST NOT TOUCH
README.md, docs/guide.md, and every other test. Never weaken an assertion.

## CHECKS
Run in the foreground; report the command, exit status and passed/failed line:
- `node tests/readme.mjs`
- `node tests/guide-moved.mjs`
- `node tests/stranger.mjs`
- `node tests/no-personal-paths.mjs`

## STOP
If a goal needs an edit outside OWNS, or conflicts with an existing assertion, stop before editing and say which, and what you recommend.

Make one commit, tests only. Message: "Tests: README links, CLI table rows and npx subcommands are checked", plus one line per changed or added assertion naming the behavior it guards.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
