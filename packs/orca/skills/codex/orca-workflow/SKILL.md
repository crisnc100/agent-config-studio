---
name: orca-workflow
description: Our conventions for working in Orca, on top of Orca's own orca-cli and orchestration skills. Use when opening a new session in Orca, moving a session (a cmux workspace or a long chat) into Orca, starting a builder or a reviewer as its own Orca chat, sending a message to an agent running in Orca, or setting a project up in Orca. Triggers on "open a session in Orca", "move this to Orca", "launch the builder in Orca", "start it as an Orca chat", "add the project to Orca", "hide the worktrees in Orca".
---

# Orca workflow — our conventions

Orca ships its own skills, `orca-cli` and `orchestration`, which load a guide matched to the installed Orca. They are the
command reference. This skill holds only our conventions and the exact commands those conventions need; for anything
else, and for every flag and result field not named here, read Orca's guide.

## Before any Orca command

This skill needs the Orca app running on this machine, with its `orca` CLI, plus the `handoff` skill (handoff pack).
ACS cannot check for the Orca CLI when it installs this skill; if `orca status --json` fails or the command is
missing, tell the user and stop.

1. Resolve the executable the way Orca's `orca-cli` skill says: `ORCA_CLI_COMMAND` when it is set, otherwise `orca`
   on macOS. Below, `orca` stands for that executable.
2. Load the guide once per session: `orca skills get orca-cli` (and `orca skills get orchestration` for supervised
   workers). Run them without `--json`.
3. A `runtime_access_denied` error means your sandbox blocked Orca's local socket: re-run the command with sandbox
   escalation. Never run `orca open` to retry anything.

These commands were checked against Orca 1.4.309. If `--help` for one of them disagrees with this skill, Orca's help
wins: follow it and tell the user which line here is out of date.

**Quoting.** Free text you put on a command line (a `--prompt`, an `orca agent send` message, a `cmux send` line) goes
in single quotes, and it must hold no quotes, backticks, `$` or newlines: inside double quotes the shell runs
backticks and `$(...)` and expands `$VAR` before Orca sees the text. Anything else (code spans, a reply you are
relaying, several lines) is written to a file first, then sent as the one line `'Read <absolute path> and follow it.'`,
or as mail with `orca orchestration send` and its `--body-file <path>`. `orca agent send` has no file or stdin form on
1.4.309.

## 1. A new session opens at the project's root

A new session is a chat at the project's root, never in a feature worktree. The root is the path Orca has registered
for the project: usually git's main worktree (the primary checkout), sometimes the trunk named in `.worktrees.conf`
(often a linked worktree of the primary). Use that one registered path everywhere below.

1. Find the root: `orca repo list --json` and take that project's `result.repos[].path`. Check it is the primary
   checkout (the first entry of `git -C <path> worktree list`) or the `TRUNK` in the project's `.worktrees.conf`. If
   Orca has a feature worktree registered as the project, stop and tell the user. If the project is not registered,
   set it up first (section 4).
