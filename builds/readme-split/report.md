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

---

## Fix round 1 (two weakened test checks)

### Changes

1. `tests/readme.mjs`:
   - Extracted `unknownFenced(fencedBlocks, skip)` and audited every fenced block across all of `README.md` (`blocks(readmeText)`), skipping only `Start it` lines that are also executed by `tests/stranger.mjs` (`getStartedCommands()`).
   - Kept the full audit of `docs/guide.md` outside `Get started` (`unknownFenced(outside)` with no skip).
   - Added a planted self-test proving `unknownFenced` rejects a fenced `acs surely-invalid` block appended to `README.md`.
2. `tests/no-personal-paths.mjs`:
   - Replaced whole-line allowlist exemption (`if (allowed(line)) return;`) with `stripAllowed(rel, line)` + `lineHits(rel, line, lineNo)`, stripping only the exact allowed substring(s) for `rel` (replaced with `' '`) and running all `BANNED` patterns against the remainder of each line.
   - Added a planted self-test proving that appending `/Users/example` to `README.md:59` or a second unallowed `crisnc100` URL to `README.md:62` fails while the clean lines pass.

### Mutation proofs (in memory; `README.md` and `docs/guide.md` untouched)

1. **README fenced-command mutation** (appended ```` ```sh\nacs surely-invalid\n``` ```` to `readmeText` in memory in `tests/readme.mjs`):
   - With mutation: `node tests/readme.mjs` exited **1** (`67 passed, 1 failed`):
     `FAIL 1 every fenced command in README.md exists or is run by the stranger test — acs surely-invalid`
   - Once removed: `node tests/readme.mjs` exited **0** (`68 passed, 0 failed`).
2. **Allowed-URL line mutation** (appended ` /Users/example` to the Troubleshooting link at `README.md:59` in memory in `tests/no-personal-paths.mjs`):
   - With mutation: `node tests/no-personal-paths.mjs` exited **1** (`12 passed, 1 failed`):
     `FAIL 190 shipped files: no personal path, name or folder assembled from Documents + Projects — README.md:59 names /Users/: - [Troubleshooting](https://github.com/crisnc100/agent-config-studio/blob/main/docs/guide.md#troubleshooting) /Users/exa`
   - Once removed: `node tests/no-personal-paths.mjs` exited **0** (`13 passed, 0 failed`).

### CHECKS results (fix round 1)

| Command | Exit | Result |
|---|---:|---|
| `node tests/readme.mjs` | 0 | `68 passed, 0 failed` |
| `node tests/no-personal-paths.mjs` | 0 | `13 passed, 0 failed` |
| `node tests/stranger.mjs` | 0 | `56 passed, 0 failed` |
| `node tests/guide-moved.mjs` | 0 | `9 passed, 0 failed` |

### Sibling check (fix round 1)

1. **Fenced-command audit (`unknownFenced` in `tests/readme.mjs`)**
   - `docs/guide.md` fenced blocks outside `Get started` (`tests/readme.mjs`): **applied** — audited by `unknownFenced(outside)` with `skip = null`, matching `bae00dd`.
   - `docs/guide.md` fenced blocks inside `Get started` (`tests/fixtures/readme.mjs` `getStartedCommands()` → `tests/stranger.mjs`): **not needed** — executed line-by-line by `tests/stranger.mjs`, which fails on any unrecognized command (`tests/stranger.mjs:186`).
   - `README.md` `Start it` fenced block (`tests/readme.mjs:54-55`): **applied** — still strictly checks `readmeStart.length === 1 && readmeStart[0] === 'npx agent-config-studio'`, and `readmeExecuted` skips only lines also in `getStartedCommands()`, so an invalid command inside `Start it` fails both checks.
   - Inline code spans in `docs/guide.md` and `README.md` (`tests/readme.mjs` `spanProblem`): **not needed** — already audits both files (confirmed preserved by Astra).
   - `docs/neon-builder.md` and `packs/README.md`: **not needed** — not part of the README audit at `bae00dd` and outside `OWNS`.
   - Consumers (`tests/SUITE`, `tests/run.mjs`): **not needed** — standalone script exit status unchanged.

2. **Exact-substring allowlist stripping (`stripAllowed` / `lineHits` in `tests/no-personal-paths.mjs`)**
   - `README.md` URL exceptions (`docs/guide.md#`, `packs/README.md`): **applied** — `stripAllowed` removes only the exact allowed URL text (all occurrences on a line, e.g. lines 58 and 63), leaving link text, `#anchor` fragments, and any other text on the line checked against every `BANNED` pattern.
   - Other `ALLOW` entries (`lib/roots.js`, `docs/guide.md`, `package.json`): **applied** — pass through the same `stripAllowed` + `lineHits` path, so banned text elsewhere on those lines is caught as well.
   - `constructions(src)` `Documents` + `Projects` assembly check (`tests/no-personal-paths.mjs:126-131`): **not needed** — already checks exact span inclusion (`text.includes(span)`), never whole-line exemption.
   - Stale-allowlist check (`tests/no-personal-paths.mjs:136-137`): **not needed** — still verifies every `ALLOW` substring exists in its file.
   - `tests/packs-catalog.mjs` personal-name sweep under `packs/`: **not needed** — separate check with no URL allowlist, outside `OWNS`.
   - Consumers (`tests/SUITE`, `tests/run.mjs`): **not needed** — standalone script exit status unchanged.

