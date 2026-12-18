---
name: handoff
description: Generate a handoff file that lets another agent session (any tool) resume work without losing context. A structured baton-pass — goal, current state, files in flight, what changed, failed attempts, next step — not a session summary. Use when context is running low, switching tools/machines, or passing work to someone else.
---

# /handoff — Context Handoff

Write the file a future session reads first. Not a session summary and not a journal entry — a baton-pass: what we're doing, where it stands, what already failed, and what to do next.

## Step 1 — Where it goes

**First: is this an orchestrator thread?** A session that runs work across several repos or worktrees, or from a folder that is not one, is one. Its handoff belongs to the thread, not to a branch: skip the branch rules below and never stop to offer a branch. The file is `HANDOFF-<thread>.md`, where `<thread>` is a short name for the work, in the nearest folder at or above the session's working folder that is not inside a git repo (`git -C <folder> rev-parse` fails there). Other threads can share that folder, so look at each existing `HANDOFF-*.md` there and reuse one only when its Goal is this thread's work (the **Thread:** line names only the folder, which they share); every session of the thread then writes the same file, replaced in place each time. When none matches, write a new `HANDOFF-<thread>.md` under a name no file there has, and never replace another thread's file or carry its items forward.

Otherwise, ask git rather than guessing from the folder name; a directory named `<project>-main` is often sitting on a feature branch.

```bash
git rev-parse --show-toplevel      # worktree root
git rev-parse --abbrev-ref HEAD    # branch
```

On `main`, `master`, `staging`, `production`, `develop`, or a detached `HEAD` — **don't write.** Say which branch they're on and offer to cut a feature branch, or to write outside the repo if they just need the state captured.

Otherwise the path is `<root>/docs/handoffs/<branch>.md`, with any `/` in the branch name becoming `-`, or `<root>/.handoffs/<branch>.md` if there's no `docs/`. Confirm it's ignored before writing:

```bash
git check-ignore -q <path> && echo IGNORED || echo NOT-IGNORED
```

If it isn't, fix that before writing: add the directory to `.gitignore`, and if the path is already tracked (`git ls-files --error-unmatch <path>` succeeds) untrack it with `git rm --cached <path>` — an ignore rule does nothing to a file git already follows. A committed handoff rides the next PR into the default branch and is then inherited by every worktree cut afterward — preventing that is why this file is scoped to a branch at all.

Outside a git repo there's nothing to leak into: use `docs/handoff.md`, or `<root>/handoff.md`.

## Step 2 — What to capture

Pull it from the session you've been in — don't make the user re-explain. Write for someone who remembers nothing: absolute paths, no "as discussed." If a section is genuinely empty, say so instead of padding it.

1. **Goal** — what we're building and why. One paragraph.
2. **Current State** — where it stands, concretely. What works, what doesn't.
3. **Files in Flight** — what's open right now: absolute path plus a line on what's changing in each. This is what tells the next agent where to start reading. Delegated work goes here by location: worktree, branch, PR, and what to do with its report when it lands: only steps the user already approved; anything else is "bring the report to the user", listed under Waiting on the user. An agent's name dies with the session.
4. **Changed This Session** — what's already done, saved, or staged, as distinct from still in flight.
5. **Failed Attempts** — what was tried, what happened, and why it failed. The most valuable section in the file, because it's what stops the next agent walking back down a dead end. "Tried X, didn't work, not sure why" is worth more than leaving it out.
6. **Next objective** — the one action to take next, already approved by the user, and how to tell it is done. Pick it for them: list five and the next agent picks the easiest. Never put an offered or proposed item here; a session that resumes on its own will start whatever this says.
7. **Waiting on the user** — only open asks the user must answer or do; a dashboard reads this section and shows each item as a card. Each item is one of: a **Question** (with **Options**, **Recommended** and **Why** — you did the work, so you recommend), or an **Action** only the user can take (e.g. create an account). Standing rules and instructions go in Key Context, status in Current State, resolved items nowhere. When nothing is open, write `None.`
8. **Owner decisions (must keep)** — quote each owner decision or cite its plan ID. Keep this required section separate from Key Context.
9. **Later (do not start)** — parked work, so it is not lost and not begun.

Add **What worked** for approaches worth repeating, and **Key Context** for non-obvious constraints — only if they exist.

## Step 3 — Write it

If a handoff for this branch (or this thread, matched by its Goal as in Step 1) already exists, replace it. It's a stale snapshot of the same work — but retain every owner decision unless the owner changed it. Read its Failed Attempts, Waiting on the user and Later (do not start) first, and carry forward every item not known to be resolved. In Waiting on the user, drop an item the user answered or that no longer applies, and rewrite an old free-text item in the Question or Action form. One file holds one Next objective: never append a second. A bare `docs/handoff.md` left over from the old shared-file scheme isn't yours: don't read it or extend it, just mention it so it can be deleted.

````markdown
# Handoff — <short description of the work>

**Branch:** `<branch>` (a thread file: **Thread:** `<its folder>` instead)
**Created:** <YYYY-MM-DD HH:MM>
**From session:** Codex

> If this isn't the branch you're on, this handoff isn't yours — ignore it. (A thread file leaves this line out.)

---

## Goal

<one paragraph>

## Current State

<what works, what doesn't>

## Files in Flight

- `<absolute path>` — <what's changing in it>

## Changed This Session

- <file or area> — <what changed>

## Failed Attempts

- **Tried:** <what was attempted>
  **Result:** <what happened>
  **Why it failed:** <root cause, or "unknown — needs investigation">

## Next objective

<the one approved action, and how to tell it is done>

## Waiting on the user

- **Question:** <one line, answerable from a phone>
  **Options:** <option> / <option> / <option>
  **Recommended:** <option> — **Why:** <one line>
- **Action:** <what only the user can do, and where>

(or `None.`)

## Owner decisions (must keep)

- <quote or plan ID for each decision, or None.>

## Later (do not start)

- <parked work>

## What worked

<only if there are approaches worth repeating>

## Key Context

<only if non-obvious context exists>
````

Drop the **Branch** line outside a git repo.

After the file is written, for any location: if both `HANDOFF_POINTER_DIR` and `CLAUDE_CODE_SESSION_ID` are set, write the handoff's absolute path, as the only line, to `$HANDOFF_POINTER_DIR/$CLAUDE_CODE_SESSION_ID` (create the folder first). Write it last, so a tool waiting on a fresh handoff never reads the old one.

## Step 4 — Confirm

Give the path, and say whether you replaced an earlier handoff and when it was from. One line on what was captured, and how to point the next agent at it. The file is the output — don't restate its contents in chat.
