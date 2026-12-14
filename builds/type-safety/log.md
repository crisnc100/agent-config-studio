# Registry type checks

Opus implemented the initial phase. The orchestrator completed the boundary types and verification.

The installed resolver reads the same JavaScript as the app. Only the shipped JSON must supply both maps. The compile-only consumer checks those keys against the actual package asset. Requiring them in the shared runtime validator would change lookup behavior for incomplete defaults.

The pre-install checks covered vendor prefixes, updates, roles and role units. The compiler check also ran in an isolated directory with a clean install. Removing the three expected-error directives produced three TS2322 errors. Widening the model value, resolver result or lookup map to any failed the check, as did removing either required map from the package asset.

A comparison against 83e3daf covered exports, defaults, 66 combinations of user configuration and family files, cached results and incomplete defaults.
