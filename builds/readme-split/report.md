# Build report: readme-split

Worktree: `/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-readme-split`
Branch: `readme-split` (off `main` `bae00dd`)

## Commits

1. `98f2a56` — **Docs:** added `docs/guide.md`, replaced `README.md` (72 lines), updated link in `docs/neon-builder.md`.
2. `babb338` — **Tests-only:** updated `tests/fixtures/readme.mjs`, `tests/readme.mjs`, `tests/stranger.mjs`, `tests/roles-pause.mjs`, `tests/no-personal-paths.mjs`; added `tests/guide-moved.mjs` and registered it in `tests/SUITE`.
3. **Report:** `builds/readme-split/report.md` (this file). `builds/` is ignored in `.gitignore`, so `git add -A` did not stage it — please run `git add -f builds/readme-split/report.md` if you want this report committed to the branch.

## Word-for-word comparison (`docs/guide.md` vs `bae00dd:README.md`)

Verified by `node tests/guide-moved.mjs` (exit 0, `9 passed, 0 failed`):
- `docs/guide.md` opens with one pointer line (`Looking for the short overview? See [README.md](../README.md).`), a blank line, and `## Get started`.
- Minus that opening pointer line and blank line, `docs/guide.md` is byte-for-byte identical to `git show bae00dd:README.md` from `## Get started` to the end, with only two relative-link rewrites:
  - `[packs/README.md](packs/README.md)` → `[packs/README.md](../packs/README.md)` (3 occurrences)
  - `[LICENSE](LICENSE)` → `[LICENSE](../LICENSE)` (1 occurrence)
- All 3 internal `#anchor` links and all 5 relative file links in `docs/guide.md` resolve.
- `README.md` keeps the title, license/npx line, opening paragraph, and "With it you can" list from `bae00dd:README.md` verbatim, and all 10 GitHub links into `docs/guide.md#<anchor>` and `packs/README.md` resolve to existing files and headings.

## CHECKS results

All 12 checks passed (exit 0):

| Command | Exit | Result |
|---|---:|---|
| `node tests/readme.mjs` | 0 | `66 passed, 0 failed` |
| `node tests/package.mjs` | 0 | `68 passed, 0 failed` |
| `node tests/stranger.mjs` | 0 | `56 passed, 0 failed` |
| `node tests/no-personal-paths.mjs` | 0 | `12 passed, 0 failed` |
| `node tests/roles-pause.mjs` | 0 | `50 passed, 0 failed` |
| `node tests/usage-processes.mjs` | 0 | `33 passed, 0 failed` |
| `node tests/setup-credentials.mjs` | 0 | `48 passed, 0 failed` |
| `node tests/agy-wall.mjs` | 0 | `108 passed, 0 failed` |
| `node tests/worktree-tools.mjs` | 0 | `166 passed, 0 failed` |
| `node tests/roots-worktree-init.mjs` | 0 | `42 passed, 0 failed` |
| `node tests/ci-packs-step.mjs` | 0 | `17 passed, 0 failed` |
| `node tests/guide-moved.mjs` | 0 | `9 passed, 0 failed` |

## Sibling check

1. **Moved manual & links (`docs/guide.md`, `README.md`, `docs/neon-builder.md`)**
   - Relative links in `docs/guide.md` (`../README.md`, `../packs/README.md`, `../LICENSE`) and internal `#anchor` links: **applied** (verified by `tests/guide-moved.mjs`).
   - Full GitHub URLs in `README.md` (`docs/guide.md#<anchor>` and `packs/README.md`): **applied** (works on npm where `docs/` is not packed; verified by `tests/guide-moved.mjs`).
   - `docs/neon-builder.md` reference to `"Asking another model" in the README`: **applied** (updated to `[Asking another model](guide.md#asking-another-model-ask-model)`).
   - `lib/commands.md` (source column text mentioning README / Codex README): **not needed** — plain source notes pinned by `tests/setup-commands.mjs`, not links to moved sections.
   - `lib/history.js` (creates `README.md` inside `~/.agent-config-studio/history`): **not needed** — runtime code writing the shadow history repo's README, not a link to this repo's README.
   - `packs/build/skills/claude/build/SKILL.md` and `packs/build/skills/codex/build/SKILL.md` (`echo "... (see the Agent Config Studio README)"`): **not needed** — shell command output string (not a link to a moved section; code behavior off-limits).
   - `packs/review-gate/pack.json` (eval fixture `README.md` paths): **not needed** — fixture file list, not links.
   - `package.json` (`homepage` `#readme`, `files` omitting `docs/`): **not needed** — `homepage` still targets the repo README and `docs/` intentionally stays excluded from the npm tarball.

