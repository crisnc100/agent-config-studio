# Plan: closes and test runs never hang silently or hide why they failed (one PR)

Outcome:
1. review.mjs --close runs its test command with a time limit (default 45 min, home config/env only); on timeout the command and every process it started are stopped and the close fails naming the limit.
2. The close prints a log path at start that receives stdout and stderr as they arrive; on failure it prints the last ~40 lines of the combined output and the log path (stderr noise no longer hides the stdout failure).
3. tests/run.mjs gives every test file a time limit (default 10 min, --file-timeout / ACS_TEST_FILE_TIMEOUT) in serial and --jobs modes; a file past it is stopped with its children and reported as failed.
4. Test files and the close's command get stdin from /dev/null, so nothing waits on input.
Sibling: the review-time verify run gets the same limit and group stop; its result shape is unchanged.

Out of scope: what the close checks (coverage, statuses, tiers), the push gate, merge.mjs, tests/SUITE membership, CI timeouts, killing leftover background processes after a test command that exits normally.

Builder: opus (medium), test-first. Field reports: 4ca70a, c52e96.
