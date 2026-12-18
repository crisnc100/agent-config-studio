# Builder brief: connect the existing build eval fields

Worktree (shared with the orchestrator): /Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-dcb578f6-cf0bc1190271d459
Branch: co/connect-build-eval-fields, starting at af9e41ec. Work only in this checkout.

## DONE MEANS

`ask-model` already accepts `--goal <text>`, `--stage phase|fix|polish|resume` (with `--build` or `--record-build`) and `--duration-ms <n>` (with `--record-build` only), and writes them as `goal`, `stage`, `durationMs` in `build-log.jsonl`; `ask-model --build` measures its own duration. The launch instructions the orchestrator actually copies never pass them. Connect them, nothing more.

1. In `packs/build/skills/claude/build/launch.md` and `packs/build/skills/codex/build/launch.md`, every `ask-model --build` command (Codex builder with and without `--resume`, Antigravity builder) passes `--goal "$BUILD_GOAL"` and `--stage "$BUILD_STAGE"` when those variables are set and non-empty, and omits each flag when its variable is unset or empty, so a missing label never blocks or fails a build (strict Bash and zsh with nounset included). Suggestion: build a flag array the same way `RESUME_FLAG` works and expand it with the existing `${X[@]+"${X[@]}"}` pattern.
2. Every `ask-model --record-build` command (the generic block for app delegate / native subagent, and the Claude CLI record block in the codex harness) does the same for goal and stage, and passes `--duration-ms` only when a duration was actually measured (`DURATION_MS` set and non-empty). Place the new flags before `--outcome` so `--outcome "$OUTCOME"` stays last on the record-build line (packs/review-gate/tests/review.skills.test.mjs:784 matches `^ask-model --record-build .*--outcome "\$OUTCOME"$`, and :791 matches the codex handler line ending ` || exit 2`).
3. For the Claude CLI route (codex launch.md), the duration is the wall time measured around the `claude -p` call in the same shell; it is never invented, estimated or copied from elsewhere. For app delegate / native subagent routes, the doc says to set the duration only from the duration the delegate or agent tool reported, and to leave it unset otherwise.
4. `--duration-ms` never appears on an `ask-model --build` line (ask-model rejects it there and logs its own).
5. The doc states, in one or two short sentences near the top of launch.md (both harnesses), that the orchestrator sets both variables before every launch: `BUILD_GOAL` is a stable, non-sensitive label for the task, the same on every phase, fix and resume (suggestion: the build folder slug, e.g. `eval-fields`); `BUILD_STAGE` is `phase` for a fresh phase worker, `fix` for a fix round, `polish` for polish, `resume` when continuing a saved worker session (callback or unfinished phase). It also makes explicit that a started `ask-model --build` writes its own record, so the orchestrator never adds a `--record-build` for that run: exactly one record per delegated run. Existing wording already says part of this; tighten rather than add where possible.
6. `SKILL.md` in either harness changes only if a launch instruction there would otherwise contradict launch.md; prefer no SKILL.md change. Net word growth across the docs stays small (D2).
7. A new test file, suggestion `tests/build-eval-fields.mjs` (node:test, same style as `tests/build-builder-skill.mjs`), added to `tests/SUITE` with lane `ci:offline`, that:
   - extracts the real bash blocks from both launch.md files (reuse the `snippet()` approach in tests/build-builder-skill.mjs) and runs them with a stub `ask-model`, checking argv: with the variables set, `--goal`/`--stage` values on every `--build` and `--record-build` call, including a resume (`THREAD_ID` set, stage `resume`) and a fix (stage `fix`); `--duration-ms <n>` present on record-build only when `DURATION_MS` is set and absent otherwise; never on `--build`; `--outcome` still last on record-build; with the variables unset, no `--goal`/`--stage` flags and the call still runs, under strict Bash and zsh (`-euo pipefail`);
   - runs the real `tools/ask-model.mjs --record-build` (temp HOME, as `tests/ask-model-build-codex.mjs` around line 563 does) with the args a snippet produced, and checks the `build-log.jsonl` line has the expected `goal`, `stage` and `durationMs` (and `durationMs` absent/undefined when not given).
   Keep it focused; no new helpers outside the test file.
8. Commit message for docs + new test + SUITE: `Builder launch commands pass the build goal, stage and measured duration to the build log`.

## READ FIRST

