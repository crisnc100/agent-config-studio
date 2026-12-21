---
name: advisor
description: "Bring in a stronger or cross-vendor brain for scope and direction before committing — a second brain for the codex seat, not a code reviewer. Use at scope-shaping moments (what to build, how far, which architecture, what to cut) or when the user asks for 'the advisor's take' / 'an advisor read'. The advisor comes from the `advisor` role in ACS (Models → Roles); methods: advisor (the role's family, the default) | second (the role's second opinion) | both | a family the user names. Returns a scope verdict, advisory deltas, and ONLY the questions a human must decide."
---

# advisor — a stronger brain on scope, on demand (Codex seat edition)

The Codex seat runs the session. When the model guide says the current family never orchestrates, the seat handles inline work and hands builder work to a sub-orchestrator. That makes it the wrong brain to grade its own
direction. At a **scope-shaping moment** — what to build, how far to go, which architecture, what to cut — this
skill brings in an outside consultant from the `advisor` role, reads back an objective verdict, and asks only the
questions that cannot be answered by looking. The seat stays in charge; the advisor advises.

This is NOT a code review (`code-review`), NOT an evidence investigation, and NOT the Bounce inside `build` (Bounce
attacks a written `plan.md`; advisor shapes scope *before or outside* a formal plan). It is the consult you'd buy
before committing a direction.

## When to use / not

**Who calls it.** Only an orchestrator, and only through the architect. The orchestrator sends its questions to the
architect first; the architect answers them from the operator's intent, decisions and the brief, or approves the call
and adds that intent and those decisions to the advisor's brief. When no architect exists, the orchestrator is the architect.
The advice goes back to whoever asked, and the architect presents it to the operator. Implementers never call it.

Use when: about to commit to a non-trivial direction (scope, architecture, cut lines, sequencing); the user asks for
it ("what would the advisor say about this scope?", "get an advisor read"); a `build` phase feels mushy and the spec
doesn't determine the call (the orchestrator sends its questions to the architect, who answers them or approves the
consult).

Don't use when: the direction is already determined by the spec, the repo, or the user's explicit words (never buy
advice on a settled question); or for mid-build mechanical choices (that's the implementer's callback, answered by
the seat).

## Method selection

Resolution order: **spoken choice → the `advisor` role in ACS**. The role is the durable setting; change it in
ACS → Models → Roles, never here. A different vendor than this seat is the most useful advisor; when the role's
family shares this seat's vendor, prefer its second opinion if that is from another vendor, and say which ran.

| Method | Model | When |
|---|---|---|
| `advisor` | the `advisor` role's family (`model-id --role advisor`) | **The default.** Scope verdicts, direction, what-to-cut judgment. |
| `second` | the role's second opinion (`altId`, `altEffort` from `model-id --role advisor --json`) | When the user names it, or the role's family shares this seat's vendor. |
| `both` | both, blind, in parallel, no seat context | When the user says "both". Resolve factual disagreements against the repo yourself; present judgment disagreements to the user steelmanned, both sides — never pick the winner. |
| `<family>` | that family (`model-id <family>`; effort `.flavor.effort` from `model-id --flavor <family> --json`, none when unset) | When the user names one. |

If the chosen advisor cannot run, report the advice as **NOT RUN** and offer the other method to the architect, which
approves it or not — never substitute a model silently.

## Step 1 — Build the advisory brief (the quality lever)

The advisor has zero session context. A thin brief produces generic advice; do not skip this. Read
`model-id --flavor <family>` for each family that will answer, then write `advisor-brief.md` (in the task folder, e.g. `builds/<slug>/`, else a scratch dir) with:

1. **THE ASK** — what the user wants this session, in their terms, with the operator's intent and decisions the
   architect added when it approved the call. One paragraph.
2. **WHAT WE KNOW** — conclusions from the codebase and conversation (never raw file dumps). Include what already
   exists that overlaps.
3. **CURRENT DIRECTION** — what the seat intends to do, stated as a position the advisor can attack.
4. **DECISIONS IN PLAY** — the 1–4 specific calls the advice should land on.
5. **READ FIRST** — absolute paths to the few files that ground the decision. Every method can read the repo; point
   it at the right places so it doesn't ask questions the code answers.

When `model-id <family>` prints a `gemini-…` id, that advisor has no shell and reads only the repository you call from.
Put the evidence in the brief itself: the output of any command that matters, and excerpts of READ FIRST files outside
the repository.

## Step 2 — Invoke

Run the block from the repository the advice is about: the advisor works in that folder, wherever the brief is.

