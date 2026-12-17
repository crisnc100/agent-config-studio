# Skills bulk Trash

Next action is CI and human merge review. The installed gate closed review `2026-12-16-19-27-16-f614ad` at `0581951`. The shared Trash plan protects linked targets discovered through writable paths, resolving f1 MEDIUM 20/100 (likelihood 5/10 × impact 4/10). The independent fix check and security recheck found no further issues.

One PR covers the Skills action bar, Trash preview, and fixture tests. The branch is `co/skills-bulk-delete`, based on `b6095b4`. Sol medium implemented the change.

Skills resolves each selected row's opaque revision against the current bundle and its copy locations. A linked, read-only, or unavailable discovery protects its real folder and skill folders within it, including those found through writable spellings. A parent stays in place if moving it would carry a protected skill. Confirmation rebuilds the same plan. The batch owns its protections, limits, history, and per-folder results. Skills also checks the directory before the batch hands it to Trash and immediately before the move. Cross-volume moves fail for Skills.

Syntax and whitespace checks, Skills discovery and page tests, all three batch suites, single-item Trash, shell, folder UI, wording, all six guard files, and both fixture suites passed at close. The destructive cases ran against fixtures.

The review filed three low-risk findings.

- f2 LOW 8/100 (likelihood 2/10 × impact 4/10) A cross-volume move can stop a batch after preview.
- f3 LOW 6/100 (likelihood 2/10 × impact 3/10) Case or Unicode differences can make a configured folder appear linked.
- s1 LOW 6/100 (likelihood 2/10 × impact 3/10) A skill disappearing during discovery can expose its absolute path in a local error response.

Sibling paths checked

- Applied to page-wide, group, and row selection, Clear, and Download. Opening Skills, a roots refresh, a skill file event, and a Trash refresh all reconcile against the current rows before drawing controls.
- Applied to preview and confirmation. A change of selection or view invalidates the preview. Cancel and a preview containing only skips have no write path. The submit button shares the in-flight guard with the preview action.
- Applied to global, edit, and read discoveries, including aliases, unavailable descendants, and linked roots or subtrees. The shared plan checks all discoveries for a refused spelling of the same folder or one of its ancestors, even if the relevant row is unselected. It also excludes an enclosing target when a contained skill cannot move and propagates on-disk and batch preflight refusals to targets within those folders. Independent identical folders are still eligible. Both preview and execution use these rules, including when the plan has no moves. The GET response exposes the opaque revision and the preview exposes display locations.
- Applied before batch history and at the move boundary. Failed, interrupted, and unattempted items use the batch results. Successful and interrupted moves use the same editor close and registry refresh paths.
- Not needed for Open, export, plugin and retired rows, Context, Memory, single-file Trash, or restore. Open and export use their existing identities. The registry-only skill sections have no selection. The new batch options are supplied by Skills, and restore reads the existing Trash records.
