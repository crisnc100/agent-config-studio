# Catch model registry mistakes before merge

## Outcome

Keep the application in JavaScript and check the registry with TypeScript. Use one PR because the checker, first checked module, contract tests and CI step only deliver protection together.

## Phase 1 — Registry contracts and enforcement

1. Isolate pinned TypeScript and Node 20 declarations in a private typecheck/ package with a lockfile. A root tsconfig.json explicitly lists the checked files so editors can find the project. Resolve Node types from the private package. Enable strict, allowJs, checkJs, noEmit and NodeNext with an ES2022 target.
2. Type lib/models.js with JSDoc. Distinguish partial user input from the merged registry, the cache and both resolver outcomes. Treat parsed data as unknown until checked. Keep types in the module itself. Preserve runtime validation, fallback behavior, messages and exports. Prefer annotations. Limit executable changes to equivalent narrowing at the existing validation and error handling boundaries. Review every executable change against the original. No broad any, suppression comments in production or casts that simply assume valid JSON. No runtime dependencies, build step, source renames or changes in other modules.
3. Add a compile-only consumer under typecheck/ importing the real JS exports. Check valid use and prove that an invalid model value and unchecked access to a resolution result fail. Use an .mts file. Check both valid branches and guard against any at the public return and nested model value types. Include nullable source, missing family metadata, user families and nullable error. Keep each expected error on its own line with no unrelated identifiers.
4. Run the same check locally and in a separate types job on Node 20 so the offline tests stay independent of npm. Keep all existing jobs and test lists intact. Document the command, scope and how to add a module under Testing in RUNBOOK.md. Note the existing update reminder in the PR.

## Acceptance criteria

- A clean npm ci --prefix typecheck --ignore-scripts followed by npm run --prefix typecheck typecheck passes. Verify both inputs with --listFilesOnly and zero output with --listEmittedFiles. CI runs this check for pull requests.
- The consumer must reject resolveName("demo", {demo: 42}), assigning 42 to loadRegistry().registry.models.demo and assigning resolveModel("demo").id directly to a string. A caller handling both outcomes passes. Removing its expected-error directives in a temporary copy produces diagnostics on the intended invalid expressions. npm run --prefix typecheck typecheck fails if either contract is widened to any in a scratch copy.
- node tests/models.mjs, node tests/models-families.mjs, node tests/models-assist.mjs, node tests/model-id-refresh.mjs, node tests/ci-syntax-step.mjs and node tests/suite-coverage.mjs pass. Before installing the checker, run node tests/vendor-prefixes.mjs, node tests/acs-update.mjs, node tests/roles.mjs and node tests/roles-unit.mjs. CI must pass offline, guards and package checks.
- npm pack --dry-run --json shows no checker files or new runtime dependencies. Root package.json stays unchanged. Compare the packed file list with main. The runbook explains that callers outside the configured files are still unchecked.

A change in lib/models.js triggers the existing acs install-model-id reminder on update, even if only comments changed. Preserve the reminder.

## Out of scope

Future slices can cover roles and project roots, then their consumers, with the browser in a separate configuration. These are outside this PR.

## Routing

No new visual design. No exclusions.

```json
{"family":"opus","id":"claude-opus-5-5","effort":"medium","mode":"random","reason":"uniform draw from eligible builders","operatorNamed":false}
```
