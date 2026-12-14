# Harness spread: agy support, then "spread my main harness" (7 PRs)

Outcome: agy (Antigravity, settings under ~/.gemini) gets the same managed rules, skills and agent guard
as Codex, and one button carries Claude's working agreement, model guide, review-gate rules, skills and
guard to every other harness that needs them. Each harness gets text adapted to its format and limits,
and ACS never touches bytes outside its own marked blocks.
Out of scope: T3 Code itself (PR-T3 below), a "main harness" picker (D5), any model-written text.

## What this solves, checked on real data (2026-12-13)

| File | Bytes | State |
|---|---|---|
| ~/.claude/CLAUDE.md | 28,125 | the source: agreement ~2.3K, How work gets done ~10.3K, Worktrees ~2.3K, Hard guardrails ~1.3K, Model lanes ~2.9K, model guide block ~6.3K, review-gate block ~2.7K |
| ~/.codex/AGENTS.md | 27,206 | a separate hand-written "doctrine"; same model guide and review-gate blocks (current) |
| ~/.grok/AGENTS.md | 8,442 | a reviewer charter; Grok loads ~/.claude/CLAUDE.md itself (line 3). Different on purpose |
| ~/.gemini/GEMINI.md | none | does not exist |
| ~/.gemini/config/rules/*.md | 16,383 + 8,375 + 2,279 | hand copies from Nov 22, all stale (below) |

Drift the feature fixes:
- Codex lacks, word for word: Correct without ceremony, Done means done, A question is a question,
  "Every builder brief contains" with the sibling check and the new-decision-logic → /advisor rule,
  Launches that can't hang, Ceiling on delegation, Broad investigation, Review and advice always run
  outside, Build everything locally, Merging follows the merge policy, the compaction note, "Only
  families in the builder role build". It keeps the first four agreement rules and Worktrees verbatim.
- agy: no GEMINI.md. rules/model-guide.md carries guide sha 888bed… (live: 74b558…). The review-gate block
  differs from the live one. doctrine.md differs from CLAUDE.md's opening sections in ~90 lines and
  still names a reviewer rule that no longer exists. T3 Code sees none of rules/ anyway.
- Grok and Cursor: no drift. Grok reads CLAUDE.md directly and Cursor's session hook prints it live.
  The spread shows them as "reads Claude's file — nothing to carry", not as targets.

Warning from history: "Shared rules" (removed in #84, 2026-11-12) overwrote people's real rules with
generic reference text. The spread copies only the user's own main file, writes only inside ACS-marked
blocks, and every write is a proposal with a full before/after diff (lib/proposals.js), as the model
guide does today.

## How adaptation works

Per-harness facts (a new `adapt` field on each HARNESSES entry in lib/harnesses.js):

| Harness | File | Limit | Gets |
|---|---|---|---|
| codex | ~/.codex/AGENTS.md | none known (ACS's 1 MB cap) | agreement block, guide block, review-gate block |
| agy | ~/.gemini/GEMINI.md (the only global file T3 links) | 24,000 bytes per file after includes; 20k tokens of rules total | the same, and must fit 24,000 |
| grok | ~/.grok/AGENTS.md | n/a | nothing for instructions (reads CLAUDE.md); skills via ~/.claude/skills |
| cursor | ~/.cursor/acs-note.md | n/a | nothing (session hook streams CLAUDE.md) |

The text: a **fixed, rule-based transform** (recommended), in a new lib/spread.js:
1. Read the main file (CLAUDE.md). Cut every ACS-managed block (acs:model-guide, acs-pack:*); those
   still arrive as their own blocks, as today.
2. Drop the sections named in that harness's omit list (by heading; shipped default empty for Codex;
   agy's per D1).
3. Apply that harness's short word-swap table for Claude-only names (for example "the Agent tool" →
   "your own subagents"). `claude -p` is a shell command any harness can run, so it stays.
4. Wrap the result in an `acs:agreement v1 sep=… sha256:…` block: the model-guide marker grammar in
   lib/model-guide.js with the mark name as a parameter, so the same states apply (absent / current /
   stale / edited / malformed).
5. Check the size of the whole file after the change. Over the limit → refuse with both numbers and the
   biggest sections, never truncate.

Trade-off:
- Fixed transform: same input gives the same bytes, it is testable, and "stale" can be computed. But it
  cannot paraphrase, so agy's limit is met by leaving sections out.
- Hand-kept per-harness text: that is today's Codex file, i.e. the drift itself.
- Model-written: compresses well, but it changes every run, so "stale" means nothing and every sync is
  a HIGH-lane rewrite of agent instructions.

agy size: roughly 28.1K − 6.3K − 2.7K = 19.1K of agreement, plus the two blocks back = about 28.1K, so
about 4.2K must go (D1). The token total is about 7k of 20k: fine (unverified estimate, bytes/4).

Overwrite and hand edits: one-way, main → others, and only inside the block. An "edited" block (hash
mismatch) is never updated silently: the proposal sets overwritesEdits and the UI says so before
Accept, as the model guide does. Text outside the block is the user's. For Codex this means the old
hand doctrine and the new agreement block would both be there until Cris trims the doctrine once (D2).

## PRs

Test commands (from package.json, verify.sh, ci.yml, tests/SUITE):
- Targeted: `node tests/<file>.mjs`; the review-gate pack tests run as
  `node packs/review-gate/tests/<file>.test.mjs`.
- Full local gate: `./verify.sh`. It runs `node tests/run.mjs --local` between a real-home snapshot and
  a check, and skips `ci-only` files.
- CI: `node tests/run.mjs guards`, `node tests/run.mjs offline --jobs 4`, and the packs jobs
  (packs-linux / packs-macos, ci-only; they run when packs/ changes).
- Every new test file needs a tests/SUITE line, or tests/suite-coverage.mjs fails.

**PR 1: agy is a harness; GEMINI.md gets the guide and review-gate blocks. HIGH** (it opens up a new
editable folder and writes agent instructions).
- Files: lib/paths.js (GEMINI_HOME; deny `~/.gemini/antigravity-cli/antigravity-oauth-token` before
  anything else), lib/roots.js:64 (add `.gemini`), lib/harnesses.js (agy entry with limitBytes 24000),
  lib/model-guide.js (refuse a proposal over the harness limit; agy's template = blocks only, since the
  full copy is too big), lib/registry.js globalInstructionFiles, lib/packs.js:45/176/340 (homes.agy,
  instructionsDest → GEMINI.md), lib/packs-routes.js:26, packs/review-gate/pack.json harnesses,
  packs/README.md table, tests/real-home.mjs (also watch ~/.gemini).
- Tests: tests/model-guide.mjs (Add on a missing GEMINI.md; 24,001 bytes refused, 24,000 accepted),
  tests/harness-registry.mjs, tests/real-home-roots.mjs, tests/packs-install.mjs (review-gate block in
  GEMINI.md, none in config/rules), a paths test that the token file reads as 403/denied.
- Not shipped: deleting ~/.gemini/config/rules/*. Those are one person's files (D3). Shipped code that
  names them would also break tests/no-personal-paths.mjs.

**PR 2: pack skills for agy; skills.json paths. MEDIUM.**
- Pack skills install into ~/.gemini/config/skills/<skill> (agy already reads that folder; one hand-made skill
  is there). Source per D4: the Claude version, plus a GEMINI.md note copied from the Grok one ("where a
  skill says Agent/Task subagent, use your own subagents and say which step you adapted").
- skills.json: when an entry uses `~/`, the Model guide row shows "agy can't read these skill paths" and
  offers a proposal that rewrites only those path strings to absolute paths (same propose/accept). Other
  entries and keys stay as they are.
- Files: lib/packs.js (SKILL_PATH and skillDest for agy), packs/*/pack.json harnesses, lib/model-guide.js
  or a small lib/agy-skills.js. Tests: tests/packs-install.mjs, tests/packs-update.mjs,
  tests/packs-uninstall-backup.mjs (agy rows), a new tests/agy-skills.mjs for the path rewrite.

