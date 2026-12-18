## In Cursor

You are running in Cursor, and the agreement above is written in Claude Code's terms. Read them this way:
- "The Agent tool" and native subagents mean Cursor's Task tool, with its model slug. Cursor may not offer every model or effort the agreement asks for; when the slug or effort a role needs is missing, ask the operator rather than picking a nearby one. The one exception is context-pass's writer: its skill runs another listed slug for the same id and names the effort that ran.
- Cursor's slugs are not the ids `model-id` prints. A builder launches by `/build`'s dispatch order: an app delegate shown in the thread first, then a native subagent of the harness's vendor (Cursor's Task tool with its slug), else `ask-model --build`. A builder whose id Cursor does not offer runs through `ask-model --build`. Under its `workspace-write` sandbox a codex builder may be unable to commit in a linked worktree: the orchestrator inspects the worktree and its commits after every call and commits that builder's work when it could not.
- Anthropic judgment calls (review, advice, investigation, Grade, Bounce) still run headless through `claude -p`, `ask-model` or the review scripts, never through the Task tool.
- "Run in the background" means a shell started with no blocking timeout, checked with AwaitShell; never `( … ) &`.
- Both the Claude and the Codex copies of a skill may be offered. Use the Claude copy unless the skill's builder is a gpt- family; context-pass picks its writer's route itself.
