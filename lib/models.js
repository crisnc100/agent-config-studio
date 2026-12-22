import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The model registry: family name → current model id, in one file.
 *
 * models.default.json ships the defaults, so a fresh machine works with no user
 * file. ~/.agent-config-studio/models.json overrides them per key — a file that
 * sets only `opus` keeps every other default. A key the defaults do not know is
 * an error, never a silent no-op: a typo'd family must not look like it worked.
 *
 * Effort is NOT here. It is policy, and it stays a literal at each call site.
 *
 * This module must stay importable on its own: bin/model-id runs it from a
 * copy outside any checkout, and it must never pull in lib/harness.js.
 */

/**
 * bin/model-id copies this file alone, so its types must be self-contained.
 *
 * @typedef {{ model: string, note?: string, effort?: string }} PickerEntry
 * @typedef {{ default?: string, picker?: PickerEntry[], retired?: Record<string, string> }} AssistHarness
 * @typedef {{ track?: boolean }} FamilyRule
 *
 * A models.json as written: checkShape has passed it, and any key may be absent.
 * @typedef {object} RegistryDoc
 * @property {1} [version]
 * @property {Record<string, string>} [models]
 * @property {Record<string, AssistHarness>} [assist]
 * @property {Record<string, FamilyRule>} [families]
 *
 * The shipped defaults, or those merged with models.json and families.json. A value in `models` is not yet a valid
 * id: resolveModel checks that.
 * @typedef {object} Registry
 * @property {1} [version]
 * @property {Record<string, string>} models
 * @property {Record<string, AssistHarness>} assist
 * @property {Record<string, FamilyRule>} [families]
 *
 * @typedef {{ id: string, addedAt: string | null, track: boolean }} UserFamily
 *
 * @typedef {object} LoadedRegistry
 * @property {Registry} registry
 * @property {Registry} defaults
 * @property {string | null} error why models.json, or the shipped file, was refused
 * @property {string | null} source the file `registry` came from; null when even the shipped file failed
 * @property {Record<string, UserFamily>} userFamilies
 * @property {Record<string, string>} familiesHidden families.json entry → why it is hidden
 * @property {string | null} familiesError
 *
 * Read `error` before `id`: exactly one is set.
 * @typedef {{ id: string, error?: undefined } | { error: string, id?: undefined }} Resolution
 */

export const DEFAULTS_PATH = fileURLToPath(new URL('../models.default.json', import.meta.url));

/** Every id must pass this before it reaches an argv. */
export const ID_RE = /^[a-z0-9][a-z0-9.\-]{0,63}$/;
export const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

/**
 * Id prefix → the vendor token: the CLI that runs it, and the binary name looked up on PATH.
 * The review runtime and public/workflow.js carry a copy of this literal (they run without this
 * module); tests/vendor-prefixes.mjs fails when a copy differs.
 */
export const VENDOR_PREFIXES = Object.freeze({ 'claude-': 'claude', 'gpt-': 'codex', 'grok-': 'grok', 'gemini-': 'agy' });

/**
 * Vendor (the CLI) → the subscription it draws on: what Usage tracks and what a pause names. agy runs on the
 * Gemini subscription; claude, codex and grok are named for theirs. An unknown vendor has none.
 */
/** @type {Readonly<Record<string, string>>} */
export const SUBSCRIPTION_OF = Object.freeze({ claude: 'claude', codex: 'codex', grok: 'grok', agy: 'gemini' });
/** @param {unknown} vendor */
export const subscriptionOf = (vendor) => (typeof vendor === 'string' && Object.hasOwn(SUBSCRIPTION_OF, vendor) ? SUBSCRIPTION_OF[vendor] : null);

/**
 * A family's vendor is its current id's prefix; here, not in models-catalog.js, so the resolver's copy carries it.
 * @param {unknown} id
 */
