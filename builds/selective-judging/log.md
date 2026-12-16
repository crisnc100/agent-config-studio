# Selective judgment runtime

Home preference is the top-level `buildJudgment` field in `~/.agent-config-studio/review-gate/config.json`. The runtime uses `~/.claude/review-config.json` when the primary file is absent. Values are `always`, `selective`, and `off`. An absent setting grades full builds and retains the lightweight exception.

- `--build-judgment <decision.json>` takes `{kind, triggers}`. Use `full` or `lightweight` for `kind`. Each applicable trigger has a nonempty owner-attested reason. The allowed keys are `operator-request`, `irreversible-action`, `migration-integrity`, `critical-inference`, and `material-disagreement`. An empty trigger object records that none applies. The command returns the decision, its reason, and what Selective would require.
- `--build-review <declaration.json>` takes `{head, kind, triggers, criteria, gradeId?}`. Each criterion has `id`, `criterion`, `expected`, and `evidence`. Use the exact reviewed commit. Supply the real Grade ID if it was logged before the review. The review record and findings output keep the declaration, including in each slice.
- `--close <review-id> --build-evidence <evidence.json>` takes `{head, triggers, criteria, gradeId?}` in addition to the usual close arguments. Name the exact closing commit and repeat the declared IDs, criterion text and expected results. Each row also needs `observed`, `verdict`, `evidence`, and `verified: true`. The PR owner verifies that the referenced proof establishes each observed result and revisits the triggers. A late Grade uses its logged ID. Close its criteria first at the same commit and carry any eligible findings only after an independent review has received them. The build close records the reconsidered decision, proof and actual Grade reference, if any.

## Sibling check

| Check or output | Entry points and consumers | Disposition |
| --- | --- | --- |
| Home decision, triggers and reason | Planning query, initial review and close reconsideration. Review and close records retain the results. | Applied at all three. Ordinary reviews and Grade logging need no preference lookup because they carry no declared build decision. |
| Build flag dispatch and version check | Review, slices, planning query and close. Each is available through the existing capability check. Eval and incompatible command modes refuse these flags. | Applied. The slice launcher already forwards the declaration flag and value to every child. |
| Declaration and reviewer challenge | Full review, direct slices, parallel slices, code and security prompts, and fix checks of a declared review. | Applied. A fix check receives the original review's declaration as context. Empty diffs produce no review record. Ordinary plans still supply their existing context. |
| Exact, complete, verified proof and invocation | Build close before its test command, including slice closes, changes after review, and identical-tree rewrites. The close log holds the result. | Applied. The original review supplies the bar and any already-selected Grade. The existing Grade close, finding carry and recheck validate the real Grade. |
| Coverage and historical records | Manifest coverage, gate, merge, summary, standalone security, ordinary review and legacy Grade records. | No acceptance-specific coverage input is needed. Existing review and fix-check manifests still establish coverage, and existing Grade deferrals still appear as unmet criteria in the summary. |

## Grade correction checks

| Check or output | Entry points and consumers | Disposition |
| --- | --- | --- |
| Fresh declared coverage | Manifest candidate collection for push, summary, tier and merge, including mixed ordinary and declared slices, partial closes and identical-tree carry. | Applied before manifests are combined, against the checked tip. Ordinary coverage keeps its existing history and text rules. |
| Applicable Grade selection | Evidence close and later coverage lookup. Criteria, branch, repository, history and prior Grade selection identify the applicable Grade. | Applied to earlier and late Grades. Coverage rechecks the invocation so a new Grade or unresolved competing FAIL can invalidate an earlier close. Independent Grade logging and ordinary reviews keep their existing paths. |
| Waived or refuted criteria | Grade resolution at build close, coverage revalidation and acceptance summary. | Applied using the log through the applicable Grade close. Existing status validation, recheck, deferral and authorization rules govern the Grade close. Verified waived FAILs appear under unmet criteria. |
| Grade and recheck finding carriers | Existing Grade close checks carrier references. Coverage admits locally valid closes and removes candidates with missing eligible carriers until no more can be removed. | Applied to exact finding pairs with fresh, complete carrier closes. This allows self-carriers and mutually dependent slices. Partial declared closes may still contribute their own manifest when their dependencies are satisfied. Standalone security and ordinary coverage need no build dependencies. |

