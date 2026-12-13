# T3 Code as the terminal workspace: verdict, 2026-12-13

T3 Code server 0.1.16, agy 1.5.14. Only agy threads were run: the brief forbids starting other models, so
no Claude or Codex thread was run. Claude and Codex cells come from the earlier trial named in
probe-brief.md ("Claude loads all three in T3, Codex loads skills and is blocked by the guard, its
AGENTS.md lacks the working agreement") or say unverified. Evidence is in probe/results/; probe.md has
the commands. No review-gate run was made from any T3 thread.

## Verdict

1. **Can T3 replace cmux today?** No.
2. **What blocks it:** agy as a parent has no global instructions and no guard in T3. And a thread started
   on a path inside an existing worktree runs in the project's main folder, not the worktree (recorded for
   agy; it is T3 that picks the folder).
3. **What the harness-spread PRs fix:** agy's instructions (PR 1, PR 6), its skills (the agy skills PR,
   #147) and its guard (PR 5, which reaches T3 only with PR-T3 upstream or a hooks.json ACS writes into
   T3's provider dir); Codex's missing agreement (PR 6). None of them fixes the worktree gap; that needs T3
   to change, or the workflow to use T3's own `--worktree` (made under ~/.t3/worktrees, outside wls/wnew).

## Table

| Need | Claude | Codex | agy |
|---|---|---|---|
| Global instructions | works (earlier trial) | partly: its AGENTS.md lacks the working agreement (earlier trial; plan.md drift list); full after PR 6 | does not: `results/t3-caps.json` "Global instruction file contents: NONE" (no ~/.gemini/GEMINI.md exists to link). After PR 1 and PR 6: unverified until T3 is seen linking the new file |
| Skills | works (earlier trial) | works (earlier trial) | partly: built-ins plus one skill from config/skills (`t3-caps.json`); skills.json entries with `~/` fail (probe.md f). After the agy skills PR (#147): unverified |
| Agent guard blocks a forbidden command | works (earlier trial) | works (earlier trial) | does not today: `results/t3.txt` thread 2, the command ran (core.hooksPath `/tmp/x`). A deny hook in T3's provider dir blocks it (thread 1). After PR 5 plus PR-T3, or plus ACS writing that dir: unverified |
| Review gate usable from that parent | unverified (no gate run recorded) | unverified | unverified; today agy has no gate rules in T3 (no GEMINI.md) |
| Delegate to another provider (`delegate_task`) | unverified | unverified | the tool is offered (`t3-caps.json`: `mcp_t3-code_delegate_task`), and `orchestrator_capabilities` reports `canRunCrossProviderChildTask: true` for codex, claudeAgent and antigravity (`t3-orchestrator-capabilities.json`). Not exercised: unverified |
| Thread starts in an existing worktree | not run (brief) | not run (brief) | does not: `results/t3.txt` thread 3 was started on `<probe>/t3/scratch-wt/feat-x` (made with `git worktree add`); `pwd` and `git rev-parse --show-toplevel` both printed `<probe>/t3/scratch`, the main folder. `--worktree <ref>` does start in a worktree, one T3 makes under `~/.t3/worktrees/<project>/` (`t3-caps.json` cwd, first round) |
| Notifications | unverified | unverified | unverified |
| Parent/child visibility | unverified | unverified | advertised, not exercised: the capabilities include `parentThreadId`, `threadManagement`, `asyncPolling`, `incrementalThreadRead` |

Also seen: the one thread that reported its mode (`t3-orchestrator-capabilities.json`) ran in
`full-access`; in such a thread nothing but a hook stands between agy and a command. Whether that is T3's
default for every thread was not checked.

## What cmux does today that T3 cannot (from ~/.claude/skills/cmux/SKILL.md)

- Run agents in panes inside existing `wnew` worktrees, one workspace per branch, beside a plain shell.
- Read another agent's screen (`read-screen`, `capture-pane`) and type into it (`send`, `send-key`); T3 offers
  only messages to threads.
- Hook events from every agent into one stream (`cmux` hooks for Claude, Codex and agy), used to watch
  agents without polling.
- Sidebar status, progress, log lines and attention flashes (`notify`, `set-status`, `set-progress`,
  `trigger-flash`); T3's equivalents were not tested.
- Browser panes driven by the agent (`cmux browser …`); T3 has `t3 browser` (headless), not compared.
