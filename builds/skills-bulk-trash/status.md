# Skills bulk Trash

Next action is the orchestrator's review of the completed implementation.

One PR covers the Skills action bar, Trash preview, and fixture tests. The branch is `co/skills-bulk-delete`, based on `b6095b4`. Sol medium implemented the change.

Skills resolves each selected row's opaque revision against the current bundle and its copy locations. Confirmation checks the same preview again. The batch owns its protections, limits, history, and per-folder results. Skills also checks the directory before the batch hands it to Trash and immediately before the move. Cross-volume moves fail for Skills.

Syntax and whitespace checks, Skills discovery and page tests, all three batch suites, UI wording, all six guard files, and the two new fixture suites pass. The destructive cases ran against fixtures. Review is pending.

Sibling paths checked

- Applied to page-wide, group, and row selection, Clear, and Download. Opening Skills, a roots refresh, a skill file event, and a Trash refresh all reconcile against the current rows before drawing controls.
- Applied to preview and confirmation. A change of selection or view invalidates the preview. Cancel and a preview containing only skips have no write path. The submit button shares the in-flight guard with the preview action.
- Applied to global, edit, and read discoveries, including aliases, broken descendants, and linked roots or subtrees. These feed the shared server plan so preview and execution decide eligibility from the same copies. The GET response exposes the opaque revision and the preview exposes display locations.
- Applied before batch history and at the move boundary. Failed, interrupted, and unattempted items use the batch results. Successful and interrupted moves use the same editor close and registry refresh paths.
- Not needed for Open, export, plugin and retired rows, Context, Memory, single-file Trash, or restore. Open and export use their existing identities. The registry-only skill sections have no selection. The new batch options are supplied by Skills, and restore reads the existing Trash records.
