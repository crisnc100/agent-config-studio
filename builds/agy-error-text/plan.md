# Plan: a failed Antigravity build says why (one PR)

Evidence (2026-12-10, builder-intent eval): Neon builds ended twice with only "agy builder failed (exit 3). Inspect the worktree before retrying because edits may remain." and no cause; the run's stderr.log artifact held nothing more. tools/ask-model.mjs ~2190 builds the --build message without agy's output, while the read-only path (~2191) already appends `tail(r.stderr || r.stdout)`.

Outcome:
1. When an agy --build call fails for a reason other than the print timeout, the message (stderr and --json error) carries the status code from agy's own `AGY_ERROR: {json}` line (status or short_error only when it is a bare code, plus `(code N)` from error_code). The "Inspect the worktree…" sentence stays. Without a qualifying line, today's message is unchanged.
2. Nothing new leaks: build mode keeps agy's raw output out on purpose (#122: sign-in/keychain diagnostics, file contents and model text; pinned by the auth-diagnostic-canary tests), so no free text or raw stderr tail is shown. Quota reset times stay out because they only appear as free text.

Out of scope: the timeout message (#138), other vendors, exit codes.
Builder: opus (medium), rotation pick; native subagent. HEAD_BEFORE bf9e852.