export function vendorOf(id) {
  if (typeof id !== 'string') return null;
  for (const [prefix, vendor] of Object.entries(VENDOR_PREFIXES)) if (id.startsWith(prefix)) return vendor;
  return null;
}

const TOP_KEYS = new Set(['version', 'models', 'assist', 'families']);
const FAMILY_KEYS = new Set(['track']);
const ASSIST_KEYS = new Set(['default', 'picker', 'retired']);
const ENTRY_KEYS = new Set(['model', 'note', 'effort']);

/** $HOME, not os.userInfo(): a redirected HOME must redirect the registry too. */
export const homeDir = () => process.env.HOME || os.homedir();
/** @param {string} [home] */
export const userPath = (home = homeDir()) => path.join(home, '.agent-config-studio', 'models.json');

/*
 * Families synced from the CLIs' model lists, in a file of their own: an older resolver or studio refuses
 * models.json whole on a family it does not know, and never opens this one. Each entry is checked on its own; one
 * this build cannot use is hidden with its reason and kept as it is by every write.
 */
/** @param {string} [home] */
export const familiesPath = (home = homeDir()) => path.join(home, '.agent-config-studio', 'families.json');
export const FAMILIES_VERSION = 1;
/** Letters only: the review gate takes nothing else as a family name, and isRawId can never mistake one for an id. */
export const FAMILY_NAME_RE = /^[a-z]{2,24}$/;
/** CLI, account and harness tokens: a family named like one would be read as it by pause and the review gate. */
export const RESERVED_FAMILY_NAMES = Object.freeze(['claude', 'codex', 'grok', 'agy', 'gemini', 'opencode']);
const FAMILY_ENTRY_KEYS = new Set(['id', 'addedAt', 'track']);

/**
 * A raw id passes through resolution unchanged; it looks like `name-<digit>…`.
 * @param {unknown} s
 */
export const isRawId = (s) => typeof s === 'string' && ID_RE.test(s) && s.includes('-') && /\d/.test(s);

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Why a families.json entry cannot be used, or null. Its id's prefix picks the CLI that runs it, so an id with no
 * known prefix could run nowhere. Any key this build does not know hides the entry, so a later build's entry is
 * never half-read.
 * @param {string} name
 * @param {unknown} entry
 * @param {Record<string, string>} shipped
 * @returns {string | null}
 */
export function familyEntryProblem(name, entry, shipped) {
  if (!FAMILY_NAME_RE.test(name)) return 'its name must be 2–24 lowercase letters';
  if (Object.hasOwn(shipped, name)) return 'a shipped family has this name';
  if (RESERVED_FAMILY_NAMES.includes(name)) return `"${name}" is reserved (a CLI or account name)`;
  if (!isObj(entry)) return 'it must be an object';
  for (const k of Object.keys(entry)) if (!FAMILY_ENTRY_KEYS.has(k)) return `it has a key this ACS does not know ("${k}")`;
  if (typeof entry.id !== 'string' || !ID_RE.test(entry.id)) return 'its id is not a valid model id';
  if (!vendorOf(entry.id)) return `its id does not start with ${Object.keys(VENDOR_PREFIXES).join(', ')}`;
  if (entry.addedAt !== undefined && typeof entry.addedAt !== 'string') return 'addedAt must be a date and time';
  if (entry.track !== undefined && typeof entry.track !== 'boolean') return 'track must be true or false';
  return null;
}

/**
 * families.json → its usable entries, the hidden ones with why, and the error that voids the whole file.
 * @param {string} home
 * @param {Record<string, string>} shipped
 * @returns {{ entries: Record<string, UserFamily>, hidden: Record<string, string>, error: string | null }}
 */
