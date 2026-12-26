# Lookup decisions

- Resolve full close ids with the commit peel used by the old existence check. Preserve the order of log records, including duplicate heads. Keep the existing direct checks for symbolic arguments.
- Walk only tips used to filter closes. Check the parent frontier before caching a walk, including the shallow boundary. If the output exceeds the buffer, discard it and ask merge-base for individual pairs. Missing review heads can still fail the descent test without making a foreign review fatal.
- Batch the exact commit list from rev-list, including merges and reverted paths. Git diff-tree --stdin silently accepted a missing object in a local probe. Require an empty NUL field before each commit id, verify all inputs appear and fall back to per-object reads on missing headers, invalid encoding or buffer overflow.
- Cache literal tree entries by full commit id and path. Batch only the follow-up checker’s pinned-test blobs in tree order, with exact header, size, terminator and output-length checks. Keep standalone commit checks on their per-file reads.
- Compare the same worktree and frozen HOME within each pair. Time three alternating baseline and candidate runs, then count git calls separately with a private shim per tip. Compare stdout bytes and exit status on all four pairs. Verify the log length, worktree status and tip before and after each command. The override case adds one synthetic push record to a separate frozen copy.

## Sibling check

- Applied commit resolution and history walks in completeCloses for manifestCover (summary, tier, carried coverage and push gate) and the gate's last-complete-close fallback. Status filtering and tip/latest ordering remain with their original callers.
- Applied full-id ancestry memoization in Grade rechecks, carried finding validation, close equivalence, phase findings, fix checks, default/coverage bases, manifest and carried coverage, and statusClose. currentPath uses a symbolic HEAD so it still checks Git directly. A missing object is not an ancestry answer for a strict close.
- Applied linked-close resolution to statusClose for deferred and pre-existing findings in covered summaries, including the carry base. The direct --deferred lookup has no coverage filter and needs no ancestry query.
- Applied commitPaths batching to followupPaths for manifestCover. The gate also uses commitsIn to select pushed commits, without asking for paths. Its independent range calculation needs no change.
- Applied full-id tree caching to manifest extraction, close checks, fix-round state, changed-file states and coverage evidence. Tree equivalence for rewritten heads uses its separate treesOf batch and treeOf probe.
- Applied entryAt caching to mode, text and comment checks. Applied pinned-test batching to checkCommitRange for branchLane and manifestCover's atTip. The context-pass skill's checkCommit keeps individual blob reads and the original failure diagnostics.
