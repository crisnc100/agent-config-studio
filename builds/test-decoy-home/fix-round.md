# Fix round: decoy HOME branch (one round)

Worktree: /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-test-decoy-home, branch test-decoy-home. Read builds/test-decoy-home/plan.md for the original goal, off limits and the sibling check; they still apply. The branch's work is commit 6facab1. Fix the four findings below; each goal is what must be true, the "suggested" part is only a suggestion (say before building if you see a problem with it).

## Findings (verbatim from the review and the weakening check)
1. f1 MEDIUM 35/100 (likelihood 5 × impact 7), tests/usage-seats.mjs:16 — "Moving HOME weakens the account-state regression check. REAL_ACCOUNTS still points to the inherited home, while snapshot() now defaults to procHome. A mutation forcing persistAccounts=true fails the previous assertion but passes this branch's assertion. The check at line 622 watches a different path, and deleting tmp removes the unchecked evidence."
   Goal: a snapshot() that persists account state for caller-supplied seats fails this test again. Suggested: seed accounts.json inside procHome, compare it byte-for-byte before cleanup; keep the inherited-home check too.
2. Weakening check (Sol): tests/phase2a.mjs:263-275 — the registry assertions (harness IDs and membership, model IDs and per-harness default model, defaultHarness) can now be skipped when a CLI was discoverable only under the inherited HOME (lib/harness.js:651 looks under HOME), so an empty registry passes where the parent required that CLI's row.
   Goal: those assertions cannot silently skip because of the temp HOME. Suggested: make the temp HOME see the same CLIs deterministically (e.g. fake CLI fixtures in the temp HOME's bin dir, or pass the detected set explicitly) and assert the rows unconditionally for those fixtures. Never touch the real home.
3. f2 MEDIUM 21/100 (likelihood 3 × impact 7), tests/guards.mjs:1301 — "Guard j misses userInfo aliases inside executable strings and shell scripts. Probing execFileSync('node', ['-e', 'const u=require(\"node:os\").userInfo(); console.log(u.homedir)']) returns no hits. The outer tokenizer blanks the script, and the remaining patterns require direct homedir access."
   Goal: guard j catches userInfo() stored in a variable and then .homedir, including inside node -e strings in tests; planted negative controls prove each form. Keep it simple: a plain text scan for `userInfo(` followed later in the same file by `.homedir` / `homedir }` destructuring is acceptable; `.username` alone must still pass (lib/usage/claude.js:56, tools/ask-model.mjs:528). If this needs more than a modest change, stop and say so.
4. f3 MEDIUM 15/100 (likelihood 3 × impact 5), tests/run.mjs:137 — "Real-home observation can still fail the group on concurrent writes. snapshotRealHomes() performs unguarded reads after lstat; an atomic-write temporary file can disappear between them. Fault injection reproduced ENOENT escaping reportRealHomeNotes()."
   Goal: an error while observing the real home never changes the group's exit status; it is reported as a note. Add a test in tests/run-jobs.mjs that proves it (fault injection is fine).

Also correct two overstatements Sol found in what the branch claims: "single-file runs unchanged" (the three edited tests now set their own HOME even when run alone) and guard j "any" use (its scan skips root-level scripts like verify.sh). Fix the guard's own description text to match what it scans; I will fix the commit message.

## Checks to run (exactly these, foreground, wait for each)
- node tests/usage-seats.mjs
- node tests/phase2a.mjs
- node tests/guards.mjs
- node tests/run-jobs.mjs
- node tests/run.mjs guards
- ACS_SUITE=offline node tests/run.mjs offline --jobs 4
(If the offline run fails only in tests/roots-live.mjs with event-stream timeouts, that is known machine memory pressure, not your change: say so and do not change roots-live.)

## Commit (exactly)
- git add -A
- git commit -m "Fix round: restore the accounts and registry checks, widen guard j, keep real-home observation errors as notes"

Report: each finding → what you changed (file:line) and the test that proves it; test results; and the sibling check from plan.md.
