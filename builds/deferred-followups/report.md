# Deferred follow-ups from #155 and #156

## Checks

| Foreground command | Exit | Result line |
| --- | ---: | --- |
| `node tests/audit.mjs` | 0 | `215 passed, 0 failed` |
| `node tests/audit-routes.mjs` | 1 | `Error: EMFILE: too many open files, watch`. The server stopped before any assertions ran. |
| `node tests/audit-worktrees.mjs` | 0 | `48 passed, 0 failed` |
| `node tests/guide-moved.mjs` | 0 | `14 passed, 0 failed` |
| `node tests/readme.mjs` | 0 | `70 passed, 0 failed` |
| `node tests/no-personal-paths.mjs` | 0 | `13 passed, 0 failed` |
| `node tests/spread.mjs` | 0 | `30 passed, 0 failed` |

The two new shell cases failed before the audit code change with the 409 messages for the agreement and model guide. The initial guide-move check passed with 11 assertions. The final check also rejected removing the Linux link, duplicating it while all required destinations were present, and replacing it with Troubleshooting.

A direct route-test retry hit the same startup error. A standalone Node `fs.watch` call on `docs` returned `EMFILE` with both recursive and nonrecursive watches. The tool rejected the approval request for an outside-sandbox retry. The route assertions remain unverified.

## Related paths and consumers

| Changed check, guard, or output | Other paths and consumers | Disposition |
| --- | --- | --- |
| Guide wording for how Grok and Cursor receive Claude's agreement and how Cursor receives Claude's model guide | The guide's Model guide and Agreement sections describe the same Cursor delivery. `packs/cursor/pack.json` controls the optional session-context part. `lib/packs.js` registers the launcher for `sessionStart` in the IDE and CLI. `packs/cursor/session/session-context.mjs` reads Claude's file and supplies `additional_context` to Cursor. It can return empty context when the agreement cannot be read or required hook inputs fail. `lib/model-guide.js` checks the hook for the Cursor row in Models. `packs/README.md` describes the hook and its failure behavior. Codex and Antigravity use the separate Agreement controls. | **Applied** to both guide sections. **Not needed** in hook registration, hook output, Models status, pack documentation, or the copy controls because those paths already implement or describe the existing delivery. |
| Guide wording for the before-and-after proposal diff and its three context lines | In `public/app.js`, inline model-guide proposals, stale-guide bulk review, template proposals, and the Agreement row flow through `guideProposalView` to `diffView`. The renderer also serves file history, memory and cleanup, context comparisons, and other proposals. `lineDiff` uses a whole-file replacement for comparisons beyond its size threshold. The proposal routes in `server.js` and their accept handlers consume full proposal contents. | **Applied** to both guide descriptions. **Not needed** in the renderer, its other callers, or the proposal routes because the change describes the display of unchanged runs. The comparison size threshold and the proposal payload retain their existing behavior. |
| Shared audit eligibility rule for the model guide and agreement guards | `walk` supplies names and instruction flags for skills and instruction files across global homes, project roots, worktrees, and plugins. `run` calls `analyze`, stores the metadata in inventory and reports public `fixable` flags and cached summary counts. `current` uses the inventory ref to reread the target. `propose` repeats `analyze` and passes the same metadata to `applyFixes`. Both use `kindOf`, including Markdown extensions and extensionless shell shebangs. | **Applied** in analysis and fix application. Both block guards apply to Markdown and instructions. Both skip marker inspection for other classified files. |
| Audit guard and proposal paths that also reach the same bytes | `analyze` suppresses fixes inside protected ranges and throughout files with malformed protected markers. `propose` rejects missing IDs, unfixable matches, invalid policy and unauthorized classes before producing bytes. `applyFixes` still checks protected spans, stale offsets and overlap. `accept` consumes the stored bytes through `lib/proposals.js`, rechecking class, target and base content. `reject` discards the proposal, while dismiss and undismiss update finding visibility. Existing direct test calls to `applyFixes` without metadata keep conservative block checks. `lib/model-guide.js` and `lib/spread.js` manage and parse the blocks for their own operations. | **Not needed** in the early returns, accept and reject handlers, dismissal, standalone calls, or the other block managers because those paths retain their existing protections or consume a proposal already checked against the file type. |
| Shell regression for each marker namespace | `tests/audit.mjs` inventories two skill scripts and reads their public findings. `audit.propose` consumes the IDs and produces the corrected text. The assertions check the full resulting script, including the unchanged comment. Existing unit tests cover both managed blocks in instruction files, and the existing Codex proposal assertions cover suppression and byte preservation. The HTTP routes call the same `createAudit` methods. | **Applied** in the in-process scan-to-proposal path. **Not needed** in other test files because the marker cases exercise the shared path. **Not handled** for HTTP verification because the server failed at startup. |
| Historical equality check for the guide move | `tests/guide-moved.mjs` compares the guide body from `c11ea69` with the README body from `b451a70`, using the same allowed rewrites. The working-tree guide still feeds the opening pointer, heading slugs, internal anchors, relative links, and README target checks. `tests/readme.mjs` consumes the live guide through its own fixture. `tests/SUITE` marks the move check manual because shallow CI checkouts lack the historical commits. | **Applied** to the equality assertion only. **Not needed** in live checks or suite registration. **Not handled** for the stale commit reference in the `tests/SUITE` comment because that file is outside the brief. |
| Exact occurrence check for the ten required Learn more destinations and its three mutation tests | `checkReadmeLinks` takes the actual working-tree README and the mutated strings. It still checks target files and anchors across the README and requires full GitHub URLs throughout Learn more. The destination counts apply inside Learn more. README links outside that section retain their existing checks. The guide's own links and `tests/readme.mjs` use independent checks. | **Applied** to required Learn more destinations. **Not needed** in the global URL checks, guide link checks, or README command checks because they cover different properties. |

