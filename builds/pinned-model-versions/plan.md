# Separate model versions for a role

**Outcome.** From ACS, save one known version of a family as its own pinned entry and use it in one role, while the family and every other role stay as they are. One PR: the save, the role switch and the limits rule only make sense together.

## Decisions (Cristian)

- D1: "default we want to keep the family , but we should have a opus prev and can choose opus 5.5. Main thing i want to expeirmeent around is opus 5.6 xhigh as a code review but thats it. The resrt stay as a opus 5.5"
- D2: "WEll we need to build this now, i mean i coudl just downgrade it in the models but that changes everything and affects all roles of that."

## Agent defaults

- A saved version is an ordinary pinned `families.json` entry (`track: false`), which installed resolvers already read. No new file, key or roles.json shape.
- Which family an entry is a version of is derived from its id (`claude-opus-5-6` holds the word `opus`), so the shipped `-prev` entries follow the same rule.
- Pausing a family by name, and a Claude weekly limit that names a model, also hold back that family's pinned versions. Pausing the saved version holds back only it. `--exclude <family>` stays exact.
- Suggested name `<family>pinned`, editable. "prev" or "next" would become false when the family moves.
- Dedicated judge: no. The write is additive, recorded in history and reversible; tests can prove it.
- Builder: `{"family":"opus","id":"claude-opus-5-5","effort":"medium","mode":"explicit","reason":"operator preference for edits, relayed by the architect","operatorNamed":true}`, app delegate in this worktree.

## Acceptance

- A1: with opus at 5.5, saving 5.6 from Models and switching only the reviewer's Opus at xhigh gives `model-id --role reviewer` 5.6/xhigh in the same position; every other role that uses opus still resolves 5.5 with its effort. The reverse (family 5.6, saved 5.5) works too.
- A2: Models offers versions from the CLI's list, the shipped default and the active id, by name and id; no typing of ids. An id outside those is refused by the server.
- A3: resetting, overriding or accepting an update on the family, and a sync, leave the saved version and the roles using it unchanged. The family keeps its update alerts.
- A4: the role editor switches a model between following its family and a saved version in place, keeping order and effort, and back again.
- A5: duplicate versions, taken, reserved or list-offered names are refused with a plain reason; nothing is written.
- A6: a saved version in use cannot be removed and the refusal names the role; unused, it can.
- A7: a family pause, a subscription pause, an exhausted model-scoped weekly window and the reserve hold back a saved version; same-vendor detection sees its vendor.
- A8: existing tests pass unchanged; nothing migrates or writes user files without a press.

## Result

- A1 and A3–A8 PASS. A2 passes except when the family is overridden to another vendor's model: its shipped default is then not offered (filed LOW f8). A1, A4 (order, efforts) and A6 also checked by the orchestrator through the real server on a throwaway copy of the live config, with both this branch's `model-id` and the installed one: only the reviewer changed (`opuspinned`, 5.6, xhigh, same position), builder, explorer, judge and sub-orchestrator stayed on 5.5, in-use removal was refused, and switching back restored every role.
- A7 as built after review: a family pause holds that family and its pinned versions only; a model-scoped weekly limit counts for every entry whose id names the model.
- Evidence: `tests/models-versions.mjs`, `tests/models-versions-ui.mjs`. No existing test changed. No browser check was run.
- Review 2026-12-22-14-03-32-d6adc2: seven MEDIUM fixed, one LOW filed; the fix check's findings are deferred in `status.json`.
