# Plan: Antigravity builds are not cut off at a hidden 30 minutes (one PR)

Evidence (2026-12-10, builder-intent eval): two Neon builds ended at 1,803 s and 1,805 s with only "agy builder failed (exit 3)". tools/ask-model.mjs:233 sets AGY_PRINT_TIMEOUT = '1800s' and passes it as `--print-timeout` (:658); agy's help: "Optional time limit for print mode; 0 waits until the turn completes". No quota or rate-limit error was logged and the Gemini quota was at 27%. A third build finished at 1,774 s, just under the limit.

Outcome:
1. The agy print timeout can be set per call: `ask-model … --timeout-min <N>` (and the env ASK_MODEL_AGY_TIMEOUT_MIN for callers that can't add a flag), whole minutes, positive; invalid values exit 64. Without either, the current 30 minutes stays the default.
2. When agy stops because the print timeout ran out, ask-model says so in plain words, e.g. "agy stopped at its 30-minute limit (--timeout-min to raise it)", in stderr and in the --json result (e.g. a `timedOut: true` / reason field), for every agy mode that uses the print timeout, not only --build. Other agy failures keep today's message.
3. The benchmark runner is out of scope (it lives outside this repo); the orchestrator will pass the new flag from it.

Out of scope: codex/claude/grok timeouts; changing the 30-minute default; agy's other flags; review logic.
Builder: opus (medium), rotation pick; native subagent.