**PR 3: agy hook probe and the advisor proposal. LOW (docs only, builds/harness-spread/).**
- Probe, modeled on builds/gemini-family/probe: a hooks.json PreToolUse group (matcher run_command) whose
  hook logs its stdin and answers {"decision":"deny","reason":"probe"}. Record: (a) the real payload
  (toolCall.name, toolCall.args.CommandLine?); (b) whether the deny stops the command in `agy -p`, in the
  TUI, and in ACP mode through T3 Code (T3 uses its own --gemini-dir, so link the probe hooks.json there
  by hand for the test); (c) what agy does on a hook timeout, a non-zero exit and invalid JSON.
- Advisor brief: the agyConfigProblem options below. Nothing in PR 4 is built before the answer.

**PR 4: ACS's own agy calls coexist with a guard. HIGH (gate). New decision logic; advisor first.**
Today any non-cmux hook makes review.mjs:2583 and tools/ask-model.mjs:878 refuse agy (and any MCP
server or plugin). Options for the advisor, not settled here:
- a. Let exactly ACS's guard command through, like cmux's (an exact-match template). The guard then runs
  inside every review and build call, under the sandbox wall. If the wall stops node from reading the
  launcher, a fail-closed guard denies every command and builds break.
- b. The guard does nothing under an env var ACS sets (as cmux's hook does under
  CMUX_ANTIGRAVITY_HOOKS_DISABLED). Simple, but Neon builders lose the guard, which is where it matters
  most.
