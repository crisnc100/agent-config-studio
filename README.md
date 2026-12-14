# Agent Config Studio

[MIT licensed](LICENSE) · `npx agent-config-studio`

One local app for the setup of your AI coding tools: Claude Code, Codex, Grok,
Antigravity and Cursor. It runs on your computer and opens in your browser.

With it you can:

- see each tool's instructions, skills, MCP servers, hooks and settings in one place, and edit most of them;
- go back to an earlier version of a file you changed in the app: each change is kept in a history;
- see how much of your Claude, Codex, Grok and Antigravity subscriptions you have left;
- choose which model does which job (building, reviewing, advising), and keep every tool's notes about your models in sync;
- add optional packs, such as a code review that checks a branch before it is pushed.

https://github.com/user-attachments/assets/5af592f0-0129-40a2-9e77-7dbcd76f2706

## What you need

- **macOS.** On Linux the server and the browser UI work; some extras are best-effort.
- **Node.js 20 or newer** (`node --version`) and **git**, which the app uses to keep a history of your config files. There are no npm dependencies to install.
- **At least one of the AI coding tools**, installed and signed in:

  | CLI | Install | Sign in |
  |---|---|---|
  | Claude Code | `curl -fsSL https://claude.ai/install.sh \| bash` | `claude auth login` |
  | Codex | `npm install -g @openai/codex` | `codex login` |
  | Grok | `curl -fsSL https://x.ai/cli/install.sh \| bash` | `grok login` |

  The setup screen shows these same commands for any tool that is missing, so you can also install them after starting.

## Start it

```sh
npx agent-config-studio
```

1. That command starts the app and opens <http://localhost:8787> in your browser.
2. On your first visit, the **setup screen** walks you through checking which tools are installed, picking which subscriptions to track, choosing which project folders the app can read or edit, and opening your tools' settings files.
3. Click **Finish** to land on **Home**. Your settings and history live in `~/.agent-config-studio`, so updating or removing the package keeps them.
4. Leave that terminal open while you use the app. Press Ctrl-C there, or run `npx agent-config-studio stop` in another terminal, to stop it.

## A short tour

- **Home** — your starting page, with your accounts and usage and a button to run setup again.
- **Context** — your global and project instruction files (`CLAUDE.md`, `AGENTS.md`) and the order an agent loads them in.
- **Tools** — your skills (including a guided wizard to create new ones), subagents, slash commands and MCP servers.
- **Models** — your model list, which model does each job (roles), and keeping each tool's model notes in sync.
- **Usage** — how much of your subscriptions you have left, Cursor completed turn counts, and pausing an account when it runs low.
- **Memory** — the auto-memory files Claude Code writes for each project.
- **Packs** — optional packs you can add, such as the review gate and worktree setup, plus their settings.
- **Setup** — your tools' settings files, Claude Code hook scripts, and the project folders the app can read or edit.

## Learn more

The full manual lives in the guide:

- [Installing `acs` on your PATH](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#put-acs-on-your-path) (and [running from a git clone](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#from-a-git-clone))
- [Troubleshooting](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#troubleshooting)
- [What the studio reads, writes and sends](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#what-the-studio-reads-writes-and-sends)
- [Linux](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#linux)
- [Packs](https://github.com/crisnc100/agent-config-studio/blob/main/packs/README.md)
- [Models](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#model-registry) and [roles](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#roles-and-flavor)
- [Review gate](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#review-gate-settings)
- [Worktree tools](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#optional-worktree-tools)

## License

MIT — see [LICENSE](LICENSE).
