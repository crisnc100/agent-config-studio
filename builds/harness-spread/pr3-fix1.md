# Fix round: the review's MEDIUM, the weakening check's gaps, and s1 (review 2026-12-13-18-43-24-8919c6)

pr3-brief.md, pr3-round2.md and pr3-round3.md still apply. Write a failing test first for each item, then
the fix. builds/harness-spread/advisor-brief-2.md holds the advisor consult behind item 1.

## 1. f1 MEDIUM 15/100 (likelihood 3/10 x impact 5/10), lib/packs.js:348
Finding: "The agy copy of a pack's Claude skill still points at helper files under ~/.claude/skills, so on an
install without Claude's copy the skill fails at its first helper command. Four Claude variants hard-code
the path: packs/flag/skills/claude/flag/SKILL.md:17, packs/pr/skills/claude/pr/SKILL.md:13,
packs/advisor/skills/claude/advisor/SKILL.md:64 and packs/build/skills/claude/build/SKILL.md:200 and 204.
... When Claude's copy does exist, agy silently runs Claude's helper rather than its own, so status, update
and uninstall of the agy files do not govern what actually runs."
Goal: every SKILL.md installed for agy names its helpers under `$HOME/.gemini/config/skills/`, and install,
update and status all agree on those bytes. The advisor (Fable) checked this design:
- For agy, and for SKILL.md files only, replace exactly the string `$HOME/.claude/skills/` with
  `$HOME/.gemini/config/skills/`. No other spellings: none exist in the packs.
- Do it in one place: `shippedSkills` (lib/packs.js:341-352) yields `{ content, mode }` for agy's SKILL.md
  and `{ src }` otherwise. `sourceSnap` (:409) and `updateFiles` (:783) already accept that, so install
  (:583) and update (:697) follow. Change `partStatus` (:1376) to `hashSnap(sourceSnap(op))`, as the Cursor
  branch does at :1415, or agy skills show "update available" forever. Pass the source file's mode through.
- No migration code: `updateFiles` (:789) already replaces an untouched file whose shipped hash changed.
- Keep it a private few-line function in lib/packs.js. No general transform table, and no reuse for Codex.
Tests, on an agy-only home with no ~/.claude:
- each helper path in the installed flag, pr, advisor and build SKILL.md resolves to a file in that part's
  recorded files;
- status right after install is installed, not update available;
- an update over a record written from raw bytes replaces the file, and a second update is a no-op;
- uninstall removes it.
Tripwire in tests/packs-catalog.mjs: after the rewrite, no Claude-variant file bound for agy contains
`.claude/skills` in any spelling.

## 2. The weakening check on commit 282b113 (Fable)
- tests/harness-registry.mjs:318: the agy refusal now uses `worktree`, whose part lists no harnesses, so a
  bug in the agy-specific branch of the route filter (lib/packs-routes.js:160) would pass. Goal: a case
  where a pack part lists harnesses but not agy is refused for agy. Use a fixture pack if the server test
  can load a catalog; if it can't, test the route's filter function directly with such a part.
- tests/gemini-allow.mjs: the rows moved to allowed lost their resolveSafe half. Goal: resolveSafe returns
  ok for a path under config/skills/, as the test already checks for GEMINI.md and config/skills.json.
- tests/SUITE:164: the comment still says only GEMINI.md and config/skills.json open inside ~/.gemini.
These are test changes: they go in their own commit, before the code commit.

## 3. s1 LOW 7/100 (Cris said fold it in)
Finding: "a lexical `..` after `config/skills/` passes the allow list". Goal: geminiAllowed refuses any rel
with a `..` segment, as ~/.gemini did before this branch. Denied rows: `config/skills/../hooks.json` and
`config/skills/../../oauth_creds.json`.

## 4. A known limit, not a fix
/flag under agy labels its reports `claude` and finds no transcript (flag.mjs:39 and :326-329 don't know
agy). Add one packs/KNOWN-LIMITS.md row saying so. Don't change flag.mjs.

## OWNS (added)
tests/packs-catalog.mjs, tests/SUITE (comment), packs/KNOWN-LIMITS.md, lib/packs-routes.js only if the
filter must be exported for item 2.

## CHECKS
The pr3-brief.md list, plus `node tests/packs-catalog.mjs`.

## Commits
Your sandbox can't commit. Report which files go in commit 1 (test changes for item 2) and which in
commit 2 (everything else), with each changed assertion's old and new text. The sibling check applies once.
