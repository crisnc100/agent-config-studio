# Missing approval filenames are ordinary missing-file errors

## Outcome

An ERROR reading a missing approvals.md or consent-form.txt is not-found rather than a permission refusal. Actual approval-required and consent-required ERRORs still fail the build as approval-required.

## Scope

One small PR: tests and the approval/consent branch only. The branch starts at current main dece9cc (#126), with #124/#125 included. Neon is explicitly named, resolved at its builder-role high effort. Lightweight settled correction: no new classifier rule or security wall, no advisor, no extra implementation phase. Installed PR correctness/security review independently checks the acceptance bar and test-only commit.

## Phase

Append regressions in existing evidence tests and run them RED before editing production. Commit tests alone. Then make the bounded approval-vs-existing-not-found correction, run ask-model tests, record results and commit source/log separately. Orchestrator verifies final diff and independently reruns regressions against the base, then runs installed pr-review: code/security together, one fix round if needed, context once, one fix check, full offline gate at frozen tip, close, push, checked PR description, CI green, needs-human. Never merge. Full offline gate placement remains Mini plus four host-specific laptop files, preserving the existing HOME guards.

## Acceptance criteria

C1 Two missing-file ERROR fixtures, one naming approvals.md and one consent-form.txt, fail on dece9cc and pass after the fix. Verify clean answer, no refusal exit, empty denial list and not-found action classification.
C2 Actual approval-required and consent-required ERROR fixtures remain refused, with exit4, no answer, expected denial entry and approval-required classification; missing-file terms in a filename cannot cause that result.
C3 Every other agyRefusal branch stays byte-identical and retains precedence, including deny-rule, permission-denied, explicit DENIED/user-denied. No alias, stream aggregation, model-proof, auth, read-only wall, grants or wrapper behavior changes.
C4 Existing assertions stay unchanged; additions go in a TEST-ONLY commit checked by the independent PR reviewer. All ask-model build tests and registered offline gate pass; installed review closed at tip, all CI checks green, needs-human, no merge.
C5 Record actual Neon calls, any refused action, any fix round, elapsed time and any replacement. Earn one of five only after review closes without replacing Neon; served-model identity stays unverified.

## Out of scope

Other agyRefusal branches and the rest of the refusal pipeline. No new detection vocabulary, categories, wrappers, settings, usage policy, sandbox, benchmark or new permission probe. Any changed decision logic must reach the advisor before implementation; the recorded advisor read selects a filename-word shape refinement within the approval branch only. No agent merges.
