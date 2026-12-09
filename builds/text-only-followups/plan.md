# Plan: text-only follow-ups skip re-review; the operator's "skip review" override (one PR)

One PR: the coverage allowance, the summary line and the rule wording only make sense together.

Outcome:
1. After a complete close, a later push whose only changes since that close's head (per path, tree vs tree) are docs or JavaScript comments counts as covered without another model review. "Docs" and "comments" use context-pass.mjs's existing rules: every checkCommit refusal applies (agent-instruction files, tests, test-pinned lines, generated blocks), every .md under packs/ counts as an agent file, JS comment-only through the existing commentOnly check (JS/TS extensions only), the same regular-file mode on both sides (no symlink or mode change), no .txt beyond the existing docs/*.txt rule. Anything else (string changes, other languages, merges from main bringing code) is reviewed as today.
2. manifestCover is where the allowance lives (atTip accepts builds/ or text-only paths between the close head and the tip), so --summary, --tier-json and the push gate agree. Those files are listed as "text-only since the close, not reviewed", like exemptLine. An override record is never an anchor.
3. --summary at a tip pushed with REVIEW_GATE_OVERRIDE (matched by the logged tips and repoId) prints an override line with its reason and the uncovered files instead of throwing. --tier-json stays covered:false, so merge.mjs refuses an agent merge of it.
4. Rule wording, every copy: an agent may hand the operator the one-line push override only after the operator says "skip review" for that change, never offered unprompted. The --waive half is unchanged. Copies: packs/review-gate/instructions/review-gate.md:9-10, code-review SKILL.md (claude :117/:120, codex :97/:100), build SKILL.md (claude :337/:340, codex :285/:288), packs/KNOWN-LIMITS.md:45 (re-read).

Out of scope: string or wording changes inside code (Cris decided 2026-12-09: dropped), TS/JSX/other-language comment checks, a tokenizer or parser, test-only follow-ups (stay reviewed), pushGate's own logic beyond what manifestCover feeds it, merge.mjs, the frozen review.test.mjs, home-file instruction edits (CLAUDE.md, ~/.codex/AGENTS.md: done inline by the orchestrator after merge).
Advice: builds/text-only-followups/advice.md (Fable, 2026-12-09). Builder: sol (medium), rotation pick.
