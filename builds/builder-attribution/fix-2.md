One more fix, found by the close's full suite. Start from HEAD; leave builds/ alone except msg.txt. Commit exactly as before (message in builds/builder-attribution/msg.txt, `git add -A`, `git commit -F builds/builder-attribution/msg.txt`, ending with a blank line and: Claude-Session: https://claude.ai/code/session_01QQJ3FNG3WLpnptNs1uCHGW).

Failure: `node tests/build-builder-skill.mjs` fails: "AssertionError: WORKTREE=$(git rev-parse … 2 !== 1" at tests/build-builder-skill.mjs:16 (called from :123). The test's snippet() requires exactly one ```bash block in each build SKILL.md that starts with `WORKTREE=$(git rev-parse`; that is the Neon dispatch block. Your new --record-build block in both copies also starts with that line, so there are two.

Goal: each build SKILL.md (claude and codex) again has exactly one bash block starting with that prefix (the existing dispatch block, unchanged), and the --record-build block still works: your skill test in packs/review-gate/tests/review.skills.test.mjs that runs it in bash and zsh still passes. Don't change either test file.

Run: node tests/build-builder-skill.mjs, node packs/review-gate/tests/review.skills.test.mjs (the one known pre-existing failure there stays). Report short: the change, pass counts, sha.
