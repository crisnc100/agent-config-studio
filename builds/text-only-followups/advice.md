## 1. SCOPE VERDICT

**Over-built:** the docs, comments and override parts are right-sized, but the string-literal heuristic and its tokenizer serve about 0.6% of commits and pass strings that are not wording.

## 2. ADVISORY

I changed no repo file; the measurements came from two throwaway scripts in `$TMPDIR`, using the acorn parser that Node bundles.

### Cut step 2 (string wording by denylist) from this PR

- **The wording test passes behaviour, not just wording.** All of these have a space on both sides and sit outside the denylist:
  - `server.js:158-160`: the CSP directives (`"script-src 'self'"`).
  - `tools/ask-model.mjs:102-103`: `BUILD_PREAMBLE`, the builder's instructions.
  - `packs/review-gate/runtime/review.mjs:1975-1992`: the reviewer checklists.
  - Commit 2825f30: `"warn pk-need"` → `"warn pk-not-ready"`, a CSS class list. `el(tag, cls, text)` at `public/app.js:4` takes classes as its second argument, so even a call-name rule needs argument positions.
- **Prompts in code are the same class as the agent `.md` files you already refuse.** They are not "user-facing wording", so the heuristic admits more than Cris decided.
- **A denylist fails open.** 1,071 literals in `review.mjs` and 1,073 in `public/app.js` pass the test, and every miss is a silent unreviewed push.
- **Tests pin these strings and would not run at the tip.** "No complete close covers" is in 10 test files and "Push blocked" in 4. A whole-literal pin check misses them because the source is a template (`review.mjs:4946`).
- **Demand is small.** Of 1,500 non-merge commits across all refs, compared with their parents (an upper bound for follow-ups):

  | Kind | Commits |
  |---|---|
  | docs-only or comment-only | 73 |
  | string-only | 9 |
  | of those, real wording | 7 |

  The other two were a version bump and the CSS change above.
- **The override in this same PR already covers those seven.** Cris says "skip review" and runs one line.

### Ship: docs, JS comments and the override

- **Decision 3: compare trees, not commits.** In `manifestCover`, let `atTip` (`review.mjs:4806`) accept paths that are `builds/` or text-only between the close head and the tip. Look up evidence with the close-head state for those paths.
  - This relaxes both conditions with one rule.
  - A merge from main that brings code fails the check and is reviewed as today. Do not special-case it.
  - An override record must never be an anchor.
- **Reuse `context-pass.mjs`; do not write a second checker.** `checkCommit` only compares a commit with its first parent (`:152`), so export a two-commit form. It is already installed beside `review.mjs` (`pack.json:132`). Its header at `:19` ("the review gate never trusts it") then needs rewriting.
- **Require the same regular-file mode on both sides.** The docs branch (`context-pass.mjs:173-182`) never checks mode, so a doc that is a symlink could be retargeted. The repo tracks symlinks.
- **Cut `.txt` from step 1.** All 16 tracked `.txt` files are under `builds/` or `tests/fixtures`. Keep the existing `docs/*.txt` rule (`context-pass.mjs:46`).
- **No tokenizer is needed for this.** The existing JS comment check held when I tested it for the earlier advice.

### Decision 2: only if the string path survives Question 1

- **Use a parser, not a token stream.** "Not an object key" and "not in a call to X" need syntax a token stream does not give. Compare the two ASTs with string values blanked.
- **There is no sound zero-dependency route for TS or JSX.** Cut them; this repo has none.
- **Vendor acorn as one file beside `review.mjs`.** Node's bundled copy (8.14.1 here) parsed `review.mjs`, `ask-model.mjs`, `app.js` and `server.js`, but only through `--expose-internals`, which is undocumented. Add the vendored file to `pack.json:130-134`.
- **Never load `typescript` from the repo being pushed.** The gated agent controls that code, and "if available" makes the same push pass on one machine and fail on another.
- **Use an allowlist.** A changed literal counts only as the message of `console.*` or `new Error`. That admits one of the seven real cases, which is the argument for cutting.

### Decision 4: override and summary

- **Match on the fields the record already has.** `tips` and `repoId` are logged at `review.mjs:4968-4969`.
- **`--summary` throws on an uncovered tip (`:4891`).** Print the override line with its reason and the uncovered files instead.
- **Keep `--tier-json` at `covered: false` (`:4898-4901`).** `merge.mjs:90-95` then still refuses an agent merge of an overridden tip.
- **The brief's list of instruction edits misses the copies of the opposing rule.** Left alone, they contradict the new one:
  - `packs/review-gate/instructions/review-gate.md:9-10`
  - code-review `SKILL.md`: claude `:117`, `:120`; codex `:97`, `:100`
  - build `SKILL.md`: claude `:335`, `:338`; codex `:283`, `:286`
  - `packs/KNOWN-LIMITS.md:45` also mentions the override; re-read it.
- **Keep the `--waive` half of those rules.** Edit the pack sources and reinstall.
- **"Reviews never pause" is not in the repo.** That edit lives in the home files, outside this PR.
- **Add nothing mechanical for "only after he says it".** `operatorOnly` (`:3340-3343`) already refuses agents.

## 3. QUESTIONS

1. **Given 9 string-only commits in 1,500 and the CSP, prompt and CSS examples, do you still want code wording skipped automatically in this PR?** Recommended: no. Ship docs, comments and the override now, and say "skip review" for the rare label fix.

2. **May an agent merge a PR whose tip was pushed with the override?** Recommended: no. `--tier-json` stays uncovered and you merge those yourself.
