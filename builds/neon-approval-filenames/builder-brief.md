Objective: implement the fully specified first named Neon task in this worktree, test-first, keeping the correction tiny. You are the only builder; the orchestrator runs all reviews, pushes and opens the PR.

Read first: builds/neon-approval-filenames/plan.md, context.md, builder-record.json, tools/ask-model.mjs around agyRefusal, and tests/ask-model-build-evidence.mjs. Look at the existing native build tests for unchanged denial behavior.

Constraints: edit ONLY tests/ask-model-build-evidence.mjs, the approval/consent branch inside agyRefusal in tools/ask-model.mjs, and builds/neon-approval-filenames/log.md. Add tests only, never modify/remove any existing assertion. Before touching source, append two distinct failing synthetic fixtures: an ERROR missing approvals.md (e.g. ENOENT/no such file), and an ERROR missing consent-form.txt (e.g. file not found). Use existing step/stream/build helpers, assert cleanBuild plus the not-found action classification. Add explicit real approval-required and real consent-required controls using refusedBuild and the approval-required action classification; they should pass even before the fix. Include mixed missing-file markers with permission denial, deny-rule and explicit DENIED controls if useful to pin unchanged other-branch precedence. Do not export helpers or call a live model from tests.

Run the evidence command RED while production still matches main, and record failed test names/counts in log.md. The expected nonzero test exit is evidence, not something to suppress. Stage/commit the TEST FILE ONLY with the exact test-only commands below.

Then fix ONLY approval-versus-existing-not-found precedence. Important: moving not-found globally ahead of permission-denied or explicit DENIED would change other branches and is OFF LIMITS. Adjust the approval/consent branch so the existing missing-file match takes its ordinary path, using the current matching phrases; leave all other branches and their order byte-identical. No new refusal rules, no changes to the pipeline, native permissions, read-only paths, model proof or other files.

Validation: run every listed node command exactly as written after the fix. They use synthetic/stub CLIs; do not start a real external model yourself. The orchestrator runs the full registered offline gate after your finish, not you. Record RED/GREEN results, exact source change, any terminal refusal, and weak spots in log.md. Stage source/log only and commit with the exact final commands below.

Allowed commands for this session (run verbatim, separately, no chaining/redirection/pipes):
- node tests/ask-model-build-evidence.mjs
- node tests/ask-model-build.mjs
- node tests/ask-model-build-denials.mjs
- node tests/ask-model-build-alias.mjs
- node tests/ask-model-allow-command.mjs
- node tests/ask-model-agy.mjs
- node tests/ask-model.mjs
- git add -- tests/ask-model-build-evidence.mjs
- git commit -m "Test missing approval and consent file errors"
- git add -f -- tools/ask-model.mjs builds/neon-approval-filenames/log.md
- git commit -m "Keep missing approval filenames out of refusal results"

Stop condition: after those two commits and all targeted tests green, stop and report commit hashes, RED/GREEN counts, changed files, refused actions (or none), and weak spots. Do not run reviews, grades, model CLIs, push, create a PR or merge. Never broaden command permissions. If a command is refused, report it and stop; leave edits for inspection.
