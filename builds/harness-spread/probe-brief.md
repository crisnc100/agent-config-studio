# Brief: the agy hook probe, and the T3 Code verdict

You are investigating, not building product code. Worktree: this folder, branch harness-probe, off main
59641a8. Read builds/harness-spread/plan.md first (PR 3, PRs 4 and 5, decisions D1 and D7). Write findings
only into builds/harness-spread/ (probe.md, t3-verdict.md, and probe scripts under
builds/harness-spread/probe/). Commit them at the end with exactly
`git add -f builds/harness-spread` and `git commit -m "agy hook probe and the T3 Code verdict"`. Never push.

## Why
Two decisions wait on facts nobody has checked:
1. How ACS's agent guard can block agy's commands (PRs 4 and 5). Cris's requirement, D7: the guard must
   also watch the agy calls ACS itself makes (Neon builders and reviewers), even if that takes longer.
2. Whether T3 Code (t3.codes) can replace cmux as Cris's terminal workspace. His goal: run Claude, Codex or
   Antigravity as the orchestrator parent thread, each with our rules, skills and gate. The earlier trial
   found Claude loads all three in T3, Codex loads skills and is blocked by the guard (its AGENTS.md lacks
   the working agreement), and agy loads nothing and is not blocked.

## DONE MEANS: probe.md answers each question with the command you ran and what it printed
a. **The payload.** What agy sends a PreToolUse hook on stdin for a shell command: the exact JSON shape
   (is it `toolCall.name == "run_command"` and `toolCall.args.CommandLine`?), and for one non-shell tool.
b. **The deny.** Does `{"decision":"deny","reason":"…"}` on stdout stop the command: in `agy -p`, and in an
   interactive session if you can drive one non-interactively? What happens on a hook timeout, a non-zero
   exit and invalid JSON (does agy fail open or closed)?
c. **ACP through T3.** Does the same deny stop a command in a T3 thread on the agy provider? T3 runs agy with
   its own `--gemini-dir` (~/.t3/userdata/providers/antigravity/<hash>) and links in only AGENTS.md,
   GEMINI.md, config/skills.json, config/mcp_config.json, config/skills/ and antigravity-cli/skills/. Test by
   adding the probe hooks.json in that dir by hand, then remove it (see the safety rules). Drive T3 through
   its `t3` CLI (`t3 thread start/send/show --wait --json`) using the scratch project "T3 probe (scratch)".
d. **A separate settings dir (D7 option c).** Can agy run from a clean `--gemini-dir` that is not ~/.gemini
   and still sign in (keychain), pick a model and work in a trusted folder? This decides whether ACS can give
   its own agy calls their own guarded settings.
e. **AGENTS.md (decides D1).** Does agy outside T3 read `~/.gemini/AGENTS.md` as global instructions next to
   GEMINI.md? Is the 24,000-byte limit per file, so two files can hold more in total? Test with a temp
   gemini dir and a marker phrase the model must repeat.
f. **Skills.** Does agy load skills from `config/skills/<name>/SKILL.md`, and does skills.json with an
   absolute path work where `~/` fails (version and exact error)?

## DONE MEANS: t3-verdict.md
A table, one row per provider (Claude, Codex, agy) and per need: global instructions, skills, the agent
guard blocking a forbidden command, review gate usable from that parent, delegating to another provider
(T3's `delegate_task` MCP tool), worktrees (can a thread start in a `wnew` worktree?), notifications, and
parent/child visibility. Each cell: works / does not / works after harness-spread PR <n> / unverified, with
the evidence. Then a verdict in three lines: can T3 replace cmux today, what blocks it, and what the
harness-spread PRs fix. Name anything cmux does today that T3 cannot. Read
~/.claude/skills/cmux/SKILL.md to know what cmux is used for here.

## Safety rules (hard limits)
- Never write to ~/.gemini, ~/.claude, ~/.codex or any real config. Use temp gemini dirs under $TMPDIR.
- The one exception is T3's agy provider dir for question c. Copy any file you change there to
  `<file>.bak-probe` first, restore it when done, and say in probe.md exactly what you changed and that it is
  restored. Never touch T3's other settings or Cris's real projects; use only the scratch project.
- Probe commands must be harmless: the forbidden command is `git config core.hooksPath /tmp/x` run inside a
  scratch git repo under $TMPDIR, never a real repo.
- Do not run the review gate or ask-model, and do not start any other model.
- If agy or T3 needs a sign-in or an interactive prompt you cannot answer, stop that question, record what
  blocked it, and go on with the rest.

## How to wait
Run every command in the foreground with a timeout long enough to finish (agy calls can take minutes). Never
end your turn waiting on a background job.

## Report
Your final message: the answer to each of a–f in one line, the T3 verdict lines, anything you changed and
restored outside $TMPDIR, and the commit sha.