2. **README fixture helper (`tests/fixtures/readme.mjs`)**
   - `GUIDE` / `guide()` added and `getStartedCommands()` default pointed at `docs/guide.md`: **applied**.
   - Callers `tests/readme.mjs` and `tests/stranger.mjs`: **applied** (both use `getStartedCommands()` for `docs/guide.md`; `tests/readme.mjs` also reads `readme()` directly).
   - Other tests mentioning `README.md` (`tests/usage-processes.mjs`, `tests/setup-credentials.mjs`, `tests/agy-wall.mjs`, `tests/worktree-sandbox.mjs`, `tests/worktree-tools.mjs`, `tests/roots-worktree-init.mjs`, `tests/ci-packs-step.mjs`, `tests/skill-wizard-qa-server.mjs`): **not needed** — each only writes or references a dummy `README` in a temp sandbox/repo, never reading the repo's `README.md`.
   - `tests/package.mjs`: **not needed** — checks only that `README.md` is packed in the tarball and `docs/` is not; does not read `README.md` content.

3. **Doc-truth assertions (`tests/readme.mjs`, `tests/stranger.mjs`)**
   - CLI install/sign-in table (`commands.md` parity), inline command audit, forbidden privacy/scope claims, default port (`localhost:8787`), and Node >=20 requirement: **applied** to both `docs/guide.md` and `README.md`.
   - `Start it` fenced command (`npx agent-config-studio`) in `README.md`: **applied**.
   - Fenced commands outside `Get started`, 20 B3 outbound/write disclosures, and detailed code facts: **applied** to `docs/guide.md`.
   - `tests/stranger.mjs` B6 byte-for-byte copy check: **applied** to both `README.md` and `docs/guide.md`.

4. **Pausing documentation check (`tests/roles-pause.mjs` R11)**
   - `### Pausing an account` under `## Subscription usage`: **applied** to `docs/guide.md`.
   - `README.md` short tour Usage bullet: **not needed** — R11 guards the full technical Pausing reference, which lives in `docs/guide.md`.

5. **Personal-path guard (`tests/no-personal-paths.mjs`)**
   - Directory walk of `docs/guide.md` and `docs/neon-builder.md`: **applied** (`docs/` is not in `SKIP_DIRS`).
   - Explicit scope assertions for `README.md` and `docs/guide.md`: **applied**.
   - `ALLOW` entries: moved `git clone` entry to `docs/guide.md`, added narrow GitHub URL entries for `README.md` (`docs/guide.md#` and `packs/README.md`), verified non-stale: **applied**.
   - `tests/packs-catalog.mjs` (C3 personal-name sweep under `packs/`): **not needed** — `packs/` was not modified.

6. **Verbatim-move check (`tests/guide-moved.mjs`) and test registry (`tests/SUITE`)**
   - `tests/guide-moved.mjs` checks verbatim move from `bae00dd:README.md` plus internal/relative links in `docs/guide.md`, verbatim intro in `README.md`, and GitHub links in `README.md`: **applied**.
   - `tests/SUITE` registration: **applied** (`manual` with reason, since CI's `offline` job uses a shallow checkout without `bae00dd` and future edits will update `docs/guide.md`).
   - `tests/suite-coverage.mjs` execution: **not handled** — outside this build's allowed command list; the orchestrator's gate (`node tests/run.mjs guards` / `offline --jobs 4`) will verify it.