function readFamilies(home, shipped) {
  const file = familiesPath(home);
  /** @param {string | null} error */
  const none = (error) => ({ entries: {}, hidden: {}, error });
  let doc;
  // readJson throws only Errors: fs's carry a code, its own parse error does not.
  try { doc = readJson(file); } catch (err) { const e = /** @type {NodeJS.ErrnoException} */ (err); return none(e.code === 'ENOENT' ? null : e.code ? `${file}: ${e.message}` : e.message); }
  if (!isObj(doc)) return none(`${file}: must be a JSON object`);
  if (doc.version !== FAMILIES_VERSION) {
    return none(typeof doc.version === 'number' && Number.isInteger(doc.version) && doc.version > FAMILIES_VERSION
      ? `${file}: version ${doc.version} is newer than this resolver understands — run: acs install-model-id`
      : `${file}: version must be ${FAMILIES_VERSION}, got ${JSON.stringify(doc.version)}`);
  }
  if (!isObj(doc.families)) return none(`${file}: "families" must be an object`);
  /** @type {Record<string, UserFamily>} */
  const entries = {};
  /** @type {Record<string, string>} */
  const hidden = {};
  for (const [name, raw] of Object.entries(doc.families)) {
    const problem = familyEntryProblem(name, raw, shipped);
    if (problem) { hidden[name] = problem; continue; }
    // familyEntryProblem returned null, which it does only for this shape.
    const entry = /** @type {{ id: string, addedAt?: string, track?: boolean }} */ (raw);
    entries[name] = { id: entry.id, addedAt: entry.addedAt ?? null, track: entry.track !== false };
  }
  return { entries, hidden, error: null };
}

/**
 * What to add to an "unknown family" error when families.json explains it: the entry is there but hidden, or the
 * file could not be read at all. '' otherwise.
 * @param {Partial<Pick<LoadedRegistry, 'familiesHidden' | 'familiesError'>> | null | undefined} reg
 * @param {string} name
 */
export function familyNote(reg, name) {
  const at = '~/.agent-config-studio/families.json';
  if (reg?.familiesHidden && Object.hasOwn(reg.familiesHidden, name)) return ` — ${at} has it, but hidden: ${reg.familiesHidden[name]}`;
  if (reg?.familiesError) return ` — ${at} could not be read, so no family it adds is known (${reg.familiesError})`;
  return '';
}

/**
 * @param {string} where
 * @param {string} msg
 * @returns {never}
 */
function fail(where, msg) {
  throw new Error(`${where}: ${msg}`);
}

/**
 * Structure only. Id SHAPE is deliberately not checked here: the resolver
 * rejects a bad id when it is asked for it, and Assist drops a bad entry with a
 * reason, so one bad value never takes the other families down with it.
 *
 * Only the shipped defaults use the null overload. The compile-time fixture checks that file
 * for both required maps. Runtime validation intentionally accepts partial documents.
 * @overload
 * @param {unknown} doc
 * @param {string} where
 * @param {null} known
 * @returns {asserts doc is Registry}
 */
/**
 * @overload
 * @param {unknown} doc
 * @param {string} where
 * @param {Registry} known
 * @returns {asserts doc is RegistryDoc}
 */
/**
 * @param {unknown} doc
 * @param {string} where
 * @param {Registry | null} known
 * @returns {void}
 */
