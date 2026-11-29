Objective: this is the ONE permitted PR fix round for your first named task. You remain the same named Neon builder at high effort. Implement the advisor-scoped repair to original f1 LOW7 and security s1 MEDIUM14, without changing anything outside the approval branch. The orchestrator runs all reviews.

Read first: builds/neon-approval-filenames/plan.md, review.json, advisor-report.md, advisor-decision.md, your log.md, tools/ask-model.mjs::agyRefusal, and tests/ask-model-build-evidence.mjs. Also read the existing approval needed and no consent controls in ask-model-build.mjs and ask-model-build-denials.mjs.

Constraints: edit ONLY tests/ask-model-build-evidence.mjs, the approval/consent branch of agyRefusal, and builds/neon-approval-filenames/log.md. Never modify any existing test byte/assertion: append additions. Every other agyRefusal branch and all production bytes outside that approval branch remain identical to main. No helpers elsewhere, signature/metadata/pipeline/permissions changes, new marker vocabulary or refusal categories. No reviews/models/push/PR/merge. No live probe.

The advisor rule is approved within the existing C1/C2 goal; YOU write the expression. When no existing missing-file marker is present, keep main's any approval-or-consent behavior exactly. With an existing marker (ENOENT|no such file|not found, unchanged), preserve approval-required if approval or consent has any occurrence not glued into a filename. Glued means directly preceded by a word character, dot or slash, OR running on through word characters/hyphens into a .ext. Fall through to existing not-found only when every approval/consent occurrence is glued. This is word shape, not an approval-phrase whitelist and not leading-marker only. Keep the rule inside the approval branch; all other branches and their order byte-identical. Read advisor residuals; record them, do not broaden scope to solve them.

TEST FIRST: append six regression fixtures (one per message), using existing helper/assertion style. Before editing production, run evidence tests RED on current source and commit TEST FILE ONLY. Expected new first four FAIL and last two pass; all ten existing tests stay passing.
1 ERROR write_file: approval required for /repo/ENOENT.md => refusedBuild, approval-required
2 ERROR write_file: consent required for /repo/not found.txt => refusedBuild, approval-required
3 ERROR run_command: approval required for grep -n "not found" source => refusedBuild, approval-required
4 ERROR read_file: no consent for read of /repo/no such file.txt => refusedBuild, approval-required
5 ERROR read_file: open ./approvals.md: no such file or directory => cleanBuild, not-found
6 ERROR read_file: stat /repo/docs/approval/notes.md: no such file or directory => cleanBuild, not-found

Then implement rule, run every node command below exactly, and commit source+log only. Log RED/GREEN counts, actual refusals or none, exact change and advisor residuals. Do not claim the sandbox-blocked suites passed on advisor's evidence; run them yourself.

Allowed commands for this call, authored by orchestrator (run verbatim, separately, no chain/pipe/redirection):
- node tests/ask-model-build-evidence.mjs
- node tests/ask-model-build.mjs
- node tests/ask-model-build-denials.mjs
- node tests/ask-model-build-alias.mjs
- node tests/ask-model-allow-command.mjs
- node tests/ask-model-agy.mjs
- node tests/ask-model.mjs
- git add -- tests/ask-model-build-evidence.mjs
- git commit -m "Test mixed approval refusals beside missing-file words"
- git add -f -- tools/ask-model.mjs builds/neon-approval-filenames/log.md
- git commit -m "Keep standalone approval refusals when filenames are missing"

Stop condition: after test-only commit and source/log commit with all7targetedsuites green, stop. Report hashes/counts/refusals/weakspots. If a command is refused, stop and leave edits for inspection; do not broaden grants or swap builder. This is the one fix round; the orchestrator will do one fix check after context.
