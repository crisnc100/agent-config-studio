# PR 6 brief: the spread — Claude's agreement as a managed block in Codex and agy

You are the builder. Worktree: `/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agreement-spread`, branch `agreement-spread` off main 83e3daf. Your sandbox cannot write git's index, so do not commit. Instead keep `builds/harness-spread/pr6-commits.md`: the commits the orchestrator should make, in order (code, tests-only changes to existing tests, new tests, docs), each with its exact file list and message. A tests-only message names each changed assertion and the behavior it still guards. Never push or open a PR; never run reviews or other models.

## DONE MEANS

ACS can propose, show and write an `acs:agreement` block: a copy of the user's main instruction file (`~/.claude/CLAUDE.md`) for Codex and agy, through the same proposal flow as the model guide. Observable outputs:

1. **The transform** (new `lib/spread.js`, pure: text in, text or refusal out):
   - Input: the main file's text. Output: the agreement body, which is that text with every ACS-managed block cut out (`acs:model-guide`, every `acs-pack:*` block), bytes otherwise unchanged, plus one fixed lead-in sentence per harness at the top of the body: "This is a copy of the user's Claude Code instructions, kept in sync by Agent Config Studio. Where it names a Claude-only tool or slash command, use your own equivalent." No omit lists and no word swaps (the advisor cut both; decided 2026-12-14).
   - Same input gives the same bytes.
   - **Refusals**, each with a reason naming the problem: a managed block in the source that is not intact (an opening marker with no close, or the reverse); any line still containing `acs:` or `acs-pack:` marker syntax after the cut (one stray mention would otherwise make every target `malformed` after the write, because `inspect` treats any line holding the mark name as a marker, `lib/model-guide.js:75`).
2. **The block grammar:** `acs:agreement v1 sep=… sha256:…`, the model-guide marker grammar (`renderBlock`, `inspect`, `planEdit` in `lib/model-guide.js`) with the mark name as a parameter, so the agreement has the same states as the guide: absent / current / stale / edited / malformed. The guide's behavior and bytes don't change (its existing tests prove it).
3. **Targets:**
   - **Codex:** the block goes in `~/.codex/AGENTS.md`. No size limit (probe 2026-12-14: Codex reads the global file whole; the 32 KiB cap is for project files only).
   - **agy:** the block goes in `~/.gemini/AGENTS.md`, a new second instruction file for agy. GEMINI.md keeps the guide and review-gate blocks (template `blocks-only`, unchanged). agy reads AGENTS.md beside GEMINI.md with its own 24,000-byte limit (probe e, rerun on agy 1.5.30: `builds/harness-spread/probe/results/e-1.5.30.txt`), and T3 Code links both files (advisor, from its app bundle).
   - **Grok and Cursor:** no agreement target. They read CLAUDE.md themselves. The view says so ("reads Claude's file — nothing to carry").
4. **The size check:** a write whose resulting file is over that file's limit is refused, with both numbers (the size after, the limit) and the three biggest top-level sections of the agreement with their sizes. Never truncate. This means `limitHarnessFor` (`lib/harnesses.js:77-90`) and anything else that maps a file to agy's limit must cover `~/.gemini/AGENTS.md` as well as GEMINI.md.
5. **Plumbing for the second agy file**, all needed for (3):
   - `lib/paths.js:84`: `GEMINI_ALLOW` adds `agents.md`, so ACS can open and write `~/.gemini/AGENTS.md`. The rest of ~/.gemini stays denied.
   - `lib/harnesses.js`: a harness can name an agreement file separate from its instruction file. For Codex they are the same file; for agy, `AGENTS.md`.
   - `lib/registry.js:138` and `:495`, and `tests/real-home.mjs:120`: they list GEMINI.md; add `~/.gemini/AGENTS.md` where it is an instruction file ACS shows or must never write by accident in tests.