function checkShape(doc, where, known) {
  if (!isObj(doc)) fail(where, 'must be a JSON object');
  for (const k of Object.keys(doc)) if (!TOP_KEYS.has(k)) fail(where, `unknown key "${k}"`);
  if (doc.version !== undefined && doc.version !== 1) fail(where, `version must be 1, got ${JSON.stringify(doc.version)}`);
  if (doc.models !== undefined) {
    if (!isObj(doc.models)) fail(where, '"models" must be an object');
    for (const [k, v] of Object.entries(doc.models)) {
      if (known && !Object.hasOwn(known.models, k)) {
        fail(where, `unknown family "${k}" (known: ${Object.keys(known.models).join(', ')})`);
      }
      if (typeof v !== 'string') fail(where, `models.${k} must be a string`);
    }
  }
  if (doc.families !== undefined) {
    if (!isObj(doc.families)) fail(where, '"families" must be an object');
    const names = known ? known.models : doc.models || {};
    for (const [k, f] of Object.entries(doc.families)) {
      if (!Object.hasOwn(names, k)) fail(where, `families: unknown family "${k}"`);
      if (!isObj(f)) fail(where, `families.${k} must be an object`);
      for (const fk of Object.keys(f)) if (!FAMILY_KEYS.has(fk)) fail(where, `families.${k}: unknown key "${fk}"`);
      if (f.track !== undefined && typeof f.track !== 'boolean') fail(where, `families.${k}.track must be true or false`);
    }
  }
  if (doc.assist !== undefined) {
    if (!isObj(doc.assist)) fail(where, '"assist" must be an object');
    for (const [h, a] of Object.entries(doc.assist)) {
      if (known && !Object.hasOwn(known.assist, h)) fail(where, `unknown assist harness "${h}"`);
      if (!isObj(a)) fail(where, `assist.${h} must be an object`);
      for (const k of Object.keys(a)) if (!ASSIST_KEYS.has(k)) fail(where, `assist.${h}: unknown key "${k}"`);
      if (a.default !== undefined && typeof a.default !== 'string') fail(where, `assist.${h}.default must be a string`);
      if (a.picker !== undefined) {
        if (!Array.isArray(a.picker)) fail(where, `assist.${h}.picker must be an array`);
        a.picker.forEach((/** @type {unknown} */ e, /** @type {number} */ i) => {
          if (!isObj(e)) fail(where, `assist.${h}.picker[${i}] must be an object`);
          for (const k of Object.keys(e)) if (!ENTRY_KEYS.has(k)) fail(where, `assist.${h}.picker[${i}]: unknown key "${k}"`);
          for (const k of Object.keys(e)) if (typeof e[k] !== 'string') fail(where, `assist.${h}.picker[${i}].${k} must be a string`);
          if (typeof e.model !== 'string') fail(where, `assist.${h}.picker[${i}].model is required`);
        });
      }
      if (a.retired !== undefined) {
        if (!isObj(a.retired)) fail(where, `assist.${h}.retired must be an object`);
        for (const [k, v] of Object.entries(a.retired)) {
          if (typeof v !== 'string') fail(where, `assist.${h}.retired.${k} must be a string`);
        }
      }
    }
  }
}

/**
 * Per field within each harness: a user `picker` replaces the shipped list as a
 * whole (order is the point of a list), `default` replaces the shipped default,
 * and `retired` merges per key — so a file that only reorders the picker keeps
 * the shipped default and every saved-selection migration.
 * @param {Record<string, AssistHarness>} shipped
 * @param {Record<string, AssistHarness>} user
 * @returns {Record<string, AssistHarness>}
 */
function mergeAssist(shipped, user) {
  const out = { ...shipped };
  for (const [h, u] of Object.entries(user)) {
    const s = shipped[h] || {};
    out[h] = { ...s, ...u, retired: { ...(s.retired || {}), ...(u.retired || {}) } };
  }
  return out;
}

/**
 * Per family, per field: a user file that says nothing about a family keeps its shipped rule.
 * @param {Record<string, FamilyRule>} shipped
 * @param {Record<string, FamilyRule>} user
 * @returns {Record<string, FamilyRule>}
 */
function mergeFamilies(shipped, user) {
  const out = { ...shipped };
  for (const [k, u] of Object.entries(user)) out[k] = { ...(shipped[k] || {}), ...u };
  return out;
}

/**
 * Whether the models panel may propose a newer id for this family. A family
 * that pins the previous release on purpose says `"track": false`; it still
 * hears about retirement and removal, never about "newer".
 * @param {{ families?: Record<string, FamilyRule> }} registry
 * @param {string} family
 */
export const tracks = (registry, family) => registry.families?.[family]?.track !== false;

