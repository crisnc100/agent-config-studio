# PR 5 fix 2: tests/single-delete.mjs (CI offline failure)

You are the builder. Work in /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agy-guard-hook (branch agy-guard-hook). Never push, review or run other models. Never use AskUserQuestion: if blocked, write the question in your last message and stop.

## DONE MEANS
- `tests/single-delete.mjs:139-161` uses `hooks.json` as its example of a file outside the ~/.gemini allow list. This PR allows exactly `config/hooks.json` (`lib/paths.js` GEMINI_ALLOW), so CI's offline job fails there: create-file returns 200, and the restore is not refused.
- Change those cases to use a filename still outside the allow list, such as `settings.json`, so each assertion keeps guarding the same rule: a file outside the ~/.gemini allow list can't be created in a linked config, and a restore whose payload holds one is refused whole.
- Rename the assertion texts to match. Keep every check as strict as it is now.
- Add one case: creating `hooks.json` in that linked config is now allowed (200).
- One tests-only commit. Its message names each changed assertion and the rule it still guards.

## CHECKS
Run in the foreground, and report the exit status and counts:
- `node tests/single-delete.mjs`
- `node tests/gemini-allow.mjs`

## OWNS
- tests/single-delete.mjs only.

## STOP
- Stop for any edit outside OWNS.
- Stop if the code path refuses `settings.json` for a reason other than the allow list.

Report the commit sha and the check results in your last message. Also append them to builds/harness-spread/pr5-report.md under "Fix 2", and commit that with git add -f.
