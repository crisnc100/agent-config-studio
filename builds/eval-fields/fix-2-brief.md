One more test-only fix, same scope and rules as the last message (OWNS tests/build-eval-fields.mjs only; nothing else).

Finding from the test-change review (f1 LOW 8/100, review 2026-12-18-19-59-47-ce0b73, tests/build-eval-fields.mjs:32): the RESUME_FLAG route parses only the temp PHASE_RESULT file and discards captured stdout, so an extra ask-model call printed to stdout in that block would no longer fail the fields assertions.

DONE MEANS: for the RESUME_FLAG route, the parsed args are the captured stdout followed by the temp file's content, so an extra ask-model call printing to stdout again fails the existing --build count / fields deepEqual assertions. Other routes unchanged. No /dev/stdout anywhere. All assertions and cases kept. Suggestion: const output = stdout + (env.PHASE_RESULT ? readFileSync(env.PHASE_RESULT, 'utf8') : '').

CHECKS: node tests/build-eval-fields.mjs; grep -n "/dev/stdout" tests/build-eval-fields.mjs (expect nothing).

Commit: git add -- tests/build-eval-fields.mjs; git commit -m "Eval fields test checks the Codex launch's stdout as well as its result file". Never push, open a PR, merge, or run reviews or other models.
