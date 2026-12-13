# Round 3: go ahead

pr3-brief.md and pr3-round2.md still apply. Your proposal for tests/gemini-allow.mjs is approved:
- move `config/skills` and `config/skills/s/SKILL.md` to the allowed rows (DONE MEANS 3 opens them);
- add `config/skills.json.bak` and `config/skillsX/a` as denied rows;
- move the registry fixture (the denied SKILL.md whose description must stay private) to
  `config/rules/foo/SKILL.md`, keeping every one of its assertions.

That file joins the test-only set. Your sandbox can't write git's index, so don't commit: finish the
test-only changes (tests/harness-registry.mjs, tests/model-guide.mjs, tests/gemini-allow.mjs), then build
the rest of pr3-brief.md (minus its item 5), run its checks, and in your report say exactly which files
belong in commit 1 (tests only) and which in commit 2. If a file needs changes for both, keep the code
commit's part of it out and say so. Include the sibling check.
