# Orca pack: our conventions on top of Orca's own skills

Decision: Cris, 2026-12-13 (relayed by the old terminal session). One PR. HIGH lane (agent instructions).

## Goal
A pack `orca` with one skill, `orca-workflow`, for Claude, Codex and agy, holding only our conventions on top of
Orca's shipped `orca-cli` and `orchestration` skills (which load Orca's version-matched guide). It must not repeat or
contradict Orca's guide: it points to it for every command's details.

The four conventions:
1. A new session opens as a chat at the project's ROOT (the trunk/main checkout Orca knows as the project), never in
   a worktree.
2. Builders and reviewers start as their own Orca chats in their `wnew` worktree, so Cris can watch and answer them
   from the Orca phone app. Worktrees come from `wnew`, not `orca worktree create` (which would put them where
   Cris's layout doesn't expect them); the chat is launched into the existing worktree with `orca agent launch`.
   Scope note: review-gate reviews (review.mjs via /pr-review, /code-review) keep running headless through the
   review script, because the gate's record depends on it. "Reviewer as an Orca chat" covers a reviewer Cris asked
   to watch or talk to, outside the gate. Flagged to Cris.
3. Moving a session (each of the 7 cmux workspaces, or a long session): write a handoff (/handoff), launch a new chat
   at the project's root whose prompt reads it, confirm it started, then end the old one.
4. Orca setup: add a project as its root only, with non-Orca worktrees hidden.

## One PR, because
It is one new pack (manifest, two skill files, registry/doc lines, tests); no part works alone.

## Not in this PR
- The CLAUDE.md "Builders run where Cristian can watch them" lane rule (native subagent / headless CLI) is Cris's
  file; if convention 2 replaces it, Cris edits it (or the spread carries it). Flagged.
- Installing the pack on this Mac: after merge, with `acs packs install orca`.
- The cmux → Orca moves themselves: they use the skill after merge.