---

## Fix round 2 (three review findings: f1, f2, f3)

### Changes

1. `tests/guide-moved.mjs` (f1):
   - Added `extractLinks(md)`, `checkFileTarget(abs, anchor, hasAnchor, label)`, and `checkReadmeLinks(md)` using `section('Learn more', md)` from `tests/fixtures/readme.mjs`.
   - Audits every link in `README.md` (markdown links, reference definitions, angle-bracket autolinks, bare URLs outside code spans/fences):
     - full GitHub URLs under `https://github.com/crisnc100/agent-config-studio/blob/main/` have their target file (inside repo root) and `#anchor` verified;
     - relative links (`file`, `file#anchor`, `#anchor`) have their file (inside repo root) and `#anchor` verified;
     - any other URL with a scheme (or `//`) must be in `ALLOWED_EXTERNAL_URLS` (the demo asset URL and `http://localhost:8787`);
     - every link inside `## Learn more` must keep the full GitHub URL prefix (`>= 8` links required), so relative links there fail even when they resolve locally.
   - Added planted self-tests proving `checkReadmeLinks` rejects a broken or valid relative link in `Learn more`, a missing relative file/anchor outside `Learn more`, and an unlisted external URL, while accepting a valid relative link with an anchor outside `Learn more`.
2. `tests/readme.mjs` (f2):
   - Added `splitTableRow`, `uncodeCell`, and `checkCliTable(sec, cmdTable)` to parse the `| CLI | Install | Sign in |` table in both `docs/guide.md` (`Get started`) and `README.md` (`What you need`).
   - Verifies exact table count (1), exact header (`CLI`, `Install`, `Sign in`), exact CLI set (`Claude Code`, `Codex`, `Grok`, no duplicates/extras/missing rows), and exact per-row `install.<cli>` and `signin.<cli>` command and escaped-cell matches against `lib/commands.md`.
   - Upgraded the 12 per-CLI assertions to check each CLI's own row/column cell (rather than whole-section substring inclusion) and added a planted self-test proving swapping `claude auth login` and `codex login` fails for both guide and README.
3. `tests/readme.mjs` (f3):
   - Added `npx` and `bunx` to `CMD` and extracted `inlineCommands(md)`, `checkAcsArgs(sp, args)`, and `auditInlineCommands(md)` so inline `npx agent-config-studio [<sub>]` (and `@latest` / `bunx`) spans in both `README.md` and `docs/guide.md` are validated against `acs help`'s subcommand/flag/env rules (and unknown `npx`/`bunx` packages are rejected).
   - Raised the README inline-command count floor from `>= 7` to `>= 9` (10 matched).
   - Added a planted self-test proving `auditInlineCommands` catches `npx agent-config-studio stoop` in mutated README text and rejects `npx other-pkg`, while accepting `npx agent-config-studio` and `npx agent-config-studio stop`.

### Mutation proofs (in memory; `README.md` and `docs/guide.md` untouched)

1. **f1 — README link mutation** (replaced Troubleshooting URL in `newReadme` in memory in `tests/guide-moved.mjs` with `docs/guide.md#missing`):
   - With mutation: `node tests/guide-moved.mjs` exited **1** (`9 passed, 2 failed`):
     `FAIL every link in README.md (14 total, 9 GitHub in Learn more) resolves and Learn more uses full GitHub URLs — docs/guide.md#missing (missing anchor), Learn more link must use full GitHub URL: docs/guide.md#missing`
   - Once removed: `node tests/guide-moved.mjs` exited **0** (`11 passed, 0 failed`).
2. **f2 — CLI table row-swap mutation** (swapped `claude auth login` and `codex login` in `readmeText` in memory in `tests/readme.mjs`):
   - With mutation: `node tests/readme.mjs` exited **1** (`66 passed, 4 failed`):
     - `FAIL 1 README What you need shows commands.md's signin.claude in its row — codex login`
     - `FAIL 1 README What you need shows commands.md's signin.codex in its row — claude auth login`
     - `FAIL 1 every row and column in the README CLI table matches commands.md for its CLI — Claude Code sign-in: got "codex login", want "claude auth login" | Codex sign-in: got "claude auth login", want "codex login"`
   - Once removed: `node tests/readme.mjs` exited **0** (`70 passed, 0 failed`).
