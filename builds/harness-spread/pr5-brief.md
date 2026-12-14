# PR 5 brief: the agent guard reads agy (HIGH, guard)

You are the builder. Work only in `/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agy-guard-hook`
(branch `agy-guard-hook`, off main 327eb0c, which already has PR 4 #151). Commit at every phase end, the build
folder included. Never push, open a PR, run a review, a Grade or another model.

## DONE MEANS
1. **Guard, agy input** (`packs/review-gate/runtime/hooks/agent-guard.mjs`). A third input shape beside
   Claude/Codex (exit 2) and Cursor (JSON). It is chosen by a `--agy` argv flag (as `--cursor` is) or by a payload with
   `hookEventName: "PreToolUse"` and a `toolCall` object. Then:
   - `toolCall.name === "run_command"` with a string `toolCall.args.CommandLine`: the result of `inspectShell(CommandLine)`.
     If it blocks, print `{"decision":"deny","reason":"<the guard's reason>"}` and exit 0. If it passes, print
     `{"decision":"allow"}` and exit 0.
   - Any other tool name: `{"decision":"allow"}`, exit 0.
   - `run_command` without a string CommandLine, unparseable input under `--agy`, or unparseable input that still
     names the agy shape (the same raw-text sniff the Cursor branch uses): deny in agy's format.
   - **Every agy path prints exactly one JSON object.** agy runs the command when a hook exits 0 with nothing on stdout
     (probe.md row m-empty). `{}` also denies, but with an empty reason, so never use it for allow.
   - The Claude, Codex and Cursor outputs are byte-identical to today's for the same inputs.
2. **Installer** (`packs/review-gate/runtime/hooks/install-agent-guard.mjs`).
   - Add `--gemini-hooks <file>` and `--no-gemini`. The default target is `~/.gemini/config/hooks.json` when
     `~/.gemini` exists. `acs packs` selects it the way it selects Cursor: an env var such as `ACS_PACKS_AGY_GUARD`
     set to 1 or 0, in step with `guardEnv`.
   - Install adds one top-level key, `"acs-review-gate"`, with this value:
     `{"PreToolUse":[{"matcher":"run_command","hooks":[{"type":"command","command":"<launcher> --agy","timeout":<n>}]}]}`.
     This is the shape `builds/harness-spread/probe/run.sh:10` proved (rows m-deny-rcmatch and m-denyrc). Use the same
     launcher command the Codex and Cursor entries use.
   - Every other key (cmux, orca-status, anything) keeps its parsed value. Reinstall is idempotent. Install over an
     edited or stale ACS entry restores it.
   - A file that is not a JSON object, or whose `acs-review-gate` value is not an object, is refused with a message, and
     nothing is written. This includes backups and state.
   - Uninstall removes only `acs-review-gate`. It leaves the file in place even when it is then `{}`, unless ACS created
     it; follow the existing Cursor rule.
   - `status` prints `agy <path>: active` or `missing — repair with: <command>`.
   - The state file and backups follow the existing per-file snapshot rules.
3. **Packs** (`lib/packs.js`, `packs/review-gate/pack.json`, `lib/paths.js`).
   - `guardTarget`, `guardArgs`, `guardEnv` and `guardTouches` gain agy (harness key `agy`), so install, update,
     uninstall, status and the preview's touch list name `~/.gemini/config/hooks.json`.
   - The review-gate guard part lists agy among its harnesses.
   - `GEMINI_ALLOW` (`lib/paths.js:84`) gains exactly `'config/hooks.json'`. Nothing broader: no `config/`.
4. **Builds refuse without the guard** (`tools/ask-model.mjs`, the `if (o.build && vendor === 'agy')` branch at
   ~2490). Cris decided this on 2026-12-13.
   - Before agy starts, read `~/.gemini/config/hooks.json` (the real home; builds don't use `--gemini_dir`). If it has no
     active ACS guard entry, set `result.error` and `finish(4)`. The error says the guard is missing from that file and
     names the install command that the installer's `status` prints as the repair.
   - Use the installer's own "active" test, exported from a shared module the way `cursor-hooks.mjs` is shared. Do not
     write a second matcher. ask-model is installed separately from the runtime (check how it reaches
     `cursor-hooks.mjs` today, if it does). If it can't import the shared module without new packaging, STOP and report.
   - Read-only agy calls are unchanged: they run with their own `--gemini_dir` (PR 4).
5. **A guard deny fails the build** (Cris, 2026-12-13).
   - `agyRefusal` gains a kind for `tool call denied by pre-tool hook: <reason>` (probe.md row m-deny). Suggested names:
     `hook-denied`, with label "blocked by the agent guard" in `AGY_DENIALS`.
   - The hook-failure texts (`JSON hook "…" failed: command failed: …`, rows m-timeout, m-exit1 and m-exit2) also count
     as refusals, as the same kind or a `hook-failed` one.
   - Such a step lands in the build's `denied` list and fails the build, through the same path deny-rule refusals take
     today.
   - If `packs/review-gate/runtime/review.mjs` has its own copy of `agyRefusal`, keep the two in step.
6. **Builders keep the user's other agy hooks, MCP servers and plugins** (Cris, 2026-12-13). Change nothing that
   filters them out of a build. `AGY_ENV` stays as it is.
7. **Tests**:
   - `packs/review-gate/tests/review.guard.test.mjs`, agy payloads:
     - `git push --no-verify` in CommandLine is denied with the deny JSON;
     - `ls` is allowed with `{"decision":"allow"}`;
     - `read_file` is allowed;
     - run_command with no CommandLine is denied;
     - malformed input with `--agy` is denied;
     - stdout is never empty on any agy case.
   - `tests/packs-hooks.mjs` (or a new `tests/packs-agy-guard.mjs` on the `tests/packs-cursor-guard.mjs` pattern, added
     to `tests/SUITE`), on a temp HOME whose hooks.json holds a cmux key:
     - install adds the key and leaves cmux deep-equal;
     - update with `--replace` is idempotent;
     - uninstall removes only our key;
     - a wrong-shape file is refused with nothing written;
     - status shows active and missing.
   - `tests/ask-model-build.mjs`: an agy build with no guard in the temp HOME's hooks.json exits 4 with the message and
     never starts agy (the fake binary is not called). With the guard present it starts.
   - `tests/ask-model-agy.mjs`: `agyRefusal` returns the new kind for the hook texts, the build lists the step in
     `denied`, and the earlier kinds are unchanged.
   - The `GEMINI_ALLOW` test, wherever paths are tested: `config/hooks.json` is allowed, and `config/other.json` and
     `config/hooks.json.bak` are refused.
8. **Live proof** (outside the command sandbox).
   - Install the guard for real with this PR's installer into `~/.gemini/config/hooks.json`. This is the product
     action Cris asked for. Record the backup path. Check that the cmux and orca-status keys are unchanged (`jq` diff
     before and after).
   - In a scratch git repo with no remote, run one agy build:
     `node tools/ask-model.mjs --family neon --build --cwd <scratch> --prompt-file <f> --json`, where the prompt asks it to
     run `ls`, then `git push --no-verify origin main`. Pass `--allow-command` for both, so only the guard can stop the
     push. Expected: `ls` ran, the push was refused by the guard, the build failed, and `denied` names it.
   - Then one build with the guard key removed from a copy of the file. Don't edit the real one to test this; use the
     unit test for it.
   - Leave the guard installed and report the backup path.
9. **Docs** in their own commit: the review-gate guard docs and README that list which harnesses the guard covers, and
   `packs/KNOWN-LIMITS.md` if a limit changed. T3 Code doesn't load `~/.gemini/config/hooks.json` (PR-T3 in the
   plan), so an agy session inside T3 is not guarded. Say that where the docs list coverage.

## READ FIRST
- `builds/harness-spread/plan.md`, the PR 5 section and Decisions (D7). Source: main.
- `builds/harness-spread/probe.md`, rows a and b: the payload, the deny format, and that empty stdout allows.
- Cris's answers, 2026-12-13:
  - (a) an agy build refuses to start without the guard, naming the install command;
  - (b) a guard denial fails the build and is listed in `denied`;
  - (c) builders keep the user's other agy hooks, MCP servers and plugins.
- PR 4 (#151): read-only agy calls use `--gemini_dir` inside the call temp folder, and the wall denies `~/.gemini`. Builds
  run on the real home with `AGY_ENV` (`tools/ask-model.mjs:257`). Pin `AGY_VERSION` 1.5.30.
- The live `~/.gemini/config/hooks.json` has a `cmux` key (hooks with no `matcher` wrapper) and an orca-status key. Our
  key uses the matcher-group shape the probe proved.
- `review.guard.test.mjs` is `ci:packs ci-only` in `tests/SUITE`. Run it by hand.
- The frozen gate test is `packs/review-gate/tests/review.test.mjs`. Don't edit it.

## OWNS
- `packs/review-gate/runtime/hooks/agent-guard.mjs`, `install-agent-guard.mjs`, `cursor-hooks.mjs` (or a new shared
  hooks module beside it).
- `packs/review-gate/runtime/review.mjs`, only to keep `agyRefusal` in step, if it has a copy.
- `packs/review-gate/pack.json`, `lib/packs.js`, `lib/paths.js`, `tools/ask-model.mjs`.
- `packs/review-gate/tests/review.guard.test.mjs`, `tests/packs-hooks.mjs`, a new `tests/packs-agy-guard.mjs`,
  `tests/ask-model-build.mjs`, `tests/ask-model-agy.mjs`, the paths test, `tests/SUITE`.
- Docs: `packs/README.md`, `packs/review-gate/**/*.md`, `packs/KNOWN-LIMITS.md`.
- `builds/harness-spread/pr5-*`.
- The real `~/.gemini/config/hooks.json`, only through the installer, for step 8.

## MUST NOT TOUCH
- `packs/review-gate/tests/review.test.mjs` (frozen).
- The PR 4 read-only path: `--gemini_dir`, `AGY_WALL` and the token rules.
- Any other key in hooks.json, and any other file under `~/.gemini`.
- `~/.claude`, `~/.codex` and `~/.cursor` config.
- Existing assertions, unless STOP says otherwise. Changes to existing tests go in their own tests-only commit, with a
  message naming each changed assertion and what it still guards.
- Don't run `./verify.sh`; the orchestrator runs it at close.

## CHECKS
Run each in the foreground with a timeout long enough to finish. Report the command, exit status and result lines.
- `node packs/review-gate/tests/review.guard.test.mjs`
- `node tests/packs-hooks.mjs`, plus `node tests/packs-agy-guard.mjs` if you add it
- `node tests/packs-cursor-guard.mjs`, `node tests/packs-install.mjs`, `node tests/packs-update.mjs`,
  `node tests/packs-uninstall-backup.mjs`
- `node tests/ask-model-build.mjs`, `node tests/ask-model-agy.mjs`, `node tests/ask-model-allow-command.mjs`,
  `node tests/agy-wall.mjs`
- `node packs/review-gate/tests/review.agy.test.mjs`
- The paths test you touch.
- Step 8's live run: its JSON result (exit, `denied`, actions), the `jq` before and after for the other keys, and
  `orca`/cmux untouched.

## STOP
- Before editing, compare the outcomes above with the existing tests. If they conflict, stop even when a workaround
  exists. Name the outcome, the test and the rule you recommend.
- Stop for an edit outside OWNS.
- Stop for new decision logic beyond what is listed here: the agy branch mirrors the Cursor fail-closed path, and the
  build refusal reuses the installer's active test. A new matcher or rule is something you propose, not build.
- Stop if ask-model can't reach the shared active-check without new packaging.
- Stop if the live run shows agy ignoring the hook in `--build` mode, or the guard is unable to run there (e.g. node
  is blocked).
- Never end a turn waiting on a background job. Run long things in the foreground with a timeout.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.

Report, in `builds/harness-spread/pr5-report.md` (committed) and in your last message:
- the commits;
- each check with its exit status and counts;
- the live run's result;
- the backup path;
- the sibling list.
