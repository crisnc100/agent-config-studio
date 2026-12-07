# Continue: decoy HOME build (your earlier stop is answered)

Read builds/test-decoy-home/plan.md first: it is still the brief (goal, read-first, off limits, sibling check, report). Your earlier session's uncommitted work is in this worktree (tests/run.mjs, tests/usage-seats.mjs, tests/phase2a.mjs, tests/models-agy.mjs, tests/SUITE); keep it and continue from it.

## Decision on your stop: Option B
Keep tests/run.mjs group-name-agnostic; do NOT set ACS_SUITE in run.mjs. The offline group is run the way CI runs it: `ACS_SUITE=offline node tests/run.mjs offline --jobs 4` (.github/workflows/ci.yml:74-85). Replace the bare offline command in your checks with that one. The phase1 live run you saw was the wrong command, not a leak to fix.

## Remaining work
1. Run the offline group with the decoy runner (command below) to get the full leak list; fix each leaking test by giving it its own temp HOME, the way you fixed usage-seats, phase2a and models-agy. Same stop rule: more than 5 files that legitimately need the real home → stop and list them.
2. tests/guards.mjs: the homedir guard (any `userInfo().homedir` / `getpwuid` in source or tests fails; `.username` is fine).
3. tests/run-jobs.mjs: the negative control (a fixture file that writes into $HOME turns the run red, naming the file).
4. The two commits from plan.md, in order. Commit 1 = the leaking-test fixes and SUITE serial cleanup; commit 2 = run.mjs, the run-jobs negative control and the guards.mjs guard.

## Checks to run (exactly these, foreground, wait for each)
- node tests/run-jobs.mjs
- node tests/guards.mjs
- node tests/phase2a.mjs
- node tests/models-agy.mjs
- node tests/usage-seats.mjs
- node tests/run.mjs guards
- ACS_SUITE=offline node tests/run.mjs offline --jobs 4

## Commits (exactly)
- git add -A
- git commit -m "Give leaking tests their own temp HOME"
- git commit -m "Run each test file in its own decoy HOME and fail on anything left in it"
(`git add -A` stages builds/test-decoy-home/continue.md too only if it is tracked; leave builds/ out of your commits otherwise.)

Report as plan.md says, including the full leak list, the trade-off sentence and the sibling check.