3. **f3 — README inline `npx` subcommand mutation** (replaced `npx agent-config-studio stop` with `npx agent-config-studio stoop` in `readmeText` in memory in `tests/readme.mjs`):
   - With mutation: `node tests/readme.mjs` exited **1** (`69 passed, 1 failed`):
     `FAIL 1 every inline command in README.md (10) is run by the stranger test or checked to exist — npx agent-config-studio stoop (no such subcommand)`
   - Once removed: `node tests/readme.mjs` exited **0** (`70 passed, 0 failed`).

### CHECKS results (fix round 2)

| Command | Exit | Result |
|---|---:|---|
| `node tests/readme.mjs` | 0 | `70 passed, 0 failed` |
| `node tests/guide-moved.mjs` | 0 | `11 passed, 0 failed` |
| `node tests/stranger.mjs` | 0 | `56 passed, 0 failed` |
| `node tests/no-personal-paths.mjs` | 1 | `12 passed, 1 failed` — fails only on pre-existing gitignored `reviews/2026-12-14-19-35-56-a8c7c8/code-review.md:16` (not in `OWNS`; `tests/no-personal-paths.mjs` is under `MUST NOT TOUCH` and does not include `reviews` in `SKIP_DIRS`) |

### Sibling check (fix round 2)

1. **README link audit (`extractLinks`, `checkFileTarget`, `checkReadmeLinks` in `tests/guide-moved.mjs`)**
   - `README.md` full GitHub links, relative links (`LICENSE`, `file#anchor`, `#anchor`), bare/autolink external URLs, and `## Learn more` full-GitHub requirement: **applied**.
   - `docs/guide.md` internal `#anchor` links and relative file links (`tests/guide-moved.mjs:70-83`): **not needed** — already checked separately in `tests/guide-moved.mjs`, and `docs/guide.md` is verified byte-for-byte against `b451a70:README.md` with only the two listed rewrites.
   - `docs/neon-builder.md` and `packs/README.md` links: **not needed** — outside this README/guide link audit and outside `OWNS`.
   - `tests/fixtures/readme.mjs` `section()`: **applied** — reused by `tests/guide-moved.mjs` for `section('Learn more', md)` without changing its contract for other callers (`tests/readme.mjs`, `tests/stranger.mjs`).
   - Consumers (`tests/SUITE`, `tests/run.mjs`): **not needed** — standalone script exit status unchanged.

2. **CLI install/sign-in table audit (`checkCliTable` in `tests/readme.mjs`)**
   - `README.md` (`## What you need`) CLI table: **applied**.
   - `docs/guide.md` (`## Get started` → `### What you need`) CLI table: **applied** — uses the exact same `checkCliTable` parser, row/column assertions, and planted swap check.
   - `lib/commands.md` source table (`tests/setup-commands.mjs`): **not needed** — already verified by `tests/setup-commands.mjs`, outside `OWNS`.
   - Other tables in `docs/guide.md` (`What it manages`, `Subscription usage`, `acs-agent`, `Worktree tools`, `Shortcuts`): **not needed** — none are CLI install/sign-in tables and all sit outside `## Get started`.
   - Consumers (`tests/SUITE`, `tests/run.mjs`): **not needed** — standalone script exit status unchanged.

3. **Inline `npx` / `bunx` subcommand audit (`CMD`, `checkAcsArgs`, `spanProblem`, `auditInlineCommands` in `tests/readme.mjs`)**
   - `README.md` inline `npx agent-config-studio` and `npx agent-config-studio stop` spans: **applied** (both matched by `CMD`; `stop` and any other subcommand checked by `checkAcsArgs` against `acs help`).
   - `docs/guide.md` inline `npx agent-config-studio stop`, `npx agent-config-studio@latest`, and `bunx agent-config-studio` spans: **applied** — pass through the same `CMD` + `spanProblem` + `checkAcsArgs` path.
   - `acs` and `./bin/acs` inline spans in both files: **applied** — unified into `checkAcsArgs`, preserving subcommand, sub-subcommand, flag, and env checks.
   - Fenced blocks in `README.md` (`Start it` check + `unknownFenced` in `tests/readme.mjs`): **not needed** — `Start it` requires exact `npx agent-config-studio`, and `unknownFenced` rejects any other fenced `npx ...` line because only `getStartedCommands()` lines are skipped.
   - Fenced blocks in `docs/guide.md` `Get started` (`tests/stranger.mjs`): **not needed** — `tests/stranger.mjs` executes every line and rejects any line other than exact `npx agent-config-studio` (`NPX_LINE`).
   - Consumers (`tests/SUITE`, `tests/run.mjs`): **not needed** — standalone script exit status unchanged.
