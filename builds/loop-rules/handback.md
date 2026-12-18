# Loop rules handback

The four entry points total 20,208 words across both harnesses, down from 31,228 (35% fewer, measured with wc -w). The six brief parts, sibling check, acceptance triggers and review policy remain available on entry. The reduction falls short of half.

| Skill | Claude before | Claude after | Codex before | Codex after |
| --- | ---: | ---: | ---: | ---: |
| build | 6903 | 4291 | 6527 | 4053 |
| code-review | 6481 | 3306 | 4815 | 3070 |
| pr-review | 1751 | 1461 | 1725 | 1437 |
| pr | 1462 | 1244 | 1564 | 1346 |

## Sibling check

| Change | Other paths and consumers | Status |
| --- | --- | --- |
| Approved decisions, optional input and acceptance | Both build skills cover light and planned work, first and phase briefs, follow-ups, polish, fixes and resumes. The owner checks the whole plan and directly verifies uncovered visible behavior. Both handoff templates preserve decisions through replacement, thread and branch handoffs. The PR goal section consumes them. | Applied |
| Explicit intent, plans and LOW exclusions | Both code-review and pr-review skills cover original, sliced, follow-up and fix reviews. Standalone security already calls for intent and a plan. The shared review context reaches code, security and fix prompts. | Applied |
| One warning with a plan path | reviewContext handles ordinary, single-slice, security-only and fix runs. The slice parent warns once for its children. Git checks the branch diff then committed tree, preferring the branch folder on fallback. An environment plan already supplies context. | Applied. Reporting, gate, close, eval fixtures and security workers need no separate warning because they do not initiate a branch review. |
| PR facts and disclosures | Both helpers handle changed plans, branch fallback and explicit paths. Outcome and both scope aliases retain section boundaries. Decisions stays absent without that heading. Style, --check and PR creation or update use the same heading. Absent reviews require one line, in-progress and closed retain their own states. | Applied |
| Builder route and fix ownership | App and native routes keep brief restrictions. The wrapper retains its own guard and log. Headless Claude starts and resumes inside a guarded subshell, then the orchestrator records completion, failure or interruption. Both review skills send fixes to the original builder unless the seat worked directly. Advisor follows the model guide’s prohibition on orchestration. | Applied |
| Context timing | Both context-pass, code-review and pr-review skills and RUNBOOK use a single optional pass before review. Standalone context and docs slices remain available. | Applied. Runtime support for legacy docs fix checks is intentionally unchanged. |
| Default and dependency installs | Claude and Codex build, code-review rule 5 and pr-review Step 5 carry the merge ban. Code-review Step 3 sets lane tests. PR writers get the deferred heading, empty and absent cases, repo and all-repo lookup and merged PR search. The opt-in block and the acting steps agree by test. Grok uses Claude skills. | Applied. No global install default change needed. |
| Antigravity paths | Install, update and status use shippedSkills and agySkillSource for Claude entry points and Markdown references. Both Grade calls consume the installed schema. The install fixture checks the arguments, schema bytes and whole skills tree. | Applied. Non-Markdown files and native Claude and Codex copies need no transformation. Uninstall uses recorded paths. |
| Selection and launch | Both installed build entries point to selection, launch and gates beside the skill. A paused automatic pick points back to replacement in the entry. Named overrides retain their stop. | Applied. Brief and sibling text match the starting commit. |
| Review references | Both code-review entries and both PR reviews point to installed CLI and merge references. Reviewer attribution, automatic picks, named tiers, slices and fix checks use the CLI guidance. Force, routing and named exceptions retain their own rules. | Applied. No runtime change needed. |
| Close and reporting | Clean and fixed tips use lane tests. Phase reviews stay findings-only. The Grade criteria close passes the test command and requires fix-check coverage for fixed blocking or protected findings. Reports include fixed, deferred and filed scores after the fix check or extra slice. | Applied. Standalone security cannot close. |
| Assertion placement | Build prose, picker, launch, Grade, review policy and protected finding assertions read their individual files. The wrapper assertion runs independently of stale manifest counts. | Applied. Known manual failures remain outside this round. |
| Protected boundaries | Frozen review.test.mjs, ask-model, flag, installed copies and worktree wording | No edits needed. |

## Default install and reference checks

Claude build went from 4,210 to 4,291 words and Claude code-review from 3,193 to 3,306 in this round. The default skill files carry the rules even when the operator leaves global instructions off.

| Command | Exit | Result |
| --- | ---: | --- |
| node tests/run.mjs packs --jobs 4 | 0 | 30 files passed in 259.0 seconds |
| node tests/loop-references.mjs | 0 | 3 passed |
| node tests/build-builder-skill.mjs | 0 | 44 passed |
| node packs/review-gate/tests/review.skills.test.mjs | 1 | 33 passed, 4 known failures listed below |
| node packs/review-gate/tests/review.close.test.mjs | 0 | 85 passed |
| node packs/review-gate/tests/review.findings.test.mjs | 0 | 34 passed |
| node packs/review-gate/tests/review.packs.test.mjs | 1 | 18 passed, 8 failures identical by name and diagnostic to 961d9c6b (17 passed, 8 failed) |

