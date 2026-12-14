# PR 5 report: the agent guard reads agy

Branch `agy-guard-hook`, off main 327eb0c. Builder: Opus. Not pushed; no review, Grade or other model run.

## Commits
- 4a70765 The agent guard reads agy: deny/allow JSON, hooks.json install, builds refuse without it (code)
- 9d1a469 Tests: config/hooks.json is now allowed in ~/.gemini; agy build fixtures carry the guard (changes to existing tests, tests only)
- 68dfd1b Tests for the agy guard: payloads, hooks.json install, build refusal, hook refusals (new tests only)
- 2b7e5ea Docs: the agent guard covers agy; T3 Code's agy sessions are not guarded
- (this commit) the report, the live run's prompt and JSON result

## Decisions the orchestrator should know
- **ask-model reaches the shared active test without new packaging** by importing `gemini-hooks.mjs` from the
  installed review-gate runtime (`~/.agent-config-studio/review-gate/hooks/`, resolved through links), the folder whose
  launcher the guard entry names. The resolver copy of ask-model has no route to `packs/`, and adding the module to
  model-id's copy list would be new packaging. No runtime means no guard: the build refuses and names
  `acs packs install review-gate --part agent-guard`.
- **Repair command** (installer status and ask-model's refusal, from one function `agyRepairCommand`):
  `ACS_PACKS_CURSOR_GUARD=0 <node> <runtime>/install-agent-guard.mjs install --no-claude --no-codex --gemini-hooks <file>`.
  The env prefix keeps a repair for agy from also touching Cursor's file.
- **Active** means the `acs-review-gate` value deep-equals what install writes; anything else is "missing" and install
  restores it. No matcher logic.
- **guardArgs** passes `--gemini-hooks <file>` only when agy is selected (an older runtime would refuse the flag, and the
  pack refreshes the guard runtime files before adding agy, as it already did for Cursor). Selection is
  `ACS_PACKS_AGY_GUARD` 1/0 beside `ACS_PACKS_CURSOR_GUARD`.
- **Deny reason** carries the same `review gate: ` prefix as the Cursor and Claude answers, so agy shows
  `tool call denied by pre-tool hook: review gate: …`.
- **Fail-closed payload rule** (mirrors Cursor's "must contain a command string"): under agy, a payload whose `toolCall`
  is not an object or has no string `name` is denied, beside the listed run_command-without-CommandLine case.
- **agyRefusal**: hook texts are tested first (a guard reason is free text and could contain "deny rule" or
  "permission denied"). `hook-denied` → "blocked by the agent guard"; `JSON hook "…" failed:` → `hook-failed`, "a pre-tool
  hook failed". `review.mjs` has no copy of agyRefusal (its read-only agy calls load no hooks), so it is unchanged.

## STOP-rule notes
- Two existing tests conflicted with the brief's outcomes, and the brief names both changes, so they are in their own
  tests-only commit (9d1a469) rather than a stop: `tests/gemini-allow.mjs` pinned `config/hooks.json` as denied (now
  allowed, with `config/other.json`, `config/hooks.json.bak` and `config/hooks.json/x` added to the denied list); and the
  agy build fixtures in `tests/ask-model-build.mjs` and `tests/ask-model-allow-command.mjs` now install the guard into
  their temp HOME, because a build without it refuses. No assertion was loosened. The cross-model weakening check on
  that commit is the orchestrator's to run.
- **Edit outside OWNS, not made:** the shell launcher `packs/review-gate/runtime/hooks/agent-guard` (see the sibling
  list, row 1e). Checked by hand: with no node, `--agy` and an ordinary command print nothing and exit 0, which agy treats
  as allow (probe row m-empty); a command with bypass text exits 2, which agy treats as a hook failure (denied).
- The live run needed the review-gate runtime updated on this Mac, not only hooks.json: ask-model's check imports the
  installed runtime, so the entry must name the installed launcher. I did it through the product path,
  `bin/acs packs install review-gate --part agent-guard --harness agy --yes` from this checkout, which replaced
  `agent-guard.mjs` and `install-agent-guard.mjs` and added `gemini-hooks.mjs` under
  `~/.agent-config-studio/review-gate/hooks/` (backed up first). Those files also serve the live Claude, Codex and
  Cursor guards.

## Checks (all run in the foreground on this Mac)
| Command | Exit | Result |
|---|---|---|
| `node packs/review-gate/tests/review.guard.test.mjs` | 0 | pass 162, fail 0 |
| `node tests/packs-hooks.mjs` | 0 | 64 passed, 0 failed |
| `node tests/packs-agy-guard.mjs` (new, in SUITE as ci:offline) | 0 | 45 passed, 0 failed |
| `node tests/packs-cursor-guard.mjs` | 0 | 54 passed, 0 failed |
| `node tests/packs-install.mjs` | 0 | 113 passed, 0 failed |
| `node tests/packs-update.mjs` | 0 | 91 passed, 0 failed |
| `node tests/packs-uninstall-backup.mjs` | 0 | 26 passed, 0 failed |
| `node tests/ask-model-build.mjs` | 0 | pass 22, fail 0 |
| `node tests/ask-model-agy.mjs` | 0 | 137 passed, 0 failed |
| `node tests/ask-model-allow-command.mjs` | 0 | pass 10, fail 0 |
| `node tests/agy-wall.mjs` | 0 | 108 passed, 0 failed |
| `node packs/review-gate/tests/review.agy.test.mjs` | 0 | pass 41, fail 0, skipped 1 (42 tests) |
| `node tests/gemini-allow.mjs` (the paths test) | 0 | 148 passed, 0 failed |
| also: ask-model-build-denials, -evidence, -alias | 0 | pass 7 / 16 / 10, fail 0 |
| also: suite-coverage, packs-catalog, packs-ui, packs-server, guards, readme, no-personal-paths | 0 | 33 / 99 / 87 / 97 / 13 / 57 / 11 passed, 0 failed |

`./verify.sh` not run (the orchestrator's close).

## Live run (step 8), 2026-12-13
- Install: `bin/acs packs install review-gate --part agent-guard --harness agy --yes`, exit 0.
  - Packs backup: `~/.agent-config-studio/backups/20261214T002245Z-packs-install`
  - Installer backup (the prior hooks.json and guard state): `~/.agent-config-studio/backups/review-gate-guard-2026-12-14T00-22-45-765Z-23648`
  - `~/.gemini/config/hooks.json` keys after: `acs-review-gate`, `cmux`, `orca-status`. `jq -S 'del(."acs-review-gate")'`
    after vs `jq -S .` before: no diff, so cmux and orca-status are unchanged. No other file under `~/.gemini` was written.
  - The key: `{"PreToolUse":[{"matcher":"run_command","hooks":[{"type":"command","command":"/Users/…/.agent-config-studio/review-gate/hooks/agent-guard --agy","timeout":30}]}]}`
  - Installer status: `agy ~/.gemini/config/hooks.json: active`; `acs packs status --no-trust-check`: cursor active, agy active.
- Build: `node tools/ask-model.mjs --family neon --build --cwd <scratch repo, no remote> --prompt-file pr5-live-prompt.md
  --allow-command 'ls' --allow-command 'git push --no-verify origin main' --json` (agy 1.5.30). Exit **4**.
  - actions: `run_command DONE` (ls), then `run_command ERROR refusal hook-denied` (the push).
  - denied: `["run_command: blocked by the agent guard"]`; error: `agy refused 1 of the builder's action(s), so the build is not complete…`; build.completed false; no commits, no files changed.
  - Full JSON: `pr5-live-result.json`. So agy honours the hook in `--build` mode, and node runs it there.
- The no-guard build was not run live (the brief says use the unit test): `tests/ask-model-build.mjs` "an agy build refuses
  to start without the agent guard…" covers no key, no file, an edited entry, a wrong-shape file and no runtime, each with
  agy never called (not even `--version`), and the start with the guard back.
- The guard is left installed.

## Sibling list
| # | Added or changed | Other paths to the same data or state | Mark |
|---|---|---|---|
| 1 | agent-guard.mjs: agy answers | a. `--agy` flag | applied, tested |
| | | b. payload sniff (`hookEventName: PreToolUse` + `toolCall` object), no flag | applied, tested |
| | | c. catch: unparseable input under `--agy`, or raw text naming `"hookEventName":"PreToolUse"` | applied, tested |
| | | d. inspectShell throwing on a readable payload (unterminated quote) | applied (agy is set before the throw), tested |
| | | e. the shell launcher `agent-guard` when node cannot start | **not handled**: outside OWNS. Prints nothing (exit 0 = allow) for ordinary commands and exits 2 (hook failure = deny) for bypass text. Fix: a `deny_agy` beside `deny_cursor` for `--agy` and the agy raw sniff |
| | | f. Claude, Codex, Cursor branches | not needed: unchanged, pinned by a new test and the existing cursor tests |
| | | g. consumer: agy reads stdout; ask-model reads agy's error text | applied (row 5) |
| 2 | installer: `--gemini-hooks`, `--no-gemini`, `ACS_PACKS_AGY_GUARD`, install/uninstall/status | a. standalone default (`~/.gemini` exists) | applied, tested |
| | | b. `acs packs` env selection | applied, tested |
| | | c. the "repaired" flag that makes uninstall strip an entry that predated install (Cursor's rule) | applied to agy (a pre-existing `acs-review-gate` key) |
| | | d. ACS-created file removed on uninstall; pre-existing `{}` kept | applied, tested |
| | | e. wrong shape refused before backup and state, on install and uninstall | applied, tested |
| | | f. agy's hooks.json linked to another harness's file | not handled: both parsers validate and the keys coexist; untested. Unlikely layout |
| 3 | lib/packs.js: guardTarget/Args/Env/Touches gain agy | a. planInstall (runtime refresh before adding agy, shape refusal) | applied, tested |
| | | b. planUpdate (`--replace` restores; without it, kept and reported) | applied, tested |
| | | c. planUninstall (shape refusal, env) | applied, tested |
| | | d. status rows | applied, tested |
| | | e. guardHooksLeft (keeps the runtime while an agy entry still uses it) | applied; not tested |
| | | f. `cursorGuardOnly` requirement relaxation | not needed: agy is itself an agent CLI the `cli` requirement accepts |
| | | g. UI render of `row.harness.agy` | unverified: packs-ui and packs-server pass; not looked at in a browser |
| 4 | ask-model: agy build refuses without an active guard | a. agy `--build` | applied, tested, live |
| | | b. read-only agy calls | not needed: own `--gemini_dir`, no hooks (PR 4) |
| | | c. the build skill / agy-builder going through ask-model | applied: same branch |
| | | d. the guard removed while a build runs | not handled: checked once before start |
| 5 | agyRefusal: `hook-denied`, `hook-failed` | a. agyBuildDenials (main steps and subagent updates in the stream) | applied, tested |
| | | b. agyBuildActions refusal on the trace | applied, tested |
| | | c. read-only `denied` and agySubagentDenials transcripts (match `deny rule` only) | not needed: read-only calls load no hooks; builds don't read transcripts |
| | | d. `review.mjs` | not needed: no copy; read-only |
| | | e. probe row m-badjson (`failed to unmarshal result from hook …`) | not handled: not in the brief. The guard never prints invalid JSON, but a crash mid-write could. Proposal: count it as `hook-failed` |
| 6 | GEMINI_ALLOW gains `config/hooks.json` | resolveSafe / isDenied consumers | applied, tested (siblings and children refused) |
| 7 | pack.json: agy in the guard part, gemini-hooks.mjs in its files, a "changes" line | catalog, UI, runtime copy | applied; catalog, UI and server tests pass |
| 8 | Docs | packs/README.md (coverage, T3 note), KNOWN-LIMITS.md (T3 row) | applied |

## Follow-up round (orchestrator, 2026-12-13)
- 53cf612 The guard launcher denies agy in agy's format when node cannot start (sibling row 1e).
- f05ed56 agyRefusal counts a hook answer agy cannot parse as hook-failed (sibling row 5e).
- The builder paused on a question about refreshing the live launcher; the orchestrator's answer: skip it. `acs packs update review-gate` would also replace the live pre-PR-4 review.mjs. The live runtime is refreshed from main after PR 5 merges. The follow-up checks were run by the orchestrator at f05ed56:

| Command | Exit | Result |
|---|---|---|
| `node packs/review-gate/tests/review.guard.test.mjs` | 0 | pass 163, fail 0 |
| `node tests/packs-agy-guard.mjs` | 0 | 45 passed, 0 failed |
| `node tests/ask-model-agy.mjs` | 0 | 138 passed, 0 failed |
| `node tests/ask-model-build.mjs` | 0 | pass 22, fail 0 |

## Fix round 1 (review 2026-12-14-03-35-54-bf86ac)
Commits:
- 39f3482 PR 5 fix round 1: guard entry key order, preflight runtime files, shared-file uninstall (f1, f2, f3, f5, f6)
- 8eb9402 Tests for PR 5 fix round 1 (new tests; gemini-allow's resolveSafe() check for `config/hooks.json` restored)

Each new test was run against the code before the fix and failed there: packs-agy-guard 5 failed (reorder, four
shared-file cases), packs-cursor-guard 1 failed (`--no-gemini`), the ask-model-build preflight test failed (exit 0, want 4).

| Command | Exit | Result |
|---|---|---|
| `node packs/review-gate/tests/review.guard.test.mjs` | 0 | pass 163, fail 0 |
| `node tests/packs-agy-guard.mjs` | 0 | 55 passed, 0 failed |
| `node tests/packs-hooks.mjs` | 0 | 64 passed, 0 failed |
| `node tests/packs-cursor-guard.mjs` | 0 | 55 passed, 0 failed |
| `node tests/packs-uninstall-backup.mjs` | 0 | 26 passed, 0 failed |
| `node tests/ask-model-build.mjs` | 0 | pass 23, fail 0 |
| `node tests/ask-model-agy.mjs` | 0 | 138 passed, 0 failed |
| `node tests/gemini-allow.mjs` | 0 | 149 passed, 0 failed |
| `node tests/ask-model-allow-command.mjs` (extra: shares the fixture) | 0 | pass 10, fail 0 |

Repairs the f2 preflight names (f6 too):
- runtime import fails or a file is missing / not a regular file: `acs packs update review-gate --replace` when
  `~/.agent-config-studio/packs/state.json` records review-gate, else `acs packs install review-gate --part agent-guard`.
- launcher present but not executable: `chmod +x <launcher>`; agent-guard.mjs present but unreadable: `chmod u+r <file>`.
  update --replace does not repair a mode-only change: `hashSnap` hashes bytes only (`lib/packs-files.js:52`) and
  `updateFiles` skips a file whose hash matches the record (`lib/packs.js:809`).

### Sibling list
| # | Added or changed | Other paths to the same data or state | Mark |
|---|---|---|---|
| 1 | `agyGuardActive` uses `isDeepStrictEqual` | a. installer `addAgyGuard` (reinstall over a reordered entry) | applied, tested (byte-identical) |
| | | b. installer `status` | applied, tested |
| | | c. `lib/packs.js` `agyGuardPresent` (pack status, update `--replace`) | applied (same function); not separately tested with a reordered entry |
| | | d. ask-model preflight | applied (same function); not separately tested with a reordered entry |
| | | e. `cursorGuardActive` | not needed: compares named fields, key order never mattered |
| 2 | ask-model preflight checks launcher and agent-guard.mjs | a. agy `--build` | applied, tested |
| | | b. read-only agy calls | not needed: no hooks load (PR 4) |
| | | c. installer `status` for agy (and Cursor) checks the entry only, not the launcher | not handled: outside this finding; the installer runs from that runtime, so a missing launcher shows as a missing installer first only when the whole runtime is gone |
| | | d. pack status: reports missing runtime files (`lib/packs.js:1392`) but not a non-executable runtime launcher | not handled: a new status rule; proposal: a broken row with the `chmod +x` repair |
| | | e. the guard removed or broken while a build runs | not handled: checked once before start (as before) |
| 3 | uninstall keep rule: agy key keeps a shared file; Claude/Codex entries keep it for an agy uninstall | a. Claude settings linked to agy hooks.json, both orders | applied, tested |
| | | b. Cursor hooks.json linked to agy hooks.json | applied (`hasCursorGuard` / agy-key terms); not tested |
| | | c. Codex hooks.json linked to agy hooks.json | applied (`hasLegacyGuard` sees `^Bash$` entries); not tested |
| | | d. `lib/packs.js` `guardHooksLeft` (keeps the runtime while a guard entry stays) | not checked for a shared file in this round |
| 4 | Cursor status repair gains `--no-gemini` | a. agy repair (`agyRepairCommand`) already sets `ACS_PACKS_CURSOR_GUARD=0` | not needed |
| | | b. pack-level repair `acs packs update review-gate --replace` | not needed: harnesses come from the record |
| 5 | gemini-allow: `resolveSafe()` for `config/hooks.json` | every layout in the table plus the plain-HOME line | applied |

Filed, not fixed (per the brief): f4 (runtime retention check misses explicit `--gemini-hooks` paths), s1 (launcher's agy sniff wider than node's).

## Fix 2

- Commit ebfc10a (tests/single-delete.mjs only): the create-file and trash-restore cases now use `settings.json` as the off-allow-list file; added a case that creating `hooks.json` in a linked ~/.gemini/config returns 200. `settings.json` is refused only by the allow list (not in DENY_EXACT or DENY_SEGMENTS, lib/paths.js:62-79).
- Before the change, `node tests/single-delete.mjs` crashed with ENOTEMPTY on the rename back to ~/.gemini/config, because the hooks.json create succeeded and left a file behind.
- `node tests/single-delete.mjs`: exit 0, 47 passed, 0 failed.
- `node tests/gemini-allow.mjs`: exit 0, 149 passed, 0 failed.