```bash
METHOD=advisor                                  # advisor | second | both | the family the user named
DIR="<absolute path of the folder holding advisor-brief.md>"
CONTRACT="${CODEX_HOME:-$HOME/.codex}/skills/advisor/advisor-contract.md"
{ printf 'Read %s/advisor-brief.md, then the READ FIRST files it names. ' "$DIR"; cat "$CONTRACT"; } > "$DIR/advisor-prompt.md"
{ printf 'You have no shell here and cannot run commands or tests, whatever the contract below allows. Judge from this brief and the files you can read in this repository, and name what you could not verify.\n\n' &&
  cat "$DIR/advisor-brief.md" && printf '\n\n' && cat "$CONTRACT"; } > "$DIR/advisor-prompt-no-shell.md" ||
  rm -f "$DIR/advisor-prompt-no-shell.md"     # no half prompt and no stale one: ask-model then refuses with exit 64
ask_advisor() {
  local who family
  case "$1" in
    advisor) who=(--role advisor)
             family=$(model-id --role advisor 2>/dev/null | sed 's/^family=//; s/ .*//') ;;
    second)  who=(--role advisor --second)      # its alt at its altEffort; none set: no effort flag
             family=$(model-id --role advisor 2>/dev/null | sed 's/.* alt=//') ;;
    *)       who=(--family "$1"); family=$1 ;;
  esac
  # The id only picks the mode; when this lookup fails, ask-model says why and exits 64.
  if [[ "$(model-id "$family" 2>/dev/null || true)" == gemini-* ]]; then
ask-model "${who[@]}" --prompt-file "$DIR/advisor-prompt-no-shell.md"
  else
ask-model "${who[@]}" --investigate --prompt-file "$DIR/advisor-prompt.md"
  fi
}
if [ "$METHOD" = both ]; then
  OUT=$(mktemp -d "${TMPDIR:-/tmp}/advisor.XXXXXX")
  for m in advisor second; do
    ( ask_advisor "$m" > "$OUT/$m.out" 2> "$OUT/$m.err"; echo $? > "$OUT/$m.exit" ) &
  done
  wait; grep . "$OUT"/*.exit                    # each side's exit code, and where its .out and .err are
else
  ask_advisor "$METHOD"
fi
```
`ask-model` picks the CLI from the model id (a fresh session, no seat context), keeps MCP out, and checks the
answering model where the CLI reports one. **`--investigate` gives the advisor a shell** to verify things. It is told
never to change files, and ask-model reports any change to the work tree. The shell runs inside its CLI's own sandbox:
claude's Bash sandbox, with none of your Claude Code settings loaded (commands write only to the work tree and the
temp folder, reach no network host, and never run outside it), grok's `strict` profile on Linux (commands read the work tree and system paths, write the work tree and
temp folders, and reach no network), or codex's own. Where that sandbox can't run (a platform other than macOS or
Linux; grok on macOS, where its sandbox can't block a command's network; grok on Linux without Landlock), ask-model
refuses with exit 4 and runs nothing. The advice is on stdout; one stderr line names the family, id, effort and mode.

**A `gemini-…` advisor gets no shell.** It runs through Antigravity's `agy`, whose commands no sandbox ask-model can
check would confine, so ask-model refuses `--investigate` for it. The block above calls it without that flag, on a
prompt that holds the whole brief and says it cannot run commands. The mode is chosen for each advisor separately, so
`both` can mix the two.

Branch on the exit code:

- **0** — the advice. Take it to Step 3.
- **2** — another model answered. Abort, tell the user, and never present another model's output as the advisor's.
- **3** — that family's CLI is not installed: report the advice as **NOT RUN** and offer the other method to the
  architect, which approves it or not.
- **4** — the call failed; the reason is on stderr (see the sandbox gate below). There is no advice to use, and
  no fallback to another model or mode.
- **5** — files changed during the call. ask-model names them on stderr and reverts nothing: tell the user which
  files changed, and never revert them yourself. The advice is still printed.
- **64** — the role or family does not resolve: stop and tell the user to set the `advisor` role in ACS → Models →
  Roles. When stderr says `cannot read --prompt-file`, the brief or the contract could not be read instead: fix `DIR`
  or the missing file and run the block again.

When the stderr line names a `gpt-…` id, the advisor shares this seat's vendor: say so in one line with the verdict.

For `both`, the block runs each advisor as its own background job, with its output kept outside the repo (a file the
other job writes there would show as changed), and prints each `.exit` file with its code.
Each `.err` file's first line names the family that answered: label each answer with it. A file changed during
`both` shows in both reports; say so rather than guessing which advisor changed it.

