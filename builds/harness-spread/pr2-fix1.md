# PR 2 fix round: five MEDIUM findings (review 2026-12-13-18-02-37-f0f1ca)

pr2-brief.md still applies (OWNS grows as noted below). Write a failing test first for each finding, then fix it.
Each finding text is quoted as the reviewer wrote it; the goal line is what must be true. The reviewer's suggestion is a suggestion: say so before building if you see a problem with it.

## f1 MEDIUM 14/100 (likelihood 2/10 x impact 7/10), lib/harnesses.js:63
Finding: A dangling case-different link still bypasses agy's size limit. When the destination does not exist, both stat calls cannot succeed and realpathNearest preserves the missing filename's spelling. On this case-insensitive disk, an in-memory filesystem fixture produced an allowed 28,550-byte Codex template with a link to agents.md, while matching case correctly returned 413.
Reviewer suggestion: For missing destinations, compare the resolved parent directories and account for the destination filesystem's case sensitivity when comparing the missing component. Add a test for creating an oversized Codex template through a dangling case-different Gemini link.
Goal: A pack or Model guide write is refused under agy's limit when the destination does not exist yet but would be the same file as a limited harness file, including when the two spellings differ only in case on a case-insensitive disk. Over-applying the limit to a case-different name on a case-sensitive disk is acceptable (the security pass s1 says so).

## f2 MEDIUM 14/100 (likelihood 2/10 x impact 7/10), lib/paths.js:106
Finding: The ancestor exception also authorizes config as an instruction file. Custom CLI validation accepts this name because it passes resolveInstruction and assertWritable. With config absent, an in-memory fixture produced a valid template proposal for ~/.gemini/config. Accepting it creates a regular file where agy needs its configuration directory.
Reviewer suggestion: Distinguish paths permitted for directory traversal from permitted file destinations. Require an exact allow-list entry for custom instruction files and reject config as a file even when it does not exist yet.
Goal: No custom CLI can register a ~/.gemini path that is only a permitted ancestor (~/.gemini/config, or ~/.gemini itself) as its instruction file; an instruction file under ~/.gemini must be an exact allow entry. Directory traversal through the ancestors keeps working.

## f3 MEDIUM 14/100 (likelihood 2/10 x impact 7/10), lib/mutate.js:185
Finding: Resolving a linked config directory before checking its children loses the Gemini name restrictions. When ~/.gemini/config points to a directory inside another editable root, walkEntries judges only the target's paths. I verified that both single-delete validation and batch preflight accepted a target containing config.json, although the Gemini spelling was denied. The create-file route also accepted a write to that denied child through the resolved directory.
Reviewer suggestion: Preserve the requested directory spelling alongside the resolved path and check descendant names under both. Refuse deletion of a linked directory before entering its target. Apply the same checks during batch preflight, immediately before moving, and when constructing a child destination for addFile.
Goal: A request naming a ~/.gemini path is judged under the ~/.gemini rules even when a folder on the way is a link into another editable root: single delete, batch preflight, the move step, and addFile (creating a child) all refuse a denied child whether reached by the requested spelling or the resolved one. Deleting a linked ~/.gemini/config is refused before its target is entered.

## f4 MEDIUM 14/100 (likelihood 2/10 x impact 7/10), lib/registry.js:97
Finding: The registry reads a skill's frontmatter before filtering denied paths. A linked SKILL.md pointing into ~/.gemini/config/skills is read through readUserText without resolveSafe. If the skill has another allowed file, dropUnsafe removes the denied primary and retains its description on the replacement entry. An in-memory fixture confirmed the denied description remained in buildRegistry's output.
Reviewer suggestion: Filter candidate files through resolveSafe before selecting the primary or reading frontmatter. Test a linked Gemini SKILL.md alongside an allowed reference file and assert that no denied description reaches the registry.
Goal: The registry never reads or shows anything from a denied path: candidate files pass resolveSafe before a primary is chosen and before frontmatter is read.

## f5 MEDIUM 14/100 (likelihood 2/10 x impact 7/10), lib/mutate.js:455
Finding: Directory restore validates only the top-level destination. A previously trashed ~/.gemini/config directory containing config.json or hooks.json can be restored wholesale despite the new restrictions. An in-memory restore fixture reached the rename operation with a denied child.
Reviewer suggestion: Before claiming the destination, enumerate every payload entry without following directory links and check its projected destination against the current deny rules. Refuse the entire restore and preserve the trash entry if any child is denied.
Goal: Restoring a folder from the ACS trash is refused as a whole, and the trash entry kept, when any entry in it would land on a path the current deny rules refuse.

## OWNS (added to pr2-brief.md's)
lib/registry.js (f4), and in lib/mutate.js the restore and addFile paths (f3, f5); tests/batch-delete.mjs and any trash/restore test file that fits, or a new one listed in tests/SUITE.

## CHECKS
The pr2-brief.md list, plus any test file you add or change for these findings.

Commit with exactly:
- `git add lib tests`
- `git commit -m "Fix review findings: gemini rules hold through links, restore and the registry"`

STOP for new decision logic beyond applying the existing deny rules on these sibling paths. The sibling check applies once, before the commit.
