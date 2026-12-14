# Brief: a short plain README, the full manual in docs/guide.md

You are the builder. Worktree: `/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-readme-split`, branch `readme-split` off main bae00dd. Commit at every phase end; never push or open a PR; never run reviews or other models.

## DONE MEANS

Cris finds the npm page (which shows README.md) full of jargon. Outcome:

1. **`docs/guide.md`** holds today's README.md from "## Get started" to the end, moved word for word: same headings, same text, same order. Only two kinds of edit are allowed: links between sections still resolve, and the guide opens with one line pointing back to the README.
2. **`README.md`** becomes a short page, about 60–90 lines, in plain words that a non-developer can follow:
   - the title and the license/npx line as today;
   - the opening paragraph and the "With it you can" list, kept exactly as they are now on main (they were reviewed in #154);
   - the demo video link, as today;
   - **What you need**: macOS (Linux works with fewer extras), Node.js 20 or newer, git, and at least one of the AI coding tools. Keep the install table for the CLIs, because people copy those commands.
   - **Start it**: `npx agent-config-studio`, what the setup screen does, and how to stop it. Three or four short steps, taken from the current "Steps" section with the jargon removed.
   - **A short tour**: one plain line per sidebar page (Home, Context, Tools, Models, Usage, Memory, Packs, Setup).
   - **Learn more**: links into the guide for the details (installing `acs` on your PATH, troubleshooting, what the studio reads, writes and sends, Linux, packs, models and roles, the review gate, worktree tools). Use full GitHub URLs (`https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#<anchor>`), because relative links break on the npm page.
   - **License**, as today.
   - No claim that isn't already in the current README. Words to avoid unless explained in the same sentence: "surface", "harness", "managed block", "manifest", "lane", "slice", "decoy".
3. **Every check that reads the README's content keeps checking the same content where it now lives.** Several tests read README.md: at least `tests/readme.mjs`, `tests/package.mjs`, `tests/stranger.mjs`, `tests/roles-pause.mjs`, `tests/usage-processes.mjs`, `tests/setup-credentials.mjs`, `tests/agy-wall.mjs`, `tests/worktree-sandbox.mjs`, `tests/worktree-tools.mjs`, `tests/roots-worktree-init.mjs`, `tests/ci-packs-step.mjs`, `tests/skill-wizard-qa-server.mjs`, `tests/no-personal-paths.mjs` and `tests/fixtures/readme.mjs`. Find each one that reads the repo's own README.md (some only build a README in a temp repo; leave those alone). Point it at `docs/guide.md`, or at both files where the content may sit in either. Every assertion must still check the same text or rule. None may get weaker: no dropped assertion, no wider pattern, no "either file" where one file is meant. Also `no-personal-paths` and any scope list of shipped files: the guide is a checked doc, like README.md.
4. **Links into README sections from elsewhere** (`lib/`, `public/`, `bin/`, `packs/`, other docs: search for `README.md#` and `README#`) point at the guide anchor instead. `lib/commands.md`, `lib/history.js`, `packs/build/skills/*/build/SKILL.md` and `packs/review-gate/pack.json` mention README; change only real links to moved sections.

What the checks measure: the CHECKS below pass, the guide's text equals the old README's tail word for word (CHECKS shows how), and the new README reads plainly.

## READ FIRST

- Everything you need is in this worktree. Do not open files outside it: agy refuses those reads, and a refused read ends your build.
- `package.json` `files` does not include `docs/`, so the guide is not in the npm package. That's why the README's links use full GitHub URLs.
- The repo gate runs `node tests/run.mjs offline --jobs 4`. Don't run it yourself; the orchestrator runs it. Run the single files in CHECKS.
- To commit, write the message to `.commit-msg.txt` at the repo root. Git already ignores that file, so `git add -A` leaves it out.

## OWNS

`README.md`, `docs/guide.md` (new), the test files in DONE MEANS item 3, `tests/SUITE` if a test needs registering, and the link-bearing files in item 4 (links only). Any other edit: report it.

## MUST NOT TOUCH

Code behavior: in item 4, change only link text, never code. `packs/review-gate/tests/review.test.mjs` (frozen). Never weaken a test to pass.

## Commits, in this order

1. **Docs:** `docs/guide.md` and the new `README.md`, plus link updates in non-test files.
2. **Tests-only:** every test change, alone. The message names each changed assertion (file and old→new target) and the behavior it still guards.
3. **Report:** `builds/readme-split/report.md`. It holds the CHECKS output, the word-for-word comparison result, and the sibling check list. Stage it with `git add -A`; the builds folder is ignored, so ask in the report for the orchestrator to `git add -f` it if it didn't stage.

## CHECKS

Run each in the foreground and report its exit status and result lines:
- `node tests/readme.mjs`
- `node tests/package.mjs`
- `node tests/stranger.mjs`
- `node tests/no-personal-paths.mjs`
- `node tests/roles-pause.mjs`
- `node tests/usage-processes.mjs`
- `node tests/setup-credentials.mjs`
- `node tests/agy-wall.mjs`
- `node tests/worktree-tools.mjs`
- `node tests/roots-worktree-init.mjs`
- `node tests/ci-packs-step.mjs`
- `node tests/guide-moved.mjs`: a small new test you write. It checks that `docs/guide.md`, minus its first pointer line, equals `git show bae00dd:README.md` from "## Get started" to the end, allowing only the link rewrites you list in the test.

## STOP

Before editing, compare these outcomes with the existing tests; if they conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS. If a test can only pass by checking less than it does today, stop and report it rather than changing it.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
