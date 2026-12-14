# PR 6 commit handoff

Worktree `/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agreement-spread`, branch `agreement-spread`. The branch starts from main `83e3daf` and includes the brief at `5a2ded0`. No worktree port is assigned. The default ACS URL is `http://localhost:8787`.

## 1. Code

Message

```text
Add managed Claude agreement proposals for Codex and Antigravity
```

Files

- `lib/spread.js`
- `lib/model-guide.js`
- `lib/harnesses.js`
- `lib/paths.js`
- `lib/registry.js`
- `server.js`
- `public/app.js`

## 2. Existing test coverage

Message

```text
Include Antigravity AGENTS.md in real-home snapshots

Expand the existing SHA-256 byte-identity assertion to cover both global
Antigravity instruction files. It still guards every previously tracked
file and now catches writes to an existing ~/.gemini/AGENTS.md as well.
```

Files

- `tests/real-home.mjs`

## 3. New tests

Message

```text
Test agreement transforms, proposals and the Models row
```

Files

- `tests/spread.mjs`
- `tests/SUITE`

## 4. Docs

Message

```text
Document managed agreements and the Antigravity file split
```

Files

- `README.md`
- `RUNBOOK.md`
- `packs/KNOWN-LIMITS.md`
- `builds/harness-spread/pr6-commits.md`

Stage this handoff file explicitly with `git add -f builds/harness-spread/pr6-commits.md` because `builds/` is ignored.

## Entry points and consumers

| Check, rule or output | Other paths to the state and their consumers | Coverage |
| --- | --- | --- |
| Agreement body and source validation | `currentAgreement` reads the stable Claude path through `readTarget` and `openUserFile`. Both agreement status and propose use the same pure transform. The Claude source row shows failures, and install and update return a 409. Removal uses the target's existing block. | Applied to agreement status and proposals. Not needed for model-guide templates or Cursor's session hook, which deliver different content. |
| Agreement marker grammar, framing, statuses and overwrite warning | `renderBlock`, `inspect` and `planEdit` serve the guide and agreement. `statusOf` feeds GET status, and `proposeAgreement` feeds the diff and `overwritesEdits` warning. Model-guide templates and normal guide actions use the default guide marker. | Applied. Agreement framing preserves the source body bytes, and install, update and removal copy the surrounding target bytes from the original buffer. |
| File resolution, preserving Claude and GEMINI.md, and stale proposals | Status and propose use `resolveAgreement` through `readTarget`. Accept resolves the same target again through `createProposals.commit`, including after history's baseline and immediately before writing. The proposal store also checks real path, inode and base bytes, and records the reviewed bytes in history. | Applied. Ordinary writable aliases keep the guide's in-place behavior. The agreement refuses an alias to CLAUDE.md or GEMINI.md so those files stay independent. A changed source after proposal is handled as stale on the next status read. |
| Target selection, origin and proposal IDs | All four agreement endpoints require a strict same-origin request. Only Codex and Antigravity accept agreement actions. Guide and agreement accepts use the same file queue and verify the proposal's block before consuming its ID. The Models view submits a key on propose and an ID on accept or cancel. | Applied. Claude is the source, Grok and Cursor read Claude directly, and custom rows have no agreement target. |
| Size refusal and section sizes | `proposeAgreement` checks the resulting buffer against the shared ACS cap and the linked harness cap. Accept rechecks the cap in case a link changed. The error response carries bytes, limit and UTF-8 sizes for up to three named top-level sections. The Models view displays the refusal. Model-guide proposals and pack block install and update already call `limitHarnessFor`. | Applied to all callers of `limitHarnessFor`, including either Antigravity file and aliases. Not handled in generic file saves or History restore, which sit outside the managed-block proposal flow. |
| Antigravity path allow list and harness registry | `GEMINI_ALLOW` feeds `isDenied` and `geminiFileAllowed`. The file endpoint and writable path checks use the same boundary. Custom harnesses apply their existing duplicate-target check to the new built-in file. The guide and pack installations still select GEMINI.md. | Applied. The new test opens AGENTS.md and checks that a private sibling is still denied. |
| Antigravity file inventory and protection | `globalInstructionFiles` and `buildRegistry` feed Files, History and Assist's file manifest. `scopeChain` feeds the global scope view. `protectedFiles` feeds batch and single deletion. The real-home snapshot hashes the second file alongside the first. | Applied. Not handled in the audit's built-in file list or the external-file watcher, which are outside the requested inventory and write flow. |
| Models status, actions and diff | `loadRoles` (initial render and role writes) and `loadGuide` (reloads after proposal actions) both load agreement status. Each row has its own actions, and the existing diff renderer shows the complete proposal and the hand-edit warning. The role-change bulk guide banner still invokes guide actions. | Applied. Not needed for the role-change banner, which only updates guides. The across-harness agreement action belongs to PR 7. |

## Checks

| Command | Exit | Result |
| --- | --- | --- |
| `node tests/spread.mjs` | 0 | `25 passed, 0 failed` |
| `node tests/model-guide.mjs` | 0 | `237 passed, 0 failed` |
| `node tests/model-guide-routes.mjs` | 1 | `Error: EMFILE: too many open files, watch` during server startup on Node 23 and 22. The outside-sandbox retry was rejected by the approval mechanism. |
| `node tests/model-guide-ui.mjs` | 0 | `51 passed, 0 failed` |
| `node tests/gemini-allow.mjs` | 0 | `149 passed, 0 failed` |
| `node tests/harness-registry.mjs` | 0 | `71 passed, 0 failed` |
| `node tests/run.mjs offline --jobs 4` | 1 | `first failing file in list order: tests/roots-live.mjs (exit 1)` with the same `EMFILE` error. The runner skipped the other 154 files. |
| `git diff --check` | 0 | No whitespace errors. |