### The sandbox gate — read this before the first call fails

Codex's own sandbox blocks network for the commands it runs, and `ask-model` (with the CLI it starts) is one of those
commands. Under the default `workspace-write` sandbox the advisor call **fails** (exit 4), with this signature on
stderr for a claude advisor:

```
ask-model: claude returned an error: API Error: Unable to connect to API (ENOTFOUND)
```

**Branch on ask-model's exit code, and never pipe the call** — piping the output (e.g. `| head`) masks the failure
as exit 0.

For a `gemini-…` advisor the cause differs: `agy` runs inside a macOS sandbox of its own, which cannot start inside
Codex's. ask-model exits 4 saying `this process already runs inside a sandbox`.

When you see either, the advisor did not run. Do not report its "advice." Either:
1. Re-run the command with **escalated permissions** (unsandboxed) — the least-privilege path; Codex asks the user
   to approve that one command; or
2. Report the advice as **NOT RUN**, say the chosen advisor was unreachable, and offer another method to the
   architect, which approves it or not; run it only once approved.

If `~/.codex/config.toml` sets `[sandbox_workspace_write] network_access = true`, the call just works with no
escalation, except for a `gemini-…` advisor, which still needs it.

## The advisor contract (embedded verbatim in the prompt)

```
You are an outside consultant advising the team running this session. You have NO attachment
to the current direction and no stake in being agreeable. Be objective: if the direction is
right, say so briefly and stop — do not manufacture concerns to look thorough.
You may run commands and tests to verify your advice, but never change any file; if
something should change, say so in ADVISORY.

Deliver exactly three sections:

1. SCOPE VERDICT — one line: right-sized | over-built | under-scoped | wrong problem — and why.

2. ADVISORY — the specific changes you would push for, each with the why and the risk it
   removes. Include what you would CUT. Flag anything that is building for an imagined
   future instead of the stated outcome, and anything the stated outcome needs that is
   missing. Ground claims in the files you read (file:line where it matters).

3. QUESTIONS — only questions that are genuinely undecidable from the repo and this brief.
   THE LOOKUP TEST: if the answer can be found by reading code, running a command, or
   re-reading the brief, it is not a question — it is homework; answer it yourself inside
   ADVISORY instead. Surviving questions are decision-forcing: tradeoffs, priorities, and
   risk tolerance that only the human owns. Max 5. Each question carries your recommended
   answer so the human can reply in one line. If nothing survives, write exactly:
   "No real questions — the scope is determined."
```

## Step 3 — Bring it back (validate, don't relay)

The seat is not a courier. Before showing the user anything:

1. **Validate** each advisory point against the repo and conversation — adopt what's real, push back on
   opinion-flavored noise, note where the advisor lacked context you have.
2. **Screen the questions** with the same lookup test. If a question IS answerable from the repo, answer it yourself
   and drop it — an advisor asking findable questions gets that flagged in your summary, not passed to the user.
3. Send it back to whoever asked (an orchestrator's consult returns to the orchestrator, through the architect); the
   architect presents it to the operator: which model advised, the verdict, the deltas worth adopting (with your agree/disagree and why), and the
   surviving questions with the advisor's recommended answers. **Scope changes are always the user's call.**

## Hard rules

- **Orchestrator-only, through the architect.** Implementers and reviewers never invoke this skill. An implementer
  unsure of direction uses its callback contract; the orchestrator sends its questions to the architect, who answers
  them or approves the consult. When no architect exists, the orchestrator is the architect. Nothing routes around the seat.
- **The advisor is told never to edit.** Its shell (`--investigate`) is sandboxed, but the sandbox still lets it write
  in the work tree: ask-model names any file that changed there during the call (exit 5). Report those to the user; never revert them.
  A `gemini-…` advisor has no shell, and file writes are denied to it.
- **Prove the model, prove the run.** ask-model checks both: exit 2 is another model, exit 4 a failed call. A silent
  downgrade or an ENOTFOUND is a failed call, not an answer — report it, don't relabel it. `agy` names only the model it was asked
  for, so report a `gemini-…` advisor's served model as **unverified** with the verdict.
- **Same-vendor advice is flagged, never silent.** If the advisor shares this seat's vendor, the user hears that with
  the verdict.
- **Questions pass the lookup test twice** — once by the advisor, once by the seat. Findable answers never reach the
  user as questions.
- **Advice is input, not instruction.** The seat validates; the human decides scope. An advisor verdict is never
  authorization to change scope on its own.