- c. ACS's agy calls run with their own clean --gemini-dir (as T3 does), so the user's hooks.json never
  loads. A build adds the guard there. Cleanest, but needs proof that keychain sign-in, model choice and
  trust work from another dir.
- d. Keep refusing; installing the guard for agy warns that Neon reviews and builds stop. Simplest, but
  a bad product.
- Files: both agyConfigProblem copies, kept in step; packs/KNOWN-LIMITS.md. Tests:
  packs/review-gate/tests/review.agy.test.mjs (ci:packs), tests/ask-model-agy.mjs (ci:offline).

**PR 5: the agent guard reads agy. HIGH (guard).**
- agent-guard.mjs: a third input shape beside Claude/Codex (exit 2) and Cursor (JSON). A payload with
  toolCall.name run_command → inspectShell(toolCall.args.CommandLine), answering on stdout in the format
  PR 3 proved; another tool name → allow; unreadable input → deny. This is the Cursor branch's existing
  fail-closed rule on a sibling path, not new logic.
- install-agent-guard.mjs: `--gemini-hooks <file>` adds one named key (e.g. "acs-review-gate") with
  PreToolUse [{matcher:"run_command", hooks:[{type:"command", command, timeout}]}]. It keeps cmux's and
  every other key, refuses a file of the wrong shape, and uninstall removes only its own key.
  lib/packs.js guardTarget and guardTouches gain agy.
- Tests: packs/review-gate/tests/review.guard.test.mjs (agy payloads: `git push --no-verify` in
  CommandLine denied, `ls` allowed, malformed input denied, another tool allowed), tests/packs-hooks.mjs
  (hooks.json install, update --replace, uninstall leaves cmux untouched), tests/packs-cursor-guard.mjs
  pattern for status. review.guard.test.mjs is ci-only: run it by hand.

**PR 6: the spread: an agreement block for Codex and agy. HIGH (writes agent instructions). Send the
transform rules (omit lists, swap table, size refusal) to the advisor as a Bounce before building.**
- Files: new lib/spread.js (the transform), lib/model-guide.js (mark name as a parameter; an "agreement"
  target action), lib/harnesses.js (adapt: omit, swaps, limitBytes), server routes beside the
  model-guide ones, public/app.js (Model guide rows gain an Agreement status).
- Tests: new tests/spread.mjs (same input gives the same bytes; managed blocks cut; omit and swaps
  applied; over-limit refused with numbers; an edited block gives overwritesEdits; bytes outside blocks
  stay identical), tests/model-guide-routes.mjs, tests/model-guide-ui.mjs.

**PR 7: one button. MEDIUM.**
- On Models → Model guide: one row per harness listing what is current or stale (agreement, guide,
  review-gate block, skills, guard); one button proposes every stale piece and shows every diff on one
  page with a single Accept. Grok and Cursor rows say "reads Claude's file — nothing to carry". No
  folding toggles. Pack parts for a harness added later reuse planInstall, which also closes the
  KNOWN-LIMITS row "no button to add a harness installed after a pack".
- Tests: tests/model-guide-ui.mjs, tests/packs-ui.mjs, tests/ui-words (any new labels).

PR-T3 (upstream, not ours): ask T3 Code to link config/hooks.json into its --gemini-dir, as it does GEMINI.md.

Order and stacking: PR 1 → PR 2. PR 3 can run alongside PR 2. PR 4 → PR 5 (PR 5 must never merge
before PR 4: installing the guard would otherwise switch off Neon). PR 6 needs PR 1. PR 7 last. Each
PR branches from main after the previous one merges.

