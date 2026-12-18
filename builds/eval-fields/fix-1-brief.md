Follow-up fix, same brief (builds/eval-fields/brief.md) and same owner decisions, scope narrowed to one file. The branch is now at c0ebaa75, pushed as PR #175.

DONE MEANS: CI offline job on Linux fails tests/build-eval-fields.mjs:52 (called via run() at :30) in both strict /bin/bash and /bin/zsh with "/bin/bash: line 11: /dev/stdout: No such device or address". Cause: the claude-harness Codex snippet (RESUME_FLAG=…) redirects `>"$PHASE_RESULT"`, and the test sets PHASE_RESULT=/dev/stdout, which on Linux reopens Node's pipe/socket and fails. Fix the test only: for that route, give PHASE_RESULT a fresh temporary regular file (use tempDir from ./fixtures/cleanup.mjs, as the file already does) and read the NUL-separated args from that file's actual content. Every other route keeps reading captured stdout exactly as now. All existing assertions, cases (unset, empty, each field alone, all fields with resume), shells and harnesses stay; nothing loosened or removed. Passing on macOS is not enough: the fix must not depend on /dev/stdout anywhere.

OWNS: tests/build-eval-fields.mjs only. MUST NOT TOUCH: launch.md files, SKILL.md, every other test, runtime, builds/eval-fields/status*. Do not fix the filed LOW f1 (zsh -f) or anything else.

CHECKS (foreground): `node tests/build-eval-fields.mjs`, `node tests/suite-coverage.mjs`. Report command, exit and counts. Also run `grep -n "/dev/stdout" tests/build-eval-fields.mjs` and report it returns nothing.

Commit (test-only): `git add -- tests/build-eval-fields.mjs` then `git commit -m "Eval fields test reads the Codex launch output from a temp file instead of /dev/stdout"`. In your report, name each changed line/assertion and the behavior it still guards. Never push, open a PR, merge, or run reviews or other models.

STOP and report with a recommended answer if the fix needs any file other than tests/build-eval-fields.mjs or any assertion would weaken. Before your commit, run the sibling check from the brief once (other places in the test that pass /dev/stdout or depend on stdout capture) and include the list.
