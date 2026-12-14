# Type safety for the model registry

Agent Config Studio runs JavaScript directly on Node 20 or newer and in the browser. PRODUCT.md requires a dependency-free app. The root package ships lib/, bin/, tools/, public/ and packs/. A private typecheck/ package would stay outside that list. CI checks syntax and runs behavior tests. No compiler is needed to run the app.

A TypeScript 5.9.3 probe using Node 20 declarations, ES2022, NodeNext, allowJs, checkJs, strict and noEmit on server.js, lib/*.js, lib/usage/*.js and public/*.js at 327eb0c reported 6,694 diagnostics, including 3,086 untyped parameters. This measures migration work, not bug count. Checking lib/models.js alone produced 59 diagnostics. Its imports are Node built-ins. The resolver ships a copy of this module, so runtime imports and file layout matter.

loadRegistry merges shipped defaults, user overrides and extra families. The error path still returns a registry. resolveModel returns either an id or an error. Both lib/agent.js and bin/model-id.mjs consume that result. lib/roles.js and the panels consume the registry. Existing callers outside the initial check will only get editor assistance. External JSON still requires runtime validation.

The implementation base is 83e3daf. The additional changes in #152 are outside this scope.

A scratch .mts consumer of the unmodified module accepted a numeric model id both in resolveName and the returned registry. It also accepted assigning resolveModel(...).id directly to string. Keep all three as regression cases. bin/acs checks the installed resolver by file content. tests/acs-update.mjs verifies the reinstall reminder.