Git could not create the worktree index lock. The changes are in the working tree and `commits.md` specifies the four commit boundaries and messages.

## Fix round 1

### Checks

| Foreground command | Exit | Result line |
| --- | ---: | --- |
| `node tests/audit.mjs` | 0 | `221 passed, 0 failed` |
| `node tests/audit-worktrees.mjs` | 0 | `48 passed, 0 failed` |
| `node tests/guide-moved.mjs` | 0 | `16 passed, 0 failed` |
| `node tests/readme.mjs` | 0 | `70 passed, 0 failed` |
| `node tests/spread.mjs` | 0 | `30 passed, 0 failed` |

Before the inventory change, `node tests/audit.mjs` exited 1 with `217 passed, 4 failed`. For both block types, the scan offered a managed fix and `propose` generated replacement bytes for it.

Two Node module loader runs removed one line at a time from `tests/guide-moved.mjs` in memory. Removing the full-URL diagnostic exited 1 with `15 passed, 1 failed`. The valid relative Troubleshooting test failed. Removing the exactly-once diagnostic exited 1 with `12 passed, 4 failed`. The missing Linux test failed along with the duplicate, replacement, and mixed-URL count tests.

### Related paths and consumers

| Changed rule, check, or output | Related paths and disposition |
| --- | --- |
| An instruction alias marks its existing physical inventory entry as an instruction. | **Applied** in `walk.instruction`, shared by global instructions and project instructions in edit roots, read roots, independent repositories, and deferred linked worktrees. **Not needed** in the first-seen instruction branch because it already inserts `instruction: true`. The subsequent skill duplicate path (`keep`) preserves that flag. Skill roots in harness homes, projects, and plugins all use the same `keep`. Alias totals, class selection, and the first entry's reader metadata keep their existing rules. Path and type refusals, scout mode, caps, and counting-only mode still govern which paths reach the inventory. |
| The instruction flag drives scan findings, grouping, and proposal protection. | **Applied** by the shared inventory entry. `scan` passes the flag to `analyze` and includes it in the identical-copy group key. Managed findings drive each file card's message, `fixable` flag and replacement output, plus the cached fixable counts. `current` resolves and rereads the physical file with the stored reader metadata. `propose` reanalyzes with the same flag, rejects findings with no fix, and passes the entry to `applyFixes`, whose shared `managedBlocks` guard returns 409 for managed spans and malformed markers. The scan, refresh, summary and proposal routes in `server.js` consume those outputs. **Not needed** in cached or in-flight scan reuse, proposal ID, class and policy checks, or `accept` and `reject`. Acceptance consumes stored proposal bytes with target, class and base checks, and dismissal changes finding visibility. Direct `analyze` and `applyFixes` callers use their own metadata or defaults. The guide and agreement managers handle their own operations in `lib/model-guide.js` and `lib/spread.js`. |
| The alias regression checks both managed blocks and local proposal bytes. | **Applied** in `tests/audit.mjs` through scan and proposal. The fixtures use known skill files under the Claude home, which the walk visits before the project instruction links. Existing direct guard tests already cover 409 for managed edits. **Not needed** in the linked-worktree fixtures because their instruction files reach the same walk code. **Not handled** for HTTP verification. The orchestrator owns `tests/audit-routes.mjs` because its file watcher requires a different sandbox setup. |
| Learn more target counts use the file and anchor for both URL forms. | **Applied** in `checkReadmeLinks` to the live README and to missing, duplicate, replaced and mixed-URL fixtures. Normalization covers relative dot segments, and the external-URL predicate keeps external destinations out of the count. **Not needed** in whole-README file, anchor, self-anchor and external allowlist checks, which validate link resolution through the existing branches. Guide link checks, the historical comparison and `tests/readme.mjs` check separate properties. |
| Valid relative links must emit exactly the full-URL diagnostic, and broken relative links must emit the anchor diagnostic. | **Applied** to both fixtures. The full-URL guard applies to every extracted Learn more URL. The live README assertion consumes all errors, and each fixture requires its own diagnostic. **Not needed** for links outside Learn more, where the existing tests already cover valid relative links, missing files, missing anchors, and unlisted external URLs. **Not handled** for non-rendering link text (f3) or large diff fallback (f4), which are outside this round. |

The fix-round edits are uncommitted. `commits.md` records the two commits for the orchestrator.
