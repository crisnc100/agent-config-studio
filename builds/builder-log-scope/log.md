# Builder log: builder-log-scope

- Used the approved "Tested" wording verbatim for line 89 in both copies, keeping "It never pushes…" unchanged. The mixed voice ("It records… Otherwise put… Commit…") is the approved text, so it was not smoothed.
- Build step 3: dropped the logging clause and "and build folder", leaving "and commits the phase." The builder contract at line 89 now governs records.
- Codex line 120: "Builders commit the code and build folder before each review" became "Builders commit before each review" (brief's example).
- Left as is (orchestrator-side or not a builder grant): "Work in a folder for the task (e.g. `builds/<slug>/`)" (Claude 169), Codex section heading 118, Codex 99 "The worker runs its checks and commits the phase", launch.md staging-path guidance, and the review-gate/orca/pr pack mentions of the build folder.
- No repo test pins the changed text (grep of tests/ for the old phrases found nothing); all three named checks pass.
