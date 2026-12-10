# Plan: every real build records which builder made it (one PR)

Why: the builder-intent eval work (Fable + Astra advice, 2026-12-09) needs real builds to become eval data. Today no record says which builder wrote a branch: the review log has 3,500+ findings and no builder field; REVIEW_AUTHOR is used for cross-family choice but never logged.

Outcome:
1. Every `ask-model --build` that started its builder appends one JSON line to a build log beside the review log (same folder the review log resolves to; file build-log.jsonl). Fields: ts, family, model, effort, route (codex or agy), cwd/repo top level, branch, briefHash (sha256 of the prompt file), threadId when known, exit code, build.completed, build.answerMissing, and the build.git report (headBefore, headAfter, commits, files, dirty). A failure to write the log never changes the build's result or exit code; it warns on stderr.
2. A builder that does not go through ask-model (a Claude native subagent) can be recorded with one command, `ask-model --record-build --family <family> --cwd <worktree> --head-before <sha> --prompt-file <brief> [--effort <e>]`, which reads git facts from head-before to HEAD the same confined way and appends the same record with route "native-subagent". It runs no model.
3. Review records (review, fix check, slice) carry `author`: the REVIEW_AUTHOR value as resolved (family or vendor, or empty when unset).
4. The build skill (both harness copies) tells the orchestrator to run the record command after a native subagent builder's phase ends.

Out of scope: any scoring, eval runner, or ACS UI; review logic, coverage, merge; the frozen review.test.mjs; backfilling old builds.
Builder: neon (high), rotation pick.
