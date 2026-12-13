# Round 2: answers to your stop report

pr3-brief.md still governs everything not changed here.

## 1. Item 5 (the skills.json repair) is out of this PR
Drop DONE MEANS 5 entirely: no status field, no proposal, no public/app.js change. Pack skills install into
~/.gemini/config/skills/, which agy reads without skills.json.

## 2. The three conflicting assertions: change them, in a separate test-only commit first
Each must still guard what it guarded; never make one looser.
- `tests/harness-registry.mjs:319` (agy refused for a pack with no agy part): handoff now has an agy part,
  so point this case at the `worktree` pack, which still has none, keeping the 400 and the
  `unknown harness "agy"` message. Add a case that `handoff` with `harnesses: ['agy']` now plans its skill
  into `~/.gemini/config/skills/`.
- `tests/model-guide.mjs:528` (the agy template holds the guide block only): the template is now agy's
  note followed by the block. Assert it starts with the note's exact text, ends with the block's closing
  marker, contains exactly one guide block, never includes CLAUDE.md's text, and is at most 24,000 bytes.
- `tests/model-guide.mjs:541` (remove leaves an empty file): removing the block now leaves exactly the note,
  byte for byte, and no marker.

Commit these test changes alone, first, with the message
`Tests expect agy in the skill packs and the adapt note in a new GEMINI.md`. Then build the rest of the
brief and commit it with the brief's message. In your report, list each changed assertion: old text, new
text, and what it still guards. If your sandbox can't commit, leave the two changes apart, as two clearly
separated sets of files, and say which files go in which commit.
