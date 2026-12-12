# Builder brief, round 2: PR 1, resume after your stop

Your stop was correct. Everything in builds/proportionate-review/brief-1.md still applies; read it again. The orchestrator's decisions on what you raised:

1. **Approved: a test-only contract update, first, in its own commit or commits.** Change only the existing assertions that pin the old process:
   - review.skills.test.mjs:563 ("slice its files at the tip");
   - review.skills.test.mjs:541 (FIX before CONTEXT);
   - pr.test.mjs:370 (section order and style failures);
   - and any others you find pinning the same old wording.

   Rewrite each one to pin the new contract, as you proposed:
   - every fix-check deferral requires a reason;
   - only a HIGH introduced by the fix gets one more look;
   - the context pass is optional and runs before review, and the post-fix `--focus docs --context-commit` flags are kept;
   - there is one close at the tip;
   - the PR description may reorder or omit style sections, but visible deferred scores, the reviewer and security lines, unmet criteria and changed existing test paths are still checked.

   Each commit message names every changed assertion and the behavior it still guards. Never weaken what an assertion protects beyond what the new contract changes, and leave packs/review-gate/tests/review.test.mjs untouched. Then build the code and skill changes test-first against these new assertions plus your new tests.
2. **Your two disagreements with Fable are accepted:** keep targeted tests for docs-only closes, and keep `--focus docs --context-commit`.
3. **OWNS now also includes** packs/review-gate/instructions/review-gate.md and any other shipped copy of these review-gate instructions. Update them to match.

STOP still applies for anything else outside this brief.

## Round 3 note
The orchestrator committed your test-only contract update. Your sandbox cannot write this worktree's git metadata. Do not try to commit: build the rest of PR 1 (code, skills, instructions, docs, new tests), leave every edit uncommitted, and the orchestrator commits it. Report as brief-1.md asks, with the sibling check.