## Integration prerequisite

The focused regression at `review.judgment.test.mjs:601` reproduced phase 1 C4 before the runtime change. `--tier-json` exited 0 with `covered: true` while a second matching PASS Grade's blocking finding had an open carrier. The historical [recheck](phase1-recheck.json) retains its verdict.

| Check or output | Entry points and consumers | Disposition |
| --- | --- | --- |
| Applicable Grade and recheck finding obligations | Declared coverage for push, summary and merge, including slices, self-carriers and identical-tree carry. | Applied the existing close-status and exact carrier-pair checks to all applicable Grades and their rechecks before combining manifests. Clean sibling PASS Grades need no carrier. |
| Acceptance authority and ordinary coverage | Declared evidence close, Grade criteria and recheck verdicts, ordinary review and legacy coverage. | No carry changes needed. The selected Grade still supplies acceptance and invocation, and the shared coverage filter applies the additional obligations only to declared reviews. |

## Consumer integration checks

| Check or output | Entry points and consumers | Disposition |
| --- | --- | --- |
| Build mode, unset behavior and preview | Build settings panel, pack catalog, shared preview/apply endpoints, primary and legacy home config, and installed runtime decision command. | Applied through the existing allow-list, signature, no-op and backup paths. Invalid stored values show a repair state. The Review gate panel and vendor swap continue to use their own settings. |
| Planning decision and evidence handoff | Both Build variants, including full and lightweight work, then both PR review variants and the installed runtime. | Applied with capability probes, exact trigger reasons, owner verification and short evidence references. Ordinary `--plan` keeps its existing meaning. |
| Grade and independent review order | Declared branch review, slices and follow-up slices, late Grade, recheck, fix check, Grade criteria close and final review close. | Applied in both PR review variants. Real Grade criteria close at the tip with the full suite before the declared review closes with targeted tests. Phase records supply findings without coverage. |
| Installation and rollout | Build and Review gate manifests, Claude/Grok, Codex and Antigravity installs, global review instructions and existing-install guide. | Applied on supported pack paths. The update guide covers probes, Selective activation and policy rollback. Role resolution and live installation need no change. |

## Integration Grade correction checks

| Check or output | Entry points and consumers | Disposition |
| --- | --- | --- |
| Explicit unverified status | Declared close verifies observed results and evidence before choosing participant or Grade acceptance. | Applied to the standalone marker and a leading marker with an explicit separator. Concrete negative observations and prose mentioning unverified input stay within the existing evidence rules. |
| Outstanding Grade carriers | Summary and tier use the current branch. Push checks each source branch, HEAD or destination fallback. Both keep the checked branch and tree through identical-tree carry. | Applied independently of manifest selection. Declared reviews at the checked tree and reviews whose declared close reaches it supply matching Grades and rechecks. Fresh complete carriers discharge exact finding pairs. Ordinary manifests can supply coverage once the obligations clear. |
| Existing driver verdict and late Grade metrics | Both Build handoffs and both PR review variants, before agent merge. | Applied in the existing status or handoff artifact. Reuse the driver's result decision and record each late invocation once with reason, missed requirements, wait, known tokens, unique findings and human questions. Runtime approval and merge policy need no change. |
| Legacy capability preflight | Installed Build and PR review instructions for both variants, plus the operator rollout block. | Applied before probing. The isolated fixture asserts an older script is never executed. Installed supported probes still use the existing capability contract. |

## PR fix round

