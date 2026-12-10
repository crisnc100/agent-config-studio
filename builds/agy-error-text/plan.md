# Plan: a failed Antigravity build says why (one PR)

Evidence (2026-12-10, builder-intent eval): Neon builds ended twice with only "agy builder failed (exit 3). Inspect the worktree before retrying because edits may remain." and no cause; the run's stderr.log artifact held nothing more. tools/ask-model.mjs ~2190 builds the --build message without agy's output, while the read-only path (~2191) already appends `tail(r.stderr || r.stdout)`.

Outcome:
1. When an agy --build call fails for a reason other than the print timeout, the message (stderr and --json error) carries agy's own error text the way the read-only path does: the AGY_ERROR line when there is one, else the same tail() of stderr/stdout. The "Inspect the worktree…" sentence stays.
2. Nothing new leaks: the same tail() the read-only path uses, with the same length cap and redaction (if any).

Out of scope: the timeout message (#138), other vendors, exit codes.
Builder: opus (medium), rotation pick; native subagent. HEAD_BEFORE bf9e852.