/**
 * An id's `-`/`.` segments, lowercased: `claude-<word>-<n>-<m>` → claude, <word>, <n>, <m>.
 * @param {unknown} id
 * @returns {string[]}
 */
export const idSegments = (id) => (typeof id === 'string' ? id.toLowerCase().split(/[-.]/) : []);

/**
 * The family this one is a pinned version of, or null. A family is one when it does not track, its id's segments
 * name another family, and they do not name itself: `opuspinned` on an opus id is a version of opus, the shipped
 * fable-prev of fable, while a pinned opus is still opus. A family pause holds the family and its versions; a
 * model-scoped usage window counts for every entry whose id names that model.
 * @param {string} family
 * @param {{ models: Record<string, string>, families?: Record<string, FamilyRule> }} registry
 * @returns {string | null}
 */
export function versionOf(family, registry) {
  if (!Object.hasOwn(registry.models, family) || tracks(registry, family)) return null;
  const segs = idSegments(registry.models[family]);
  if (segs.includes(family)) return null;
  return Object.keys(registry.models).find((other) => other !== family && segs.includes(other)) ?? null;
}

/**
 * What `versionOf` would say of a new pinned entry `name` on `id`: the family it would be saved as a version of.
 * @param {string} name
 * @param {string} id
 * @param {{ models: Record<string, string>, families?: Record<string, FamilyRule> }} registry
 * @returns {string | null}
 */
export function versionOfNew(name, id, registry) {
  return versionOf(name, { models: { ...registry.models, [name]: id }, families: { ...registry.families, [name]: { track: false } } });
}

/**
 * @param {string} file
 * @returns {unknown}
 */
function readJson(file) {
  const text = fs.readFileSync(file, 'utf8');
  try { return JSON.parse(text); } catch (e) { throw new Error(`${file}: not valid JSON (${/** @type {Error} */ (e).message})`); }
}

/** @param {string} file */
function statKey(file) {
  try {
    const st = fs.statSync(file, { bigint: true });
    return `${st.mtimeNs}:${st.ctimeNs}:${st.size}:${st.ino}`;
  } catch { return 'none'; }
}

/** @type {{ key: string, value: LoadedRegistry } | null} */
let cache = null;

/**
 * The merged registry. Never throws: a broken user file yields the shipped
 * defaults plus `error`, so a caller that must keep running (the studio) can,
 * and a caller that must refuse (the resolver) sees the error and refuses.
 *
 * Cached on the files' stat, so it is cheap to call per request and an edit
 * shows up on the next call without a restart.
 * @param {{ home?: string }} [opts]
 * @returns {LoadedRegistry}
 */