2. Pick the agent from `orca agent installed --json` (`agents[].id`; Antigravity's id is `antigravity`).
3. Launch it:

   ```
   orca agent launch --agent <id> --worktree path:<root path> --surface chat --prompt '<one-line first message>' --json
   ```

   `--worktree` defaults to the folder you run the command from, so always pass the root explicitly.
4. Check the result: `outcome.kind` is `structured` for a chat. If it says `terminal`, tell the user what `receipt.detail`
   says rather than relaunching.

## 2. Builders and reviewers run as their own Orca chats

A builder (and a reviewer the user asked to watch or talk to) starts as its own Orca chat in its own worktree, so the
user can watch it and answer it from the Orca phone app. When Orca runs the session, a builder launched this way is
the build skill's "app delegate shown in the thread" route. The build skill's dispatch section owns the rest of a builder
launch: the recorded model and effort, the build-log record, and that builders never run reviews, grades or other
models.

1. Get the worktree from the first of these that applies, and keep its path and branch:
   - Orca runs the session: use Orca's own worktree, `orca worktree create --name <name>`, named for the goal, and
     take its path from the result (unverified — which result field holds the path; Orca's guide says).
   - Another app or harness runs the session and supplies a worktree: use the worktree it supplies.
   - Only when neither supplies one: run `git worktree add` beside the project's trunk, on a branch named for the goal
     from the latest base, never in a temp or scratch folder.
2. Write the brief to a file in that worktree (the build folder), so the prompt is one line.
3. Launch the chat in that worktree:

   ```
   orca agent launch --agent <id> --worktree path:<worktree path> --surface chat --prompt 'Read <absolute brief path> and follow it.' --json
   ```

   For a builder, launch the recorded model and effort: add `--model <provider model id> --effort <level>` (`--effort`
   needs `--model`; Orca's guide says how to list the ids it accepts).
4. Check the result: `outcome.kind` is `structured`, and `prompt.outcome` is `journaled` or `handed-to-terminal` (the
   brief arrived). Then find its id: `orca agent list --worktree path:<worktree path> --json`, `orcaSessionId`.
5. Report to the orchestrator and the user: the Orca session id and the worktree's path and branch.

Review-gate reviews are not Orca chats. `/pr-review` and `/code-review` keep running headless through the review
script, because the gate's record depends on it. A reviewer chat is only for a reviewer the user wants to watch or talk to,
outside the gate, and it never counts as a review.

To follow or reach an agent running in Orca, never type into its terminal:

- Read it: `orca agent read orca_session_id:<id> --limit 20 --json`. Where it is: `orca agent show orca_session_id:<id> --json`.
- Message a chat: `orca agent send orca_session_id:<id> '<text>' --json`, then `orca agent wait <requestId> --json`.
  Terminal agents refuse `agent send`.
- Mail that needs an answer or hands work on: `orca orchestration send --to <recipient> --type question --subject
  '<topic>' --body-file <path> --json` (or `--type handoff`), as Orca's guide describes. The recipient is
  `orca_session_id:<id>` for a chat, and the terminal handle (`term_…`, which `orca agent show` lists) for a terminal
  agent; a terminal agent's session id is refused for sending.

## 3. Moving a session

A session moves (one of the cmux workspaces, or a chat that has run long) by handoff, never by copying its screen.

1. The old session writes a handoff with the `handoff` skill and reports three things: the handoff's absolute path,
   the folder it was working in (`git rev-parse --show-toplevel`) and its branch (`git rev-parse --abbrev-ref HEAD`).
   - If you are the session that is moving, use the `handoff` skill yourself and note the same three.
   - The request to another session is this one line:
     `'Write a handoff with your handoff skill, then reply with its absolute path, your working folder and your branch.'`
   - An Orca chat: `orca agent send orca_session_id:<old id> '<request>' --json`, then `orca agent wait <requestId> --json`
     and `orca agent read orca_session_id:<old id> --limit 5 --json` for the reply.
   - An Orca terminal agent: write the request to a file and send `orca orchestration send --to <terminal handle>
     --type question --subject 'Handoff' --body-file <path> --json` (the handle is in `orca agent show
     orca_session_id:<old id> --json`); its answer comes back as a reply to that mail, or read it with `orca agent read orca_session_id:<old id> --limit 5 --json`.
   - A cmux session: send the request with the cmux skill's `cmux send --surface surface:<n> '<request>'` and
     `cmux send-key --surface surface:<n> enter`, and read the reply from its screen.
2. Launch the new chat at the project's root (section 1). Its prompt depends on where the old session worked:
   - At the root, or a thread handoff (one with a **Thread:** line instead of **Branch:**):
     `'Read <absolute handoff path> and continue from its Next objective. First reply with that Next objective.'`
   - In a feature worktree: a branch handoff tells any session on another branch to ignore it, so the new chat must
     move into that worktree before reading it. Write this to a file and send `'Read <absolute prompt file> and follow
     it.'` as the prompt: "Work in <worktree path>, not at the root: run every command there and confirm
     `git -C <worktree path> rev-parse --abbrev-ref HEAD` prints <branch>. Then read <absolute handoff path>, reply
     first with its Next objective, and continue from it."
3. Confirm the new chat started and took the handoff before touching the old one: `orca agent list --worktree
   path:<root path> --json` lists the new `orcaSessionId`, `orca agent show orca_session_id:<new id> --json` shows where
   it is open, and `orca agent read orca_session_id:<new id> --limit 5 --json` shows its reply naming the handoff's Next
   objective (and, for a feature worktree, that the branch matched). A `working` state with no reply yet is not a
   confirmation: read again.
4. Only then end the old session:
   - An Orca chat: no Orca command closes a chat tab (1.4.309: `orca chat` only renames, and `terminal close` needs a
     terminal handle, which a chat does not have). Ask the user to close the old chat tab in Orca.
   - An Orca terminal agent: `orca terminal close --terminal <handle> --json`, with the handle `orca agent show` lists.
     This closes that one pane only; if `agent show` lists the agent in more than one pane, ask the user which to close.
   - A cmux session: ask the user to close its cmux workspace.

   If you are the old session, stop after step 3 and tell the user the new session id and that this tab can be closed.

## 4. Setting a project up in Orca

A project is added once, at its root (git's main worktree), with non-Orca worktrees hidden: worktrees made outside Orca, `git worktree
add` ones included, stay out of its sidebar. unverified — whether a hidden non-Orca worktree still shows once a chat
runs in it; if the user cannot find a chat you launched, tell them, and leave the visibility setting as it is.

1. Find the two paths the project may be registered at: the primary checkout, the first entry of
   `git -C <any checkout of the project> worktree list`, and the `TRUNK` in its `.worktrees.conf`, if it has one.
2. Check `orca repo list --json`. If either path is already there, that is the project's root: skip step 3 and use
   that path below. If a feature worktree of the project is listed instead, stop and tell the user rather than adding a
   second entry.
3. Otherwise add the primary checkout, never a worktree path: `orca repo add --path <primary checkout path> --json`.
4. Hide its non-Orca worktrees: `orca repo set --repo path:<root path> --external-worktree-visibility hide --json`.
5. Check: `orca repo show --repo path:<root path> --json` shows `result.repo.externalWorktreeVisibility: "hide"`.

Orca also has a global default for non-Orca worktree visibility, which `inherit` follows; it is set in the Orca app,
not by this skill. unverified — where in the app's settings it sits.
