# README split, fix round 1: two weakened test checks

Same worktree and branch (`readme-split`, at babb338). Work only inside this checkout; never read or write under `.git/`. Commit with `git commit -F .commit-msg.txt` (the file is already ignored). Never push, open a PR, or run reviews or other models.

## DONE MEANS

A cross-model check (Astra) of commit babb338 found two assertions weaker than before the split. Both must guard at least what they guarded at bae00dd:

1. **MEDIUM 30/100 (likelihood 5/10 × impact 6/10)**, `tests/readme.mjs:31,54-55,73-89`: "The original fenced-command audit covered the entire README outside Get started. It now covers only the guide, while README checks only Start it. I appended a fenced `acs surely-invalid` command to the README in memory. All 66 assertions passed."
   **Goal:** every fenced command in README.md (any section, not only Start it) and in docs/guide.md is checked the same way the old audit checked the README's fenced commands. Adding a fenced `acs surely-invalid` anywhere in README.md must fail the test.
2. **MEDIUM 24/100 (likelihood 4/10 × impact 6/10)**, `tests/no-personal-paths.mjs:39-40,103-106`: "The new URL exceptions exempt entire lines from every banned-pattern check. I appended `/Users/example` to the Troubleshooting link at README.md:59 in memory. All 12 assertions passed."
   **Goal:** the exception covers only the exact allowed URL text, not the rest of its line. A banned pattern elsewhere on a line that holds an allowed URL must still fail.

Prove each one: show (in your report) that the mutation above fails the test with your change, then passes once removed. Do it in memory or on a temp copy; never leave README.md or docs/guide.md changed.

## READ FIRST
- The weakened lines named above, and the same checks at bae00dd (`git show bae00dd:tests/readme.mjs`, `git show bae00dd:tests/no-personal-paths.mjs`) for what they guarded.
- Astra confirmed every other changed assertion is preserved or stronger; leave those alone.

## OWNS
`tests/readme.mjs`, `tests/no-personal-paths.mjs`, `tests/fixtures/readme.mjs`, `builds/readme-split/report.md`.

## MUST NOT TOUCH
README.md, docs/guide.md, every other test, `tests/guide-moved.mjs`. Never weaken any assertion.

## CHECKS
Run in the foreground and report command, exit status and the passed/failed line:
- `node tests/readme.mjs`
- `node tests/no-personal-paths.mjs`
- `node tests/stranger.mjs`
- `node tests/guide-moved.mjs`

## STOP
If meeting a goal would need an edit outside OWNS, or would conflict with an existing assertion, stop before editing and say which and what you recommend.

Commit once, tests only, message: "Tests: README fenced-command audit covers the whole README; URL exceptions cover only the URL" plus one line per changed assertion naming the behavior it guards.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
