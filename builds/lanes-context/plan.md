# Review lanes and the context checker

One PR on `co/refine-review-lanes-context-checker`, two phases. Both fixes are small changes to the review-gate runtime and its tests. Each phase commits separately.

1. Measure logged HIGH reviews, narrow the default subject names, and exempt docs, tests and static assets under configured folders. Preserve explicit files, the two built-in folders, agent instructions, risk paths and always-human rules.
2. Accept provable whole-line comment edits when the scanner cannot map a file. Preserve code, directives, literal contents and generated blocks. The PR helper owns docs-table schema handling.