- `tools/ask-model.mjs:122-133` usage and VALUE_FLAGS; `:1240-1247` validation (`--goal` must be non-empty, `--stage` one of phase|fix|polish|resume, `--duration-ms` only with `--record-build`, nonnegative integer); `:1635` buildLogRecord; `:2459-2540` the two log writes. Source: read this session.
- Existing tests that execute the launch snippets without setting the new variables and assert exact argv or log contents: `tests/build-builder-skill.mjs` (`snippet()` at :13-23, exact `--build` argv at ~:221 and ~:276), `tests/ask-model-allow-command.mjs:290-303` (Antigravity blocks, strict Bash and zsh), `tests/loop-references.mjs:48-65`, `packs/review-gate/tests/review.skills.test.mjs:780-845` (runs the record blocks against the real ask-model) and `packs/review-gate/tests/review.packs.test.mjs:371` (`^ask-model --family "$BUILDER" --build ` at line start). With optional flags these must all pass UNCHANGED.
- `tests/loop-references.mjs:48-65` runs the codex Claude CLI section under `bash -euc`; its stub prints `$1` and the last arg (`${!#}`), so `--outcome` must remain last.
- `tests/ask-model-build-codex.mjs:455` and `:563` already test that ask-model logs goal/stage/durationMs; do not duplicate that, only prove the snippets feed it.
- `tests/loop-report.mjs` and `tools/loop-report.mjs` consume `goal` and `durationMs`; no change needed there.
- Repo gate: `./verify.sh` → `node tests/run.mjs --local`; `tests/suite-coverage.mjs` fails if a tests/*.mjs file is missing from `tests/SUITE`.

## OWNS

- `packs/build/skills/claude/build/launch.md`, `packs/build/skills/codex/build/launch.md`
- `packs/build/skills/{claude,codex}/build/SKILL.md` only per DONE MEANS 6
- new `tests/build-eval-fields.mjs` (or similar name), `tests/SUITE` (one added line)
- `builds/eval-fields/log.md` (create; record deliberate choices).

## MUST NOT TOUCH

- Owner decisions, in Cristian's words: D1 "yes lets connect the existing eval fields and then leave it alone for the next 2 weeks"; D2 "I dont want us to over engineering".
- `packs/review-gate/tests/review.test.mjs` is frozen (AGENTS.md). Do not edit it.
- `tools/ask-model.mjs`, `tools/loop-report.mjs`, any runtime code or log schema: no changes. If you believe one is strictly needed, STOP and say why.
- No new telemetry framework, policy, rule, config, or cleanup outside this task. Do not change safety gates, the 14-day follow-up trial wording, review/merge rules, or builder grants in launch.md beyond adding these flags.
- Installed files under `~/.agent-config-studio`, `~/.claude`, `~/.codex`, `~/.local/bin`: never touch.
- `builds/eval-fields/status.md` and `builds/eval-fields/brief.md`: orchestrator files, do not edit.
- No new dependencies. Never weaken a test.

## CHECKS

Run in the foreground, each with a timeout long enough to finish:

- `node tests/build-eval-fields.mjs` (your new file)
- `node tests/build-builder-skill.mjs`
- `node tests/loop-references.mjs`
- `node tests/loop-report.mjs`
- `node tests/ask-model-allow-command.mjs`
- `node --test packs/review-gate/tests/review.skills.test.mjs packs/review-gate/tests/review.packs.test.mjs`
- `node tests/suite-coverage.mjs`
- `node tests/run.mjs --local --jobs 4` (the repo gate; report counts and failures)

Report each command, exit status, and result lines (counts, failures, diagnostics on failure).

One commit, staging only the listed paths: `git add -f -- packs/build/skills/claude/build/launch.md packs/build/skills/codex/build/launch.md tests/build-eval-fields.mjs tests/SUITE builds/eval-fields/log.md` (`-f` because `builds/` is gitignored and its files are force-added; plus SKILL.md only if changed) then `git commit -m "Builder launch commands pass the build goal, stage and measured duration to the build log"`. Existing test files are not edited at all.

Never push, open a PR, merge, or run reviews, grades or other models (no `ask-model` except the real `tools/ask-model.mjs --record-build` inside your test with a temp HOME, no review.mjs, no codex/claude CLI).

## STOP

Stop and report (with a recommended answer) if: this brief contradicts an owner decision above; any existing test would need an edit; an edit outside OWNS is needed; the work needs new decision logic (a new guard, matcher or rule) beyond passing the flags; or a check fails twice on the same step. Otherwise resolve choices from the brief and repo and keep moving. Come back when the commit is made.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