export function loadRegistry({ home = homeDir() } = {}) {
  const user = userPath(home);
  const key = `${home}\0${statKey(DEFAULTS_PATH)}\0${statKey(user)}\0${statKey(familiesPath(home))}`;
  if (cache && cache.key === key) return cache.value;

  /** @type {Omit<LoadedRegistry, 'userFamilies' | 'familiesHidden' | 'familiesError'> & { userFamilies?: undefined } | LoadedRegistry} */
  let value;
  try {
    const defaults = readJson(DEFAULTS_PATH);
    checkShape(defaults, DEFAULTS_PATH, null);
    value = { registry: defaults, defaults, error: null, source: DEFAULTS_PATH };
    if (fs.existsSync(user)) {
      try {
        const doc = readJson(user);
        checkShape(doc, user, defaults);
        value = {
          registry: {
            version: 1,
            models: { ...defaults.models, ...(doc.models || {}) },
            assist: mergeAssist(defaults.assist, doc.assist || {}),
            families: mergeFamilies(defaults.families || {}, doc.families || {}),
          },
          defaults,
          error: null,
          source: user,
        };
      } catch (e) {
        value = { registry: defaults, defaults, error: /** @type {Error} */ (e).message, source: DEFAULTS_PATH };
      }
    }
    // Added families join whichever registry that is, a broken models.json included: roles.json may name them, and
    // must not turn invalid because of an unrelated file.
    const fam = readFamilies(home, defaults.models);
    if (Object.keys(fam.entries).length) {
      const added = Object.fromEntries(Object.entries(fam.entries).map(([name, e]) => [name, e.id]));
      // A pin rides in `families`, the key tracks() already reads, so it holds like a shipped -prev family's.
      const pins = Object.fromEntries(Object.entries(fam.entries).filter(([, e]) => !e.track).map(([name]) => [name, { track: false }]));
      value = {
        ...value,
        registry: {
          ...value.registry,
          models: { ...value.registry.models, ...added },
          ...(Object.keys(pins).length ? { families: { ...(value.registry.families || {}), ...pins } } : {}),
        },
      };
    }
    value = { ...value, userFamilies: fam.entries, familiesHidden: fam.hidden, familiesError: fam.error };
  } catch (e) {
    /** @type {Registry} */
    const empty = { version: 1, models: {}, assist: {} };
    value = { registry: empty, defaults: empty, error: /** @type {Error} */ (e).message, source: null, userFamilies: {}, familiesHidden: {}, familiesError: null };
  }
  cache = { key, value };
  return value;
}

/**
 * Family → id, raw id → itself, anything else → null.
 * @param {unknown} name
 * @param {Record<string, string>} models
 * @returns {string | null}
 */
export function resolveName(name, models) {
  if (typeof name !== 'string') return null;
  if (Object.hasOwn(models, name)) return /** @type {string} */ (models[name]);
  if (isRawId(name)) return name;
  return null;
}

/**
 * The resolver's contract: an id, or an Error saying why not. A registry
 * value that is not a valid id is a failure too — it must never reach an argv.
 * @param {string} name
 * @param {{ home?: string }} [opts]
 * @returns {Resolution}
 */
export function resolveModel(name, { home = homeDir() } = {}) {
  const reg = loadRegistry({ home });
  const { registry, error } = reg;
  if (error) return { error: `model registry is invalid — ${error}` };
  const id = resolveName(name, registry.models);
  if (id === null) {
    return { error: `unknown model family "${name}" (known: ${Object.keys(registry.models).join(', ')})${familyNote(reg, name)}` };
  }
  if (!ID_RE.test(id)) return { error: `"${name}" resolves to ${JSON.stringify(id)}, which is not a valid model id` };
  return { id };
}

/* ── lint ──────────────────────────────────────────────────────────────── */

export const LINT_PATTERNS = [
  /claude-(?:opus|sonnet|fable|haiku)-\d/,
  /gpt-\d/,
  /grok-\d/,
  /gemini-\d/,
  /\b(?:Fable|Opus|Sonnet|Haiku) \d/,
  /GPT-\d/,
  /\bGrok \d/,
  /\bGemini \d/,
  // A substitution with no fallback: where model-id is not on PATH (a non-interactive shell that
  // never read .zshrc) it expands to "", and `-m ""` silently becomes the CLI's own default.
  /\$\(\s*model-id\s+[^)|]*\)/,
];

const EXCLUDE_DIRS = new Set(['.git', '.system', 'synced', 'skills_retired', 'node_modules']);

/**
 * Symlinks are not followed: the scope is what lives here, not what it points at.
 * @param {string} dir
 * @param {string[]} out
 */
function walk(dir, out) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names.sort()) {
    const abs = path.join(dir, name);
    let st;
    try { st = fs.lstatSync(abs); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      if (!EXCLUDE_DIRS.has(name)) walk(abs, out);
    } else if (st.isFile() && !name.includes('.bak')) {
      out.push(abs);
    }
  }
}

/**
 * @param {string} dir
 * @param {string[]} out
 * @param {number} depth
 */