Manual skills failures match the four approved names.

- build (claude): both cross-vendor calls use the named owner’s effort from its role or flavor and omit an empty effort
- close once: pr-review runs the optional context pass before review and closes once, at the tip, in both harnesses
- close once: pr-review runs the fix check with the context commit; build and code-review name the last phase's review
- build: both harness copies tell the orchestrator to run ask-model --record-build after a native subagent phase

The manual pack checks reject orca, review-gate requirements, skillReferences, the agy variant and family names in KNOWN-LIMITS.md. Frontmatter, raw model calls and jq checks each expect 20 skills and find 22.

## Earlier checks

Commands below ran locally. Exit 1 means the suite stopped early unless otherwise specified.

| Phase | Command | Exit | Result |
| --- | --- | ---: | --- |
| 1 | node packs/pr/tests/pr.plan.test.mjs | 0 | 1 passed |
| 1 | node tests/run.mjs packs --jobs 4 | 1 | 21 files passed, 7 unrun. Two security-only portability tests treated the plan placeholder as shell redirection. Corrected the optional argument. |
| 1 | node packs/review-gate/tests/review.security-only.test.mjs | 0 | 18 passed after correction |
| 1 | node tests/run.mjs offline --jobs 4 | 1 | roots-live 25 passed, 1 failed. Missing empty edit-root event. |
| 2 | node packs/pr/tests/pr.plan.test.mjs | 0 | 1 passed |
| 2 | node packs/pr/tests/pr.test.mjs | 1 then 0 | 45 passed, 1 fixture lacked the required section. All 46 passed after supplying it. |
| 2 | node tests/build-builder-skill.mjs | 0 | 44 passed |
| 2 | node tests/run.mjs packs --jobs 4 | 0 | 29 files passed in 300.1s |
| 2 | node tests/run.mjs offline --jobs 4 | 1 | roots-live 25 passed, 1 failed. Missing .worktrees.conf event. |
| 2 | ./verify.sh | 1 | 397s. 36 files passed. roots-live 23 passed, 3 failed on label, .worktrees.conf and corrupt registry notifications. 139 files unrun. |
| 3 | node tests/loop-references.mjs | 0 | Installer passed, then 2 passed including guard and logging outcomes. |
| 3 | node packs/pr/tests/pr.plan.test.mjs | 0 | 1 passed |
| 3 | node --test --test-name-pattern='5.3 the shared\|6.1 Grade and skill' packs/review-gate/tests/review.close.test.mjs | 0 | 2 passed |
| 3 | node tests/build-builder-skill.mjs | 0 | 44 passed |
| 3 | node tests/ask-model-allow-command.mjs | 0 | 10 passed |
| 3 | node tests/packs-pr.mjs | 0 | 87 passed |
| 3 | node packs/review-gate/tests/review.packs.test.mjs | 1 | 17 passed, 8 failed on both base ea8d1959 and final files. Stale pack, schema, harness and skill counts and KNOWN-LIMITS family names. Removed an additional family-name diagnostic from advisor. |
| 3 | node tests/run.mjs packs --jobs 4 | 0 | 29 files passed in 404s |
| 3 | node tests/run.mjs offline --jobs 4 | 1 | 36 files passed including roots-live. phase1.mjs 11 passed, 4 failed. Claude unauthenticated and Grok errored in isolated HOME during live spawn and write probes. 123 files unrun. |
| 3 | ./verify.sh | 1 | 363s. 36 files passed. roots-live 23 passed, 3 failed on read-root, .worktrees.conf and corrupt registry notifications. 140 files unrun. Home comparison also saw two new Claude project directories. |
| 3 | ACS_SUITE=offline node tests/run.mjs offline --jobs 4 | 1 | roots-live 20 passed, 6 failed on read-root, label, file change, revocation, event ordering and corrupt registry notifications. |
| 3 | git diff --check | 0 | Clean |

## Changed existing tests

- packs/pr/tests/pr.test.mjs
- packs/review-gate/tests/review.close.test.mjs
- packs/review-gate/tests/review.eval.test.mjs
- packs/review-gate/tests/review.findings.test.mjs
- packs/review-gate/tests/review.merge.test.mjs
- packs/review-gate/tests/review.packs.test.mjs
- packs/review-gate/tests/review.records.test.mjs
- packs/review-gate/tests/review.security-only.test.mjs
- packs/review-gate/tests/review.skills.test.mjs
- packs/review-gate/tests/review.tier.test.mjs
- tests/ask-model-allow-command.mjs
- tests/build-builder-skill.mjs
