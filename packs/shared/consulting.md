# Asking another model

How `/advisor` and `/second-opinion` reach the model they chose. Each SKILL.md says who to ask and what to send.

## Choose the route

- **T3 Code's `delegate_task` tool is in the session:** use it. T3 tools may load late, so look it up by name once before calling it absent.
- **It isn't:** use the skill's `ask-model` block.
- **T3 is there but can't run the chosen model or effort:** the model isn't listed even after a search, its provider is disabled, `canRunChildTask` is false, a constraint rules it out, or the effort isn't an offered value. Nothing has launched yet. Say so and follow the host's own rule about falling back to a CLI. If the host forbids it, report **NOT RUN**.

Never switch to another model silently.

## Ask through T3

1. Call `orchestrator_capabilities` once per thread. Its list is short; `search` finds a model missing from it.
2. Get the id from `model-id <family>`. The effort is the one the user named, else the role member's, else the family's flavor effort: `model-id --effort <family> --role <role>` prints it, and prints nothing when none is set. A role's second opinion uses `altId` and `altEffort` from `model-id --role <role> --json`.
3. Pick the enabled provider that belongs to the id's vendor. Other providers can list the same id; don't use those.

   | Id starts with | `driverKind` |
   |---|---|
   | `claude-` | `claudeAgent` |
   | `gpt-` | `codex` |
   | `grok-` | `cursor` |
   | `gemini-` | `antigravity` |

4. Call `delegate_task` with `target: {providerInstanceId, model, options}`. The effort's option id differs by provider and model (`effort`, `reasoningEffort`, `reasoning_effort`, `thought_level`): copy the one listed for that model. With no effort set, pass `options: {}`; leaving it out inherits yours. Omit `runtimeMode`, and keep the default shared checkout.
5. The child sees none of this conversation, so `task` carries the whole brief or prompt, never a pointer to the conversation and never a secret. Start it with:

   ```text
   Advice only. Do not edit files, take external actions (push, publish, comment, send), start other agents or threads, or implement anything. Your answer goes back to the agent that asked.
   ```

   For a second opinion, add:

   ```text
   Reason from this text only, without tools.
   ```

6. For several models, send one `delegate_task` per model, all in the same response, before reading any answer.
7. Follow each delegate's `next` and read its result once. Don't poll.

**On T3 those limits are instructions, not a sandbox.** The child has this session's permissions, whatever its vendor. Only `ask-model` enforces limits. For an advisor that reads the repository, compare `git status --short` and `git rev-parse HEAD` before and after. Report a change and never revert it. This check misses further edits to files that were already dirty, and it can show someone else's work.

**Once a launch was attempted, its outcome is that model's result.** Report a failure, timeout or cancel. Don't retry on the CLI or ask another model instead.

**Which model answered.** Report the finished task's `executedModel`. If it differs from the model you requested, don't present the answer as the requested model's. If it is null or absent, report the requested model as **unverified**. What a model says about itself is never proof.

## Ask through `ask-model`

It picks the CLI from the id, keeps MCP out, and checks the answering model where the CLI reports one. Codex and `agy` don't, so mark every `gpt-…` and `gemini-…` answer **unverified**, whether the exit is 0 or 5. The answer is on stdout; the stderr line `ask-model: <family> (<id>, effort …, …)` names what was asked, and warnings can come before it. Never pipe the call: a pipe hides a failure as exit 0. If `ask-model` or `model-id` is missing, tell the user to run `acs install-model-id`.

| Exit | Meaning | Do |
|---|---|---|
| 0 | The answer. | Use it. |
| 2 | Another model answered. | Tell the user. Never present it as the chosen model's answer. |
| 3 | That family's CLI is not installed. | Report **NOT RUN**. When asking several, name it and keep the others. |
| 4 | The call failed or was refused; stderr says why. | Report it. There is no answer to use, and no fallback to another model or mode. |
| 5 | Files changed during the call; stderr names them. | The answer is still printed, unless the call also failed; stderr then says why. Tell the user which files changed. Nothing is reverted, and you don't revert them either. |
| 64 | The role or family does not resolve. | Say so; a role is set in ACS → Models → Roles. When asking several, name it and keep the others. |
| 64, `cannot read --prompt-file` | The brief, contract or prompt could not be read. | Fix the path or the missing file and run the block again. |

**From a Codex seat**, exit 4 with `ENOTFOUND` or `already runs inside a sandbox` means Codex's own sandbox blocked the call and no model ran. Re-run that command with escalated permissions, or report **NOT RUN**. `network_access = true` under `[sandbox_workspace_write]` in Codex's config avoids the first, not the second, which a `gemini-…` model gives.