function projectReviewConfigs(dir, out, depth) {
  if (depth > 6) return;
  let names;
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names.sort()) {
    if (name === 'node_modules' || name === '.git') continue;
    const abs = path.join(dir, name);
    let st;
    try { st = fs.lstatSync(abs); } catch { continue; }
    if (!st.isDirectory()) continue;
    if (name === '.claude') {
      const f = path.join(abs, 'review-config.json');
      if (fs.existsSync(f)) out.push(f);
      continue;
    }
    projectReviewConfigs(abs, out, depth + 1);
  }
}

/**
 * The user-facing lint scope. ACS's own source is held to this by a test instead.
 * @param {string} [home]
 */
export function lintScope(home = homeDir()) {
  /** @type {string[]} */
  const out = [];
  walk(path.join(home, '.claude', 'skills'), out);
  walk(path.join(home, '.codex', 'skills'), out);
  for (const f of ['CLAUDE.md', 'advisor-config.json', 'review-config.json', 'investigate-config.json']) {
    const abs = path.join(home, '.claude', f);
    if (fs.existsSync(abs)) out.push(abs);
  }
  for (const dir of projectRoots(home)) projectReviewConfigs(dir, out, 0);
  return out;
}

/* ── roots.json entries ──────────────────────────────────────────────── */

/*
 * The structural rules for one roots.json entry. They live here, not in
 * lib/roots.js, because this module must stay standalone (bin/model-id
 * --install copies it alone) and still apply them; lib/roots.js imports them
 * from here and adds the location rules on top.
 */
const ROOT_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

/**
 * Ids a root may not take. A read root's id becomes its skills' `source`
 * (lib/skills.js) and the export's folder token (lib/zip.js), so one named
 * after a fixed source or token would pass for global or edit-root skills.
 */
export const RESERVED_IDS = new Set(['global-claude', 'global-codex', 'global-agents', 'project', 'global', 'codex', 'agents']);

/**
 * A plain reason this entry is malformed, or null. Nothing here touches the filesystem.
 * @param {unknown} root
 * @param {(p: string) => boolean} isAbsolute
 * @returns {string | null}
 */
export function entryProblem(root, isAbsolute) {
  if (!isObj(root)) return 'an entry must be an object';
  if (typeof root.id !== 'string' || !ROOT_ID_RE.test(root.id)) return 'its id must be lowercase letters, numbers and dashes';
  if (RESERVED_IDS.has(root.id)) return `the id "${root.id}" is reserved for the studio's own skill sources — pick another`;
  if (typeof root.label !== 'string' || !root.label.trim() || root.label.length > 80) return 'its label must be 1–80 characters';
  if (root.access !== 'edit' && root.access !== 'read') return 'access must be "edit" or "read"';
  if (typeof root.path !== 'string' || !root.path) return 'a path is required';
  if (!isAbsolute(root.path)) return `${root.path} is not an absolute path`;
  return null;
}

/**
 * The project folders to look for review configs in: every root in
 * ~/.agent-config-studio/roots.json, read here rather than through
 * lib/roots.js because this module runs standalone (bin/model-id --install
 * copies it alone). An entry must pass the registry's own entry rules
 * (entryProblem, above), and be a directory that is not HOME itself or above it (a scan
 * of all of HOME is what the registry exists to avoid). A missing or unreadable
 * file, or one that is not `{roots: [...]}`, means no project folders — never
 * a guessed default. A root removed from the file is simply not scanned.
 * @param {string} [home]
 */