## Needs the advisor before building
- PR 4: the agyConfigProblem options a–d (a change to the gate's decision logic).
- PR 6: the transform's rules, especially per-harness omit lists, because they decide what agent
  instructions each harness gets.
- Not new: the agy guard branch (the Cursor fail-closed path on a sibling input), skills install paths,
  overwrite of edited blocks (the existing model-guide rule).

## Open decisions for Cris
- D1. What agy leaves out to fit 24,000 bytes (about 4.2K). Rec: Worktrees (~2.3K) plus the Model-lanes
  bullets that only make sense inside Claude Code (Agent tool, native subagents; ~1.5–2K); the size check
  proves it fits.
- D2. Codex's hand doctrine repeats much of the agreement. Rec: after PR 6, trim AGENTS.md by hand to
  the Codex-only parts (roles, loops, "Changing models later"); ACS never rewrites outside its blocks.
- D3. The stale ~/.gemini/config/rules files. Rec: delete them by hand once PR 1's GEMINI.md is in place.
  T3 can't see them, and keeping them means two conflicting copies inside agy's 20k-token budget.
  Don't make ACS own them.
- D4. agy skill versions. Rec: the Claude version plus the adapt note (Grok precedent); write real agy
  versions only for a skill a test shows the note fails on (build's builder dispatch is the likely one).
- D5. A main-harness picker. Rec: not in v1: one real choice is a control a new user can't make sense of.
  Keep the source as Claude; revisit when someone runs Codex as main.
- D6. Button name and place. Rec: Models → Model guide, "Bring my other agents up to date".
- D7. The PR 4 option (after the advisor). Lean: c if PR 3 shows sign-in works with a separate
  --gemini-dir, else a.

## Decisions (Cris, 2026-12-13)
- Split: the 7 PRs above, in that order.
- agy's use: mostly a builder or reviewer under another parent; sometimes Neon as the orchestrator
  parent thread. The orchestrator rules stay in agy's copy.
- D1: drop Worktrees, the Claude-only Model-lanes bullets, Sonnet and "What X is saying" (23,991 bytes on
  2026-12-13). The six-part brief contract landed in CLAUDE.md the same day (+748 bytes), so this cut is
  now about 740 bytes over; settle at PR 6 (see the PR 3 probe item on ~/.gemini/AGENTS.md).
- D2: Cris trims Codex's old doctrine by hand once, keeping the Codex-only parts.
- D3: Cris deletes ~/.gemini/config/rules/* by hand once GEMINI.md is in place.
- D4: Claude skill versions plus one adapt note in GEMINI.md.
- D5: no main-harness picker in v1; the source is always CLAUDE.md.
- D6: Models → Model guide, "Bring my other agents up to date".
- D7 intent: the guard must watch ACS's own Neon calls, even if that takes longer to build. The advisor
  picks the option with that as a hard requirement.
- PR 3 adds one probe item: does agy load ~/.gemini/AGENTS.md beside GEMINI.md (T3 links both)? If it does,
  the agreement can sit in its own file under its own 24,000-byte limit and D1's cuts may be unneeded.
- PR 2 became the ~/.gemini allow list plus the x1 and x2 fixes (advisor consult: advisor-brief.md); agy
  skills move to the next PR, which must add config/skills/** to the allow list.
- Allow list for ~/.codex: yes, its own PR after PR 2 (Cris, 2026-12-13). ~/.cursor keeps the deny list.
  The allow set comes from an inventory of every ~/.codex path ACS reads or writes; sessions/,
  history.jsonl, session_index.jsonl, *.sqlite, log/ and shell_snapshots/ end up refused. That PR also
  takes PR 2's deferred x1-x4.
- Skills (Cris, 2026-12-13): every harness gets every Claude skill, pack and personal. The pack skill wins
  over a same-named skill in any harness (with a backup). One copy per name per harness. Editing a pack
  skill syncs to every harness. Skills reach Codex and agy as copies, never skills.json links: the probe
  (harness-probe, probe.md f) found agy keeps the copy whose path sorts first, so a ~/.claude/skills link
  would beat the pack copy. The spread removes the ~/.claude/skills entry from agy's skills.json.
- D1 superseded by the probe: agy reads ~/.gemini/AGENTS.md beside GEMINI.md, each with its own 24,000-byte
  limit, so the spread puts the full agreement in AGENTS.md and the blocks in GEMINI.md. No cuts.
- D7: the probe showed a separate agy settings folder signs in and runs (`--gemini_dir=X`, underscore), so
  ACS's own agy calls can get their own guarded folder. The guard must always print allow or deny: an
  empty stdout with exit 0 lets the command run.
- cmux is a stopgap; Cris wants a non-terminal workspace long term. T3 Code can't replace it yet (no agy
  rules or guard in T3, and threads can't run in an existing wnew worktree): see t3-verdict.md.
- s1 (the `..` hardening in the ~/.gemini allow list) folds into the agy skills PR.
- PR 6 (advisor Fable + Cris, 2026-12-14): agy's agreement goes in ~/.gemini/AGENTS.md, the blocks stay in GEMINI.md (T3 links both; limits rechecked on agy 1.5.30). No omit lists, no swap table; one fixed lead-in sentence inside the block. Refuse a source with a broken managed block or a stray marker line. Codex has no size cap on the global file (probe 2026-12-14), so D2's trim is cleanup, not a blocker. The CLAUDE.md builders line was rewritten harness-neutral by hand (2026-12-14). Brief: pr6-brief.md.