| Check or output | Entry points and consumers | Disposition |
| --- | --- | --- |
| Explicit proof status | Observed and evidence fields in participant and Grade-backed closes, plus previously logged declared acceptance used by manifest coverage. | Applied before the two close paths diverge and when reading acceptance records. Brackets, parentheses, emphasis, punctuation, and line breaks can mark an explicit UNVERIFIED status. Verified negative observations remain usable. |
| Fresh acceptance and matching Grade carriers | Summary, tier and each push source branch through the normal manifest path and identical-tree fallback. Applies at the declared tip and on descendant fixes. | Applied independently of which ordinary or declared manifests cover the diff. Partial declared closes can supply verified acceptance, and matching Grade and recheck findings still need complete eligible carriers. |
| Supersession and retirement | Later declared reviews for the same branch, kind, scope and approved bar, plus branches reused after integration or on unrelated history. | Applied only after a matching replacement successfully closes with the prior selection and explicit request preserved. Retirement requires incorporation of the declaration and acceptance into the trusted default branch. An ordinary close cannot satisfy or supersede a declaration. |
| Conditional grading copy | Build grid, Build detail tile and isolated Packs page tests for Off and Selective. The section and jump checks cover Build and Handoff. | Applied. Build still has the legacy-notice check and Handoff has the original four-section requirement. |
| Text-only follow-up | Both PR review skills, independent declared review, ordinary review and follow-up slices. | Applied. Ordinary text-only follow-up remains available. A changed declared tip needs refreshed acceptance and applicable closes alongside any new slice coverage. |
| Filed workflow findings | Earlier PR preflight f2 (LOW 10/100) and lightweight Claude prompt f3 (LOW 9/100). | Not handled in this round. The recorded findings remain filed. |

The targeted fix-round checks all exited 0. Runtime syntax, Packs view syntax and diff whitespace passed. Judgment passed 38 cases, coverage 20, Build judgment 5, Packs Pages 82 and workflow 111. The first retirement fixture needed a fresh ordinary review after the trusted upstream moved the coverage base. The corrected fixture verifies retirement with a fresh manifest and tests the origin-only trust boundary.

## Rule 3 exception checks

| Check or output | Entry points and consumers | Disposition |
| --- | --- | --- |
| Linked fix-check revision | Declared obligations in summary, merge tier, push and identical-tree carry. The same revision can establish ancestry or equivalent tree for a later same-scope declaration and matching Grade discovery. | Applied when the review ID, repository and ancestry link the fix-check record to the declaration. A different checkout branch can still contain the legitimate linked fix check. An unrelated check supplies no anchor. Close-time linking and manifest coverage keep their existing rules. |
| Formatted UNVERIFIED status | Shared proof validator for observed and evidence text, participant closes, Grade-backed closes and replay of recorded acceptance in coverage. | Applied to the leading status within a bounded formatting span and to Unicode whitespace around explicit separators. Negative evidence and formatting within ordinary prose remain valid. |
| Other fix-check findings | Runtime x3 and x4, workflow x1, and filed LOWs. | Not handled in this exception. Their original dispositions are preserved. |

All exception checks exited 0. Runtime syntax and diff whitespace passed. Judgment passed 40 cases and coverage passed 20. The three focused cases also passed, including the cross-branch linked check, recovery with the requested Grade and a same-scope replacement, and the unrelated-check control.

## Corrective slice fix round

| Check or output | Entry points and consumers | Disposition |
| --- | --- | --- |
| Build ancestry and matching Grade | Declaration selection, acceptance close, coverage replay, and replacement scope. Summary, tier and push use the checked branch and include the carried-from revision. | Applied through same-branch logged equivalent revisions and validated linked fix checks. Applicability does not refresh evidence or supply a manifest. Trusted upstream retirement and same-scope replacement requirements still apply. |
| Grade verdict and carriers | Grade criteria close, declared acceptance, and coverage eligibility before summary, tier and push. | Applied with existing exact-tip close and recheck checks. Deferred FAIL remains visible in the summary. A carrier still needs an eligible close at the checked tree. |
| Carry refusal diagnostics | Summary and tier use head coverage and its carried fallback. Push uses the same fallback per ref. | Applied so a carried candidate with an unmet declaration reports that obligation. The authorized descendant control now expects missing acceptance, and unrelated coverage still passes. |
| Nested explicit proof status | Participant and Grade acceptance, plus replay of recorded acceptance. | Applied to balanced leading spans and whitespace in either proof field. Negative observations remain eligible. The filed s2 normalization expansion was not handled. |

The corrective-slice targeted checks all exited 0. Runtime syntax and diff whitespace passed. Judgment passed 45 cases and coverage passed 20. The carried-refusal and deferred-verdict controls check summary, tier and push. An initial focused assertion read the push summary from stdout. The corrected assertion checks the combined fixture output because the gate writes its summary to stderr.
