Review ID: 2026-12-01-00-10-03-d233a3
Reviewer: codex-gpt-6.1-sol-xhigh
Branch: agent-build-command → origin/main
HEAD: 28ab6cbd6d0192ab58033d00793e55c829458b7c
Reviewed against: Delivers one command for non-Claude builders: ask-model --build now runs codex (gpt-*) families as well as agy, via codex exec --sandbox workspace-write with stdin closed, MCP off, the shared native-build process handling, a codex build result (completed only on exit 0 + turn.completed + no turn.failed + non-empty answer; threadId top-level; declined commands listed as denied but not failing), --resume <thread-id> for codex builds, --allow-command refused for codex, claude --build refused. The Claude build skill dispatches codex builders through this command; docs/README updated. Out of scope: agy build behavior and refusal parsing, read-only/investigate/x-search modes, the context-pass writer's raw codex exec, live model calls.
Security: mythos (claude-mythos-5-2) — ran, 2 findings
Findings: 5 (plus 0 disputed, 0 could not be located)

## HIGH
- none

## MEDIUM
- [tools/ask-model.mjs:622] Resume can lose the workspace-write sandbox. The installed codex 0.171.0 reconstructs resume permissions from the current invocation’s configuration. A read-only default blocks callbacks from editing; danger-full-access removes the promised confinement. See the [Codex resume implementation](https://github.com/openai/codex/blob/rust-v0.171.0/codex-rs/exec/src/lib.rs#L1554-L1578). (id f1)
  Score: MEDIUM 35/100 (likelihood 5/10 × impact 7/10)
  >     const start = resume === null ? ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write'] : ['exec', 'resume', resume, '--skip-git-repo-check'];
  → Pass --sandbox workspace-write before the resume subcommand, and test with a differing default sandbox configuration.
- [tools/ask-model.mjs:116] Malformed resume identifiers can silently start fresh builds. This expression accepts truncated IDs and names such as missing-thread. Codex 0.171.0 treats non-UUID values as thread names and starts a new thread when none matches; the wrapper then reports completed:true without verifying continuity. See the [Codex fallback](https://github.com/openai/codex/blob/rust-v0.171.0/codex-rs/exec/src/lib.rs#L1078-L1114). (id f2)
  Score: MEDIUM 21/100 (likelihood 3/10 × impact 7/10)
  > const THREAD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/;
  → Require a valid thread UUID and reject resumed results whose threadId differs from the requested identifier.

## LOW / Info
- [tools/ask-model.mjs:2212] Startup failures discard their actionable diagnostics. When codex exits before emitting turn.failed, its stderr is neither forwarded nor included in the result. The caller receives only the exit code, hiding configuration, authentication, or initialization errors. (id f3)
  Score: LOW 9/100 (likelihood 3/10 × impact 3/10) — filed, no close status needed
  >         : r.code !== 0 ? `codex builder failed (exit ${r.code})${stream.failed ? `: ${stream.failed}` : ''}`
  → Include a bounded stderr tail when no turn.failed message is available.
- [tools/ask-model.mjs:621] `--resume` runs the codex builder without pinning any sandbox, on the strength of a claim nothing in the repo verifies. The fresh path passes `--sandbox workspace-write`; the resume path passes none and relies on "a resumed session keeps the sandbox it started with". No probe or test backs that (the fake codex ignores sandboxing), and the same claim is repeated in docs/neon-builder.md:77 and the Claude build skill. Unverified — my recollection of codex is that a resumed exec session takes its sandbox from the current config, not from the stored session. If so, a resumed build's sandbox is whatever `~/.codex/config.toml` resolves to. Either way ask-model does not enforce workspace-write on resume, and it accepts any well-formed thread id, not only one an earlier build in this worktree reported. Harmed principal: the operator, whose mistaken or prompt-injected builder would run a resumed turn with full disk access (and network, which this machine's `[sandbox_workspace_write]` already turns on) while the result still reports an ordinary native build. Checked this session: `~/.codex/config.toml` sets no top-level `sandbox_mode`, so today a resume resolves to read-only or workspace-write and nothing escalates. The base skill ran the same raw `codex exec resume` without `--sandbox`; this branch re-implements it in new code behind a new public flag. (id s1)
  Score: LOW 7/100 (likelihood 1/10 × impact 7/10) — filed, no close status needed
  >     // A resumed session keeps the sandbox it started with; `codex exec resume` takes no --sandbox.
  → Pin the sandbox on the resume argv as well, e.g. `-c sandbox_mode="workspace-write"` (the path already passes `-c` overrides), and confirm with one live probe what sandbox a resumed session really gets. Until a probe confirms it, drop or soften "keeps its sandbox" in the comment, docs/neon-builder.md and the skill.
- [tools/ask-model.mjs:2107] The codex build's "private" result file sits inside the sandbox's own writable area. It is created under `os.tmpdir()`, and codex inherits the same `TMPDIR`, which workspace-write treats as writable by default (this machine's config sets neither `exclude_tmpdir_env_var` nor `exclude_slash_tmp`). The sandboxed builder can therefore find `acs-codex-build-*/last-message.md` (reads are unrestricted) and replace it with a symlink before the turn ends. Unverified — if codex's unsandboxed parent process writes the `-o` file by following symlinks, the last message lands in any file the operator can write (`~/.zshrc`, a hook in the linked worktree's Git folder), which is a write outside the sandbox with model-chosen content. ask-model then reads the path back with a plain `readFileSync`, with none of the `O_NOFOLLOW`, owner or link-count checks `agyBuildAfterCall` applies to the agy log. Harmed principal: the operator, via a builder steered by injected repository content. It needs an injection written specifically for this layout, which the threat model puts out of scope (builders are honest). The base skill's `-o "$PHASE_RESULT"` inside the worktree had the same exposure, so this is a hardening note, not a new hole. (id s2)
  Score: LOW 8/100 (likelihood 1/10 × impact 8/10) — filed, no close status needed
  >     try { codexTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-codex-build-')); }
  → Create the result folder outside codex's writable roots (for example under `~/.agent-config-studio/`, which is neither the worktree nor TMPDIR, checking it is not listed in `writable_roots`), and read the result back with `O_NOFOLLOW` plus the owned regular-file check the agy log uses.