export function projectRoots(home = homeDir()) {
  /** @type {unknown} */
  let doc;
  try { doc = JSON.parse(fs.readFileSync(path.join(home, '.agent-config-studio', 'roots.json'), 'utf8')); }
  catch { return []; }
  if (!isObj(doc) || !Array.isArray(doc.roots)) return [];
  let realHome = home;
  try { realHome = fs.realpathSync(home); } catch {}
  /** @type {string[]} */
  const out = [];
  /** @type {unknown[]} */
  const roots = doc.roots;
  for (const candidate of roots) {
    // The registry's own entry rules: what loadRoots skips, this skips.
    if (entryProblem(candidate, path.isAbsolute)) continue;
    const r = /** @type {{path: string, access: 'read' | 'edit'}} */ (candidate);
    let real;
    try { real = fs.realpathSync(r.path); if (!fs.statSync(real).isDirectory()) continue; } catch { continue; }
    if (real === realHome || realHome.startsWith(real + path.sep) || real === path.parse(real).root) continue;
    // The registry refuses an edit folder outside HOME (lib/roots.js); so does this.
    if (r.access === 'edit' && !real.startsWith(realHome + path.sep)) continue;
    if (!out.includes(real)) out.push(real);
  }
  return out;
}

/**
 * @param {string[] | null} [paths]
 * @param {{ home?: string }} [opts]
 */
export function lint(paths = null, { home = homeDir() } = {}) {
  const files = [];
  if (paths && paths.length) {
    for (const p of paths) {
      const abs = path.resolve(p);
      let st;
      try { st = fs.lstatSync(abs); } catch { files.push(abs); continue; }
      if (st.isDirectory()) walk(abs, files); else files.push(abs);
    }
  } else {
    files.push(...lintScope(home));
  }
  const hits = [];
  for (const file of files) {
    let buf;
    try { buf = fs.readFileSync(file); } catch (e) { hits.push({ file, line: 0, match: `unreadable: ${/** @type {Error} */ (e).message}` }); continue; }
    if (buf.includes(0)) continue;
    buf.toString('utf8').split('\n').forEach((text, i) => {
      for (const re of LINT_PATTERNS) {
        const m = text.match(re);
        if (m) { hits.push({ file, line: i + 1, match: m[0], text: text.trim().slice(0, 160) }); break; }
      }
    });
  }
  return { files: files.length, hits };
}

/* ── sidecars ──────────────────────────────────────────────────────────── */

/**
 * Files the CLIs own, which the registry cannot. Every id there that is not a
 * current registry value is reported — after a bump that is the list of edits
 * still to make by hand. Reported, never rewritten.
 * @param {{ home?: string }} [opts]
 */
export function sidecars({ home = homeDir() } = {}) {
  const { registry } = loadRegistry({ home });
  const current = new Set(Object.values(registry.models));
  const families = new Set(Object.keys(registry.models));
  /** @param {unknown} v */
  const stale = (v) => {
    const bare = String(v).replace(/\[[^\]]*\]$/, '');
    return !current.has(bare) && !families.has(bare);
  };
  const out = [];

  const settings = path.join(home, '.claude', 'settings.json');
  if (fs.existsSync(settings)) {
    try {
      const j = JSON.parse(fs.readFileSync(settings, 'utf8'));
      /** @type {unknown} */
      const model = j.model;
      /** @type {unknown} */
      const modelSettings = j.modelSettings;
      if (typeof model === 'string' && stale(model)) out.push({ file: settings, where: 'model', value: model });
      if (isObj(modelSettings)) {
        for (const k of Object.keys(modelSettings)) {
          if (stale(k)) out.push({ file: settings, where: `modelSettings[${JSON.stringify(k)}]`, value: k });
        }
      }
    } catch (e) {
      out.push({ file: settings, where: 'parse', value: /** @type {Error} */ (e).message });
    }
  }

  const toml = path.join(home, '.codex', 'config.toml');
  if (fs.existsSync(toml)) {
    fs.readFileSync(toml, 'utf8').split('\n').forEach((line, i) => {
      const m = line.match(/^\s*model\s*=\s*"([^"]+)"/);
      if (m && stale(m[1])) out.push({ file: toml, where: `line ${i + 1} model`, value: m[1] });
    });
  }
  return out;
}
