# PR 1, round 2: the orchestrator's answers to your stop report

pr1-brief.md still governs everything not changed here. Read it again first. Your stop report was right on
both counts; here are the answers.

## 1. The seven list assertions: update them, in a separate test-only commit
Adding a harness must change assertions that list the harnesses. Make each one name the new list; never
make it looser.
- `tests/model-guide.mjs:294-295` (every target current and installed): create `.gemini` in the fixture
  home, as the test does for `.claude`, `.codex` and `.grok`, so that agy is installed and the `every`
  assertion still holds for all five. Do not filter agy out.
- `tests/model-guide.mjs:434`: `=== 5`.
- `tests/model-guide-routes.mjs:135`: `'claude,codex,grok,cursor,agy'` (or the order HARNESSES really
  gives; say which).
- `tests/model-guide-routes.mjs:171-172`: length 5, and every target `current`. Create `.gemini` in that
  fixture as well.
- `tests/harness-registry.mjs:49, 242, 247`: the five-key list, `…,agy,valid`, and length 5.
- `tests/harness-registry.mjs:257-258`: the gemini-seat case. Keep what it proves: a seat whose harness
  folder is absent gets no offer. Rename its label only if the label is now untrue, and add one assertion
  that, once `~/.gemini` exists in the fixture, the gemini seat does get the agy offer.

Commit these changes, and nothing else, first, using exactly:
- `git add tests/model-guide.mjs tests/model-guide-routes.mjs tests/harness-registry.mjs`
- `git commit -m "Harness list assertions name agy as the fifth built-in harness"`

In your report, list each changed assertion with its old and new text, and the behavior it still guards.
Another model will check this commit for weakening.

## 2. Denying agy's private files: option 1, no new matcher
- Add `antigravity-cli` to DENY_SEGMENTS. That covers the token, conversations/, brain/, history.jsonl,
  conversation_summaries.db and settings.json. ACS needs nothing under that folder: PR 2 installs skills
  into `~/.gemini/config/skills/`. Name the trade-off in a comment: a project folder literally named
  `antigravity-cli` is also refused.
- Add `~/.gemini/config/mcp_config.json` to DENY_EXACT. Add it and
  `~/.gemini/antigravity-cli/antigravity-oauth-token` to the stat-only credentials list (lib/paths.js
  around line 91).
- Tests, added as new cases in existing test files (you can only run the listed commands): the token,
  a file under conversations/, and mcp_config.json are each refused; `~/.gemini/GEMINI.md` and
  `~/.gemini/config/skills.json` are not.

## 3. The minor notes
- Add `"agy"` to `packs/review-gate/pack.json` `requires.clis.anyOf`.
- `lib/packs-routes.js:160`: filter agy the way cursor is filtered there, so it is only offered for packs
  that have a part listing agy.
- `bin/packs.mjs:17` USAGE: add agy. bin/packs.mjs is now in OWNS.
- Your suggestion of `limitBytes` plus a blocks-only template option on HARNESSES entries is accepted.

## Commits
1. The test-only commit above.
2. Everything else, using exactly:
   - `git add lib packs tests bin`
   - `git commit -m "agy is a harness: GEMINI.md gets the model guide and review-gate blocks"`

## CHECKS
The same commands as pr1-brief.md. Run them after commit 2 and report each command, its exit status and
its result lines. The sibling check from pr1-brief.md still applies once, before commit 2.