6. **Server routes and the view:** routes beside the model-guide ones to read the agreement status per target and to propose, accept and reject a write, through `lib/proposals.js` as the guide does (a full before/after diff; an `edited` block sets `overwritesEdits`, and the UI says so before Accept). On Models → Model guide, each harness row gains an Agreement status. No button that updates everything at once: that is PR 7.
7. **Bytes outside the block never change.** Codex's hand-written text above and below the block stays byte-identical. Cris trims it by hand later (D2).

What the checks measure: the new tests in CHECKS, the existing model-guide and gemini tests unchanged and passing, and the repo gate.

## READ FIRST

- The plan: `builds/harness-spread/plan.md` ("How adaptation works", PR 6, Decisions). Where this brief differs, this brief wins: the advisor (Fable, 2026-12-14) cut the omit lists and the swap table, chose the split across agy's two files, and added the marker refusal. Cris approved on 2026-12-14.
- `lib/model-guide.js`: `renderBlock` :61, `inspect` :73, `ACTIONS` :100, `planEdit` :129, `templateFor` :287, `createModelGuide` :316, and the size refusal at :379-382 and :409-414 that already reports both numbers. The guide's `note` is a one-time template copy (:254-256) and never reaches an existing file, which is why the lead-in sentence goes inside the agreement body instead.
- `lib/harnesses.js` :20-35 (HARNESSES; agy has `limitBytes: 24_000`, `template: 'blocks-only'`), :77-90 (`limitHarnessFor`).
- `lib/paths.js` :84-119 (GEMINI_ALLOW and its two consumers).
- PR 5's review deferred two findings in this area. They are not yours: the guard doesn't check commands sent through `send_command_input`, and the preflight doesn't check the guard's version.
- The gate's test command: `node tests/run.mjs offline --jobs 4` (`.github/workflows/ci.yml:80`). Groups and files are in `tests/SUITE`; a new test file must be added there.

## OWNS

`lib/spread.js` (new), `lib/model-guide.js`, `lib/harnesses.js`, `lib/paths.js`, `lib/registry.js`, `server.js` (the new routes only), `public/app.js` (the Agreement status on Model guide rows), `tests/spread.mjs` (new), `tests/model-guide*.mjs`, `tests/gemini-allow.mjs`, `tests/harness-registry.mjs`, `tests/real-home.mjs`, `tests/SUITE`, and the docs these changes make untrue (README, RUNBOOK, `packs/KNOWN-LIMITS.md`) in their own commit. Any other edit: report it.

## MUST NOT TOUCH

- The real home: never write `~/.claude`, `~/.codex` or `~/.gemini` (tests use a decoy HOME, as the existing model-guide tests do).
- `packs/review-gate/**`, including the frozen `packs/review-gate/tests/review.test.mjs`.
- The model guide's existing output bytes and states. Its tests in `tests/model-guide.mjs`, `tests/model-guide-routes.mjs` and `tests/model-guide-ui.mjs` must pass unchanged. If one must change, that change goes in a tests-only commit whose message names each changed assertion and the behavior it still guards. Never weaken a test to pass.

## CHECKS

Run each in the foreground with a timeout long enough to finish, and report the command, its exit status and its result lines:
- `node tests/spread.mjs`, new. It covers: same input gives the same bytes; managed blocks cut; the lead-in present; a broken managed block refused; a stray marker line refused; over-limit refused with both numbers and the three biggest sections; an edited block sets overwritesEdits; bytes outside the block identical; agy's agreement lands in `~/.gemini/AGENTS.md` and GEMINI.md is untouched.
- `node tests/model-guide.mjs`, `node tests/model-guide-routes.mjs`, `node tests/model-guide-ui.mjs`
- `node tests/gemini-allow.mjs`, `node tests/harness-registry.mjs`
- `node tests/run.mjs offline --jobs 4` (the gate), once at the end.

## STOP

Before editing, compare these outcomes with the existing tests; if they conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS, and for new decision logic beyond this brief (a new guard, matcher or rule; for example, any omission or rewording of the user's text). Propose it in your report instead of building it. Applying the guide's existing size check and edited-block rule to the agreement is not new decision logic.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
