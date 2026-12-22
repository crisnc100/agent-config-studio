import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EFFORTS, ID_RE, familyNote, homeDir, idSegments, loadRegistry, resolveName, subscriptionOf, versionOf, vendorOf } from './models.js';

/**
 * Roles and flavor: which family does which job, and how to brief each one.
 *
 * A file pair of its own, beside the model registry rather than inside it:
 * lib/roles.default.json ships each family's flavor and the roles a legacy
 * file is filled from (beside this module, so the resolver's copy of lib/ carries it)
 * and ~/.agent-config-studio/roles.json holds the user's choices. models.json
 * and its schema are untouched, so a resolver installed before roles existed
 * keeps working against any data.
 *
 * A role runs only the family the user chose. A shipped role is never
 * offered and never an answer: with no roles.json, or a
 * version 2 one that does not set it, the role is unset and resolving it
 * refuses with the fix. A version 1 roles.json (written before this rule)
 * keeps what it always meant — the shipped roles fill what it leaves out —
 * until `acs packs install`/`update` writes those roles out and makes it
 * version 2; an older resolver refuses version 2 rather than guess.
 *
 * Merging, per role and per family's flavor, field by field: a user field
 * replaces the default (a list replaces the whole list, never concatenates)
 * and `null` clears it. Resolution never reads a catalog and never
 * substitutes a family: `use` is an ordered preference list, the first entry
 * is the answer, and `alt` is a second opinion a caller asks for by name.
 * Either may be a family name or `{family, effort}`: the effort that model
 * runs at in this role, over the role's effort and the family's flavor.
 *
 * Standalone like lib/models.js: bin/model-id --install copies the pair of
 * them, and neither may pull in the studio.
 */

export const ROLES_DEFAULTS_PATH = fileURLToPath(new URL('./roles.default.json', import.meta.url));
export const rolesUserPath = (home = homeDir()) => path.join(home, '.agent-config-studio', 'roles.json');

export const ROLE_RE = /^[a-z][a-z0-9-]{0,31}$/;
/** The user file version whose roles are only what it says; 1 (or none) is filled from the shipped roles, which exist only for that. */
export const ROLES_VERSION = 2;
/** A user document the shipped roles still fill: one written before roles were chosen at install. */
export const isLegacy = (doc) => doc !== null && doc?.version !== ROLES_VERSION;
export const LIMITS = Object.freeze({ brief: 600, item: 160, items: 12, note: 160, use: 8, avoid: 12 });

const TOP_KEYS = new Set(['version', 'roles', 'flavor']);
const ROLE_KEYS = ['use', 'effort', 'alt', 'note'];
const FLAVOR_KEYS = new Set(['likes', 'quirks', 'brief', 'effort', 'avoid']);
export const ROLE_FIELDS = [...ROLE_KEYS, 'pick'];
export const FLAVOR_FIELDS = [...FLAVOR_KEYS];
export const roleFields = () => ROLE_FIELDS;

export const BUILDER_PICK_MODES = Object.freeze(['ordered', 'random', 'jev']);
/** Every role's pick may hold the usage reserve; the rest of a pick policy is the builder's alone. */
const RESERVE_KEYS = ['reservePercent', 'reserveResetDays'];
const BUILDER_ONLY_PICK_KEYS = ['mode', 'design', 'exclude'];
const PICK_KEYS = [...BUILDER_ONLY_PICK_KEYS, ...RESERVE_KEYS];
/** Within this many days of a window's reset, a role's reserve no longer holds a family back. */
export const DEFAULT_RESERVE_RESET_DAYS = 2;

/** C0, DEL, C1, line/paragraph separators and bidi overrides: none may hide in a brief. */
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (where, msg) => { throw new Error(`${where}: ${msg}`); };

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

/** The user file's bytes, or null when there is none. */
export function readUserRoles(home = homeDir()) {
  try { return readText(rolesUserPath(home)); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

function text(where, v, max) {
  if (typeof v !== 'string') fail(where, 'must be a string');
  if (!v.trim()) fail(where, 'must not be empty');
  if (v.length > max) fail(where, `is ${v.length} characters; the limit is ${max}`);
  if (CONTROL_RE.test(v)) fail(where, 'contains a control character (newlines included)');
}

const noNote = () => '';

/** `note(name)` explains an unknown family that families.json holds but hides, or cannot be read for. */
function family(where, v, families, note = noNote) {
  if (typeof v !== 'string') fail(where, 'must be a family name');
  if (!families.includes(v)) fail(where, `unknown family "${v}" (known: ${families.join(', ')})${note(v)}`);
}

const MEMBER_KEYS = ['family', 'effort'];

/** A role member: a family name, or `{family, effort}` with both keys and nothing else. */
function member(where, v, families, note = noNote) {
  if (!isObj(v)) return family(where, v, families, note);
  for (const k of Object.keys(v)) if (!MEMBER_KEYS.includes(k)) fail(where, `unknown key "${k}" (allowed: ${MEMBER_KEYS.join(', ')})`);
  if (v.family === undefined) fail(where, '"family" is required');
  family(`${where}.family`, v.family, families, note);
  if (!EFFORTS.has(v.effort)) fail(`${where}.effort`, `${JSON.stringify(v.effort)} is not one of ${[...EFFORTS].join('/')}`);
}

/** A member's family and its own effort (null when it has none). */
export const memberOf = (m) => (isObj(m) ? { family: m.family, effort: m.effort } : { family: m, effort: null });

/** Role names a family should not be given. A name no role has is allowed here: avoidWarnings reports it. */
function roleList(where, v) {
  if (!Array.isArray(v)) fail(where, 'must be a list of role names');
  if (v.length > LIMITS.avoid) fail(where, `has ${v.length} roles; the limit is ${LIMITS.avoid}`);
  v.forEach((s, i) => { if (typeof s !== 'string' || !ROLE_RE.test(s)) fail(`${where}[${i}]`, `role name ${JSON.stringify(s)} must match [a-z][a-z0-9-]{0,31}`); });
  if (new Set(v).size !== v.length) fail(where, 'names a role twice');
}

function list(where, v) {
  if (!Array.isArray(v)) fail(where, 'must be a list of strings');
  if (v.length > LIMITS.items) fail(where, `has ${v.length} items; the limit is ${LIMITS.items}`);
  v.forEach((s, i) => text(`${where}[${i}]`, s, LIMITS.item));
}

function checkReserve(where, pick) {
  const reserve = pick.reservePercent;
  if (reserve !== undefined && (!Number.isFinite(reserve) || reserve < 0 || reserve > 100)) {
    fail(`${where}.reservePercent`, 'must be a number between 0 and 100');
  }
  const days = pick.reserveResetDays;
  if (days !== undefined && (!Number.isFinite(days) || days < 0)) fail(`${where}.reserveResetDays`, 'must be a number of days, 0 or more');
}

function checkRolePick(where, pick) {
  if (!isObj(pick)) fail(where, 'must be an object');
  for (const k of Object.keys(pick)) {
    if (BUILDER_ONLY_PICK_KEYS.includes(k)) fail(where, `unknown key "${k}": only the builder role can set ${BUILDER_ONLY_PICK_KEYS.join(', ')} (allowed here: ${RESERVE_KEYS.join(', ')})`);
    if (!RESERVE_KEYS.includes(k)) fail(where, `unknown key "${k}" (allowed: ${RESERVE_KEYS.join(', ')})`);
  }
  checkReserve(where, pick);
}

function checkBuilderPick(where, pick, families, note) {
  if (!isObj(pick)) fail(where, 'must be an object');
  for (const k of Object.keys(pick)) {
    if (!PICK_KEYS.includes(k)) fail(where, `unknown key "${k}" (allowed: ${PICK_KEYS.join(', ')})`);
  }
  if (!BUILDER_PICK_MODES.includes(pick.mode)) fail(`${where}.mode`, `must be one of ${BUILDER_PICK_MODES.join('/')}`);
  if (pick.design !== undefined) family(`${where}.design`, pick.design, families, note);
  if (pick.exclude !== undefined) {
    // Not limited to the lineup: a lineup edit (packs --set-role rewrites use) must not invalidate the whole file.
    if (!Array.isArray(pick.exclude)) fail(`${where}.exclude`, 'must be a list of families');
    pick.exclude.forEach((f, i) => family(`${where}.exclude[${i}]`, f, families, note));
    if (new Set(pick.exclude).size !== pick.exclude.length) fail(`${where}.exclude`, 'names a family twice');
  }
  checkReserve(where, pick);
}

/**
 * Structure and values, strictly: an unknown key, family or effort refuses
 * the whole file with the path of the first thing wrong. `shipped` is the
 * defaults document when checking a user file, which may clear a default
 * field with null; the defaults themselves may not.
 */
export function checkRoles(doc, where, { families, shipped = null, note = noNote }) {
  const user = shipped !== null;
  if (!isObj(doc)) fail(where, 'must be a JSON object');
  for (const k of Object.keys(doc)) if (!TOP_KEYS.has(k)) fail(where, `unknown key "${k}" (allowed: ${[...TOP_KEYS].join(', ')})`);
  if (doc.version !== undefined && doc.version !== 1 && doc.version !== ROLES_VERSION) {
    if (Number.isInteger(doc.version) && doc.version > ROLES_VERSION) {
      fail(where, `version ${doc.version} is newer than this resolver understands — run: acs install-model-id`);
    }
    fail(where, `version must be 1 or ${ROLES_VERSION}, got ${JSON.stringify(doc.version)}`);
  }
  if (doc.roles !== undefined) {
    if (!isObj(doc.roles)) fail(where, '"roles" must be an object');
    for (const [name, r] of Object.entries(doc.roles)) {
      const at = `${where}: roles.${name}`;
      if (!ROLE_RE.test(name)) fail(where, `role name ${JSON.stringify(name)} must match [a-z][a-z0-9-]{0,31}`);
      if (!isObj(r)) fail(at, 'must be an object');
      const allowed = roleFields(name);
      for (const k of Object.keys(r)) {
        if (!allowed.includes(k)) fail(at, `unknown key "${k}" (allowed: ${allowed.join(', ')})`);
      }
      if (r.pick !== undefined) {
        if (name === 'builder') checkBuilderPick(`${at}.pick`, r.pick, families, note);
        else checkRolePick(`${at}.pick`, r.pick);
      }
      const isDefault = user && Object.hasOwn(shipped.roles || {}, name);
      if (r.use === undefined && !isDefault) fail(at, '"use" is required for a role the defaults do not have');
      if (r.use === null) fail(`${at}.use`, 'cannot be cleared; reset the role to unset it');
      if (r.use !== undefined) {
        const use = typeof r.use === 'string' ? [r.use] : r.use;
        if (!Array.isArray(use) || !use.length) fail(`${at}.use`, 'must be a family or a non-empty list of families');
        if (use.length > LIMITS.use) fail(`${at}.use`, `has ${use.length} families; the limit is ${LIMITS.use}`);
        use.forEach((f, i) => member(`${at}.use${Array.isArray(r.use) ? `[${i}]` : ''}`, f, families, note));
        if (new Set(use.map((m) => memberOf(m).family)).size !== use.length) fail(`${at}.use`, 'names a family twice');
      }
      for (const k of ['effort', 'alt', 'note']) {
        if (r[k] === null) { if (!user) fail(`${at}.${k}`, 'null only clears a default, in the user file'); continue; }
        if (r[k] === undefined) continue;
        if (k === 'effort' && !EFFORTS.has(r.effort)) fail(`${at}.effort`, `${JSON.stringify(r.effort)} is not one of ${[...EFFORTS].join('/')}`);
        if (k === 'alt') member(`${at}.alt`, r.alt, families, note);
        if (k === 'note') text(`${at}.note`, r.note, LIMITS.note);
      }
    }
  }
  if (doc.flavor !== undefined) {
    if (!isObj(doc.flavor)) fail(where, '"flavor" must be an object');
    for (const [f, fl] of Object.entries(doc.flavor)) {
      const at = `${where}: flavor.${f}`;
      if (!families.includes(f)) fail(where, `flavor: unknown family "${f}" (known: ${families.join(', ')})${note(f)}`);
      if (!isObj(fl)) fail(at, 'must be an object');
      for (const k of Object.keys(fl)) if (!FLAVOR_KEYS.has(k)) fail(at, `unknown key "${k}" (allowed: ${[...FLAVOR_KEYS].join(', ')})`);
      for (const k of FLAVOR_FIELDS) {
        if (fl[k] === null) { if (!user) fail(`${at}.${k}`, 'null only clears a default, in the user file'); continue; }
        if (fl[k] === undefined) continue;
        if (k === 'brief') text(`${at}.brief`, fl.brief, LIMITS.brief);
        else if (k === 'effort') { if (!EFFORTS.has(fl.effort)) fail(`${at}.effort`, `${JSON.stringify(fl.effort)} is not one of ${[...EFFORTS].join('/')}`); }
        else if (k === 'avoid') roleList(`${at}.avoid`, fl.avoid);
        else list(`${at}.${k}`, fl[k]);
      }
    }
  }
}

/** Field by field: user over default, null clears, and where each field came from. */
function mergeEntries(shipped = {}, user = {}) {
  const out = {};
  const from = {};
  for (const name of new Set([...Object.keys(shipped), ...Object.keys(user)])) {
    const s = shipped[name] || {};
    const u = user[name] || {};
    const merged = {};
    const prov = {};
    for (const [k, v] of Object.entries(s)) { merged[k] = v; prov[k] = 'default'; }
    for (const [k, v] of Object.entries(u)) {
      if (v === null) { delete merged[k]; prov[k] = 'cleared'; } else { merged[k] = v; prov[k] = 'user'; }
    }
    out[name] = merged;
    from[name] = prov;
  }
  return { out, from };
}

const useList = (use) => (typeof use === 'string' ? [use] : use);

/**
 * Shipped roles added after roles were chosen at install: a legacy document is
 * never filled with them, and migration never writes them out, so they stay
 * unset until the user chooses their models.
 */
export const INSTALL_ONLY_ROLES = Object.freeze(['security', 'writer']);
const legacyShipped = (roles = {}) => Object.fromEntries(Object.entries(roles).filter(([name]) => !INSTALL_ONLY_ROLES.includes(name)));

/**
 * The roles a legacy user document leaves to the shipped ones, written out:
 * each shipped role as it merges today (nulls dropped), for every one whose
 * user entry differs from that. Null for a version 2 document or none.
 */
export function legacyFill(defaults, user) {
  if (!isLegacy(user)) return null;
  const shipped = legacyShipped(defaults.roles);
  const { out } = mergeEntries(shipped, user.roles);
  const fill = {};
  for (const name of Object.keys(shipped)) {
    if (JSON.stringify(out[name]) !== JSON.stringify(user.roles?.[name])) fill[name] = out[name];
  }
  return fill;
}

/**
 * Merge a checked defaults document with a checked user document (or none).
 * Only a legacy user document takes the shipped roles; otherwise a shipped
 * role the user has not given a family is in `unset`, not `roles`. Each
 * merged role's `use` and `alt` are family names; `members` and `altMember`
 * carry each one's own effort beside it.
 */
export function mergeRoles(defaults, user = null) {
  const r = mergeEntries(isLegacy(user) ? legacyShipped(defaults.roles) : {}, user?.roles);
  const f = mergeEntries(defaults.flavor, user?.flavor);
  for (const [name, role] of Object.entries(r.out)) {
    if (role.use === undefined) { delete r.out[name]; delete r.from[name]; continue; }
    role.members = useList(role.use).map(memberOf);
    role.use = role.members.map((m) => m.family);
    if (role.alt !== undefined) {
      role.altMember = memberOf(role.alt);
      role.alt = role.altMember.family;
    }
  }
  const custom = Object.keys(r.out).filter((n) => !Object.hasOwn(defaults.roles || {}, n));
  const unset = Object.keys(defaults.roles || {}).filter((n) => !Object.hasOwn(r.out, n)).sort();
  return { roles: r.out, flavor: f.out, provenance: { roles: r.from, flavor: f.from }, custom, unset };
}

function statKey(file) {
  try {
    const st = fs.statSync(file, { bigint: true });
    return `${st.mtimeNs}:${st.ctimeNs}:${st.size}:${st.ino}`;
  } catch { return 'none'; }
}

let cache = null;

/**
 * The merged roles. Never throws: a broken user file yields the defaults plus
 * `error`, for the studio to show and the resolver to refuse on. Families
 * are the shipped ones and those added in families.json (a user models.json
 * cannot add one).
 */
export function loadRoles({ home = homeDir() } = {}) {
  const user = rolesUserPath(home);
  const reg = loadRegistry({ home });
  const key = `${home}\0${statKey(ROLES_DEFAULTS_PATH)}\0${statKey(user)}`;
  if (cache && cache.key === key && cache.reg === reg) return cache.value;

  const families = Object.keys(reg.registry.models || {});
  const note = (name) => familyNote(reg, name);
  const parse = (file, body) => {
    try { return JSON.parse(body); } catch (e) { throw new Error(`${file}: not valid JSON (${e.message})`); }
  };
  let value;
  let defaults;
  try {
    let body;
    try { body = readText(ROLES_DEFAULTS_PATH); }
    catch (e) {
      throw new Error(e.code === 'ENOENT'
        ? `${ROLES_DEFAULTS_PATH} is missing beside this resolver — run: acs install-model-id`
        : `${ROLES_DEFAULTS_PATH}: ${e.message}`);
    }
    defaults = parse(ROLES_DEFAULTS_PATH, body);
    checkRoles(defaults, ROLES_DEFAULTS_PATH, { families });
  } catch (e) {
    const empty = { roles: {}, flavor: {}, provenance: { roles: {}, flavor: {} }, custom: [], unset: [] };
    value = { ...empty, defaults: { roles: {}, flavor: {} }, user: null, families, error: e.message, source: null };
    cache = { key, reg, value };
    return value;
  }
  value = { ...mergeRoles(defaults), defaults, user: null, families, error: null, source: ROLES_DEFAULTS_PATH };
  let body = null;
  try { body = readUserRoles(home); } catch (e) { value = { ...value, error: `${user}: ${e.message}` }; }
  if (body !== null) {
    try {
      const doc = parse(user, body);
      checkRoles(doc, user, { families, shipped: defaults, note });
      value = { ...mergeRoles(defaults, doc), defaults, user: doc, legacy: isLegacy(doc), families, error: null, source: user };
    } catch (e) {
      value = { ...value, error: e.message };
    }
  }
  cache = { key, reg, value };
  return value;
}

/** Every role name, set or not: the set ones in their file order, then the unset ones. */
const knownRoles = (loaded) => [...new Set([...Object.keys(loaded.roles), ...(loaded.unset || [])])];

/** A family's id through the model registry, or the reason it has none. */
function idFor(family, models) {
  const id = resolveName(family, models);
  if (id === null) return { error: `unknown model family "${family}"` };
  if (!ID_RE.test(id)) return { error: `"${family}" resolves to ${JSON.stringify(id)}, which is not a valid model id` };
  return { id };
}

/**
 * A member's effort and where it came from: its own in this role, else the
 * role's, else its family's flavor effort, else empty — never guessed.
 */
export function memberEffort(m, role, flavor) {
  if (m.effort) return { effort: m.effort, source: 'member' };
  if (role.effort) return { effort: role.effort, source: 'role' };
  const fl = flavor[m.family]?.effort;
  return fl ? { effort: fl, source: 'flavor' } : { effort: '', source: '' };
}

/** The packs whose skills need a role, for the fix line (lib/packs.js ROLE_NEEDS has the full map). */
const ROLE_PACK = { reviewer: 'review-gate', security: 'review-gate', writer: 'review-gate', advisor: 'advisor', judge: 'build', builder: 'build' };

/** The one line an unset role refuses with: how to choose its model. */
export function unsetText(name) {
  return `role "${name}" is not set — choose its model: acs packs install ${ROLE_PACK[name] || '<pack>'} --set-role ${name}=<family>[,<family>…], or in ACS → Models → Roles`;
}

/**
 * Paused accounts: ~/.agent-config-studio/paused.json, its own file so
 * pausing never writes roles.json and a resolver that predates it reads
 * roles exactly as before. Each entry names a subscription (every family
 * whose id's vendor draws on it: models.js SUBSCRIPTION_OF) or one family, with an optional `until` after
 * which it no longer counts. A missing file pauses nothing; an invalid one
 * pauses nothing and says why in `error`, because a typo there must not
 * take every role down with it.
 */
export const pausedPath = (home = homeDir()) => path.join(home, '.agent-config-studio', 'paused.json');
export const PAUSED_VERSION = 1;
export const PAUSE_VENDORS = Object.freeze(['claude', 'codex', 'grok', 'gemini']);
const PAUSE_TOP = ['version', 'paused'];
const PAUSE_ENTRY = ['name', 'until'];
const PAUSE_MAX = 32;

/** A vendor name wins over a family of the same name (grok): the vendor already covers that family. */
export const pauseKind = (name) => (PAUSE_VENDORS.includes(name) ? 'vendor' : 'family');

export function checkPaused(doc, where, { families, note = noNote }) {
  if (!isObj(doc)) fail(where, 'must be a JSON object');
  for (const k of Object.keys(doc)) if (!PAUSE_TOP.includes(k)) fail(where, `unknown key "${k}" (allowed: ${PAUSE_TOP.join(', ')})`);
  if (doc.version !== undefined && doc.version !== PAUSED_VERSION) {
    if (Number.isInteger(doc.version) && doc.version > PAUSED_VERSION) fail(where, `version ${doc.version} is newer than this resolver understands — run: acs install-model-id`);
    fail(where, `version must be ${PAUSED_VERSION}, got ${JSON.stringify(doc.version)}`);
  }
  if (!Array.isArray(doc.paused)) fail(where, '"paused" must be a list');
  if (doc.paused.length > PAUSE_MAX) fail(where, `"paused" has ${doc.paused.length} entries; the limit is ${PAUSE_MAX}`);
  const seen = new Set();
  doc.paused.forEach((e, i) => {
    const at = `${where}: paused[${i}]`;
    if (!isObj(e)) fail(at, 'must be an object');
    for (const k of Object.keys(e)) if (!PAUSE_ENTRY.includes(k)) fail(at, `unknown key "${k}" (allowed: ${PAUSE_ENTRY.join(', ')})`);
    if (!PAUSE_VENDORS.includes(e.name) && !families.includes(e.name)) {
      fail(`${at}.name`, `${JSON.stringify(e.name)} is not a vendor (${PAUSE_VENDORS.join(', ')}) or a model family${note(e.name)}`);
    }
    if (seen.has(e.name)) fail(at, `names "${e.name}" twice`);
    seen.add(e.name);
    if (e.until !== undefined && (typeof e.until !== 'string' || !Number.isFinite(Date.parse(e.until)))) fail(`${at}.until`, 'must be a date and time, such as 2026-11-14T15:00:00Z');
  });
}

/**
 * The pauses: every entry, the ones still in force at `now`, and the error
 * that made the file count as empty (null when it was read cleanly or is
 * absent). Never throws.
 */
export function readPaused({ home = homeDir(), families = Object.keys(loadRegistry({ home }).registry?.models || {}), now = Date.now() } = {}) {
  const file = pausedPath(home);
  let body;
  try { body = readText(file); } catch (e) {
    if (e.code === 'ENOENT') return { entries: [], active: [], error: null, file };
    return { entries: [], active: [], error: `${file}: ${e.message}`, file };
  }
  try {
    let doc;
    try { doc = JSON.parse(body); } catch (e) { fail(file, `not valid JSON (${e.message})`); }
    checkPaused(doc, file, { families, note: (name) => familyNote(loadRegistry({ home }), name) });
    const entries = doc.paused.map((e) => ({ name: e.name, until: e.until ?? null, kind: pauseKind(e.name) }));
    return { entries, active: entries.filter((e) => e.until === null || Date.parse(e.until) > now), error: null, file };
  } catch (e) {
    return { entries: [], active: [], error: e.message, file };
  }
}

/**
 * The pause that holds a family back, by its own name, the family it is a version of (`parent`, models.js
 * versionOf: a pause on opus holds opuspinned), or its id's subscription; null when none does.
 * @param {string} family
 * @param {string} id
 * @param {{ name: string, kind: string }[]} active
 * @param {string | null} [parent]
 */
export function pausedBy(family, id, active, parent = null) {
  const subscription = subscriptionOf(vendorOf(id));
  return active.find((e) => (e.kind === 'family' ? e.name === family || (!!parent && e.name === parent) : e.name === subscription))?.name ?? null;
}

/** The one stderr line a resolution that skipped something prints; '' when nothing was skipped. */
export function pauseLine(r) {
  if (!r?.skipped?.length && !r?.altSkipped) return '';
  const by = [...new Set([...(r.skipped || []).map((s) => s.by), ...(r.altSkipped ? [r.altSkipped.by] : [])])];
  const parts = [];
  if (r.skipped?.length) parts.push(`skipped ${r.skipped.map((s) => s.family).join(', ')}`);
  if (r.altSkipped) parts.push(`no second opinion: ${r.altSkipped.family} skipped`);
  return `${by.join(', ')} paused: ${r.role} → ${r.family} (${parts.join('; ')})`;
}

function resolveMembers(name, { home, now }) {
  const loaded = loadRoles({ home });
  if (loaded.error) return { error: `roles are invalid — ${loaded.error}` };
  if (loaded.unset.includes(name)) return { error: unsetText(name), unset: true };
  if (typeof name !== 'string' || !Object.hasOwn(loaded.roles, name)) {
    return { error: `unknown role "${name}" (known: ${knownRoles(loaded).join(', ')})` };
  }
  const { registry, error } = loadRegistry({ home });
  if (error) return { error: `model registry is invalid — ${error}` };
  const role = loaded.roles[name];
  const resolved = (m, id) => ({ family: m.family, id, ...memberEffort(m, role, loaded.flavor) });
  let members = [];
  for (const m of role.members) {
    const r = idFor(m.family, registry.models);
    if (r.error) return { error: `role "${name}": ${r.error}` };
    members.push(resolved(m, r.id));
  }
  let altMember = null;
  if (role.alt) {
    const r = idFor(role.alt, registry.models);
    if (r.error) return { error: `role "${name}" alt: ${r.error}` };
    altMember = resolved(role.altMember, r.id);
  }
  const pause = readPaused({ home, families: loaded.families, now });
  const skipped = [];
  let altSkipped = null;
  if (pause.active.length) {
    members = members.filter((m) => {
      const by = pausedBy(m.family, m.id, pause.active, versionOf(m.family, registry));
      if (by) skipped.push({ family: m.family, by });
      return !by;
    });
    const altBy = altMember && pausedBy(altMember.family, altMember.id, pause.active, versionOf(altMember.family, registry));
    if (altBy) { altSkipped = { family: altMember.family, by: altBy }; altMember = null; }
  }
  return { loaded, role, members, altMember, skipped, altSkipped, pause };
}

/**
 * One role, resolved: the first `use` family and its id, its effort, and the
 * alt resolved the same way. `members` and `altMember` (each model with its
 * id, effort and where the effort came from) are there only when the role
 * gives a model an effort of its own, so output for a role without one is
 * what it always was. Families paused in paused.json are left out of `use`
 * and alt; a role left with none is an error, never its alt promoted. Any
 * failure is an error, never a substitute.
 */
export function resolveRole(name, { home = homeDir(), now = Date.now() } = {}) {
  const resolved = resolveMembers(name, { home, now });
  if (resolved.error) return resolved;
  const { loaded, role, members, altMember, skipped, altSkipped, pause } = resolved;
  if (!members.length) {
    const by = [...new Set(skipped.map((s) => s.by))];
    return { error: `every model for ${name} is paused; resume ${by.join(' or ')} or add a fallback in ACS → Models → Roles`, paused: true, skipped };
  }
  const use = members.map((m) => m.family);
  const ids = members.map((m) => m.id);
  const own = [...role.members, ...(role.alt ? [role.altMember] : [])].some((m) => m.effort);
  const { pick: _pick, ...provenance } = loaded.provenance.roles[name];
  return {
    role: name,
    family: use[0],
    id: ids[0],
    effort: members[0].effort,
    alt: altMember?.family ?? '',
    altId: altMember?.id ?? '',
    altEffort: altMember?.effort ?? '',
    use,
    ids,
    note: role.note || '',
    custom: loaded.custom.includes(name),
    provenance,
    source: loaded.source,
    ...(own ? { members, altMember } : {}),
    ...(pause.active.length ? { paused: pause.active.map((e) => e.name), skipped, altSkipped } : {}),
    ...(pause.error ? { pauseError: pause.error } : {}),
  };
}

const USAGE_MAX_AGE = 60 * 60 * 1000;
const freshUsageAt = (at, now) => Number.isFinite(at) && at <= now && now - at <= USAGE_MAX_AGE;
const unknownUsage = (reason) => ({ status: 'unknown', reason });

function readUsageSnapshot(home) {
  try { return JSON.parse(readText(path.join(home, '.agent-config-studio', 'usage-snapshot.json'))); }
  catch { return null; }
}

function usageHome(dir) {
  try { return fs.realpathSync(dir); }
  catch { return path.normalize(dir); }
}

function sameUsageHome(dir, expected) {
  return typeof dir === 'string' && path.isAbsolute(dir) && path.isAbsolute(expected)
    && usageHome(dir) === usageHome(expected);
}

function usageSeats(snapshot, vendor, home, env) {
  const seats = snapshot.seats.filter((s) => s?.vendor === vendor);
  if (vendor === 'codex' || vendor === 'grok') {
    const dir = env[vendor === 'codex' ? 'CODEX_HOME' : 'GROK_HOME'] || path.join(home, `.${vendor}`);
    const direct = seats.filter((s) => sameUsageHome(s.home, dir));
    if (direct.length || vendor !== 'codex' || !Array.isArray(snapshot.homes)) return direct;
    const active = snapshot.homes.find((h) => h?.vendor === 'codex' && sameUsageHome(h.home, dir));
    if (typeof active?.accountFingerprint !== 'string' || !active.accountFingerprint
        || typeof active.credentialStat !== 'string' || active.credentialStat === 'none'
        || statKey(path.join(dir, 'auth.json')) !== active.credentialStat) return [];
    return seats.filter((s) => s.accountFingerprint === active.accountFingerprint);
  }
  if (vendor === 'claude') {
    if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.CLAUDE_CODE_OAUTH_TOKEN) return [];
    if (env.CLAUDE_CONFIG_DIR) {
      return seats.filter((s) => s.credentialSource === 'credentials-file' && sameUsageHome(s.home, env.CLAUDE_CONFIG_DIR));
    }
    return seats.filter((s) => s.home == null && s.credentialSource !== 'env');
  }
  return seats.filter((s) => s.harness === 'agy' && s.home == null);
}

function sameUsageCredential(seat) {
  try {
    const auth = path.join(seat.home, 'auth.json');
    // Older snapshots have no credential stat. Only a credential unchanged since
    // the reading (with the usage reader's clock slack) can establish this seat.
    if (seat.credentialStat == null) return fs.statSync(auth).mtimeMs <= seat.observedAt - 2000;
    return seat.credentialStat !== 'none' && statKey(auth) === seat.credentialStat;
  } catch { return false; }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * One family's cached usage, judged against a reserve. Any applicable window
 * at 100% is exhausted, whatever its reset. A window past the reserve holds
 * the family back only while its reset is more than `resetDays` away: close
 * to a reset the headroom comes back on its own, so the reserve is lifted.
 */
function familyUsage({ family, id }, snapshot, { reserve, resetDays }, { home, now, env }) {
  const vendor = subscriptionOf(vendorOf(id));
  if (!vendor) return unknownUsage('no subscription mapping for this model');
  if (!Array.isArray(snapshot?.seats)) return unknownUsage('no readable cached usage snapshot');
  if (!freshUsageAt(snapshot.takenAt, now)) return unknownUsage('cached usage snapshot is stale or has no valid timestamp');
  const seats = usageSeats(snapshot, vendor, home, env);
  if (!seats.length) return unknownUsage(`no cached reading for the active ${vendor} account`);
  if (seats.length !== 1 || seats[0].duplicateOf) return unknownUsage(`cached ${vendor} account is ambiguous or duplicated`);
  const [seat] = seats;
  if (seat.ok !== true || seat.stale || seat.staleCredential || seat.signedIn === false
      || !freshUsageAt(seat.observedAt, now) || seat.observedAt > snapshot.takenAt
      || seat.signedInAt > seat.observedAt) {
    return unknownUsage(`cached ${vendor} reading is stale or unavailable`);
  }
  if ((vendor === 'codex' || vendor === 'grok') && !sameUsageCredential(seat)) {
    return unknownUsage(`cached ${vendor} reading cannot be matched to the current credential`);
  }
  const windows = Array.isArray(seat.windows) ? seat.windows : [];
  // A Claude scoped window counts only for the model it names (lib/usage/claude.js shapeUsage's `model`): the family
  // of that name and any entry whose id names it, so a pinned version of Opus draws on the Opus window.
  // Gemini's separate Argon allowance is in extraWindows, outside the subscription pool here.
  const segs = idSegments(id);
  const ownScope = (w) => w?.kind === 'weekly_scoped' && typeof w.model === 'string'
    && (w.model.toLowerCase() === String(family).toLowerCase() || segs.includes(w.model.toLowerCase()));
  const active = windows.filter((w) => (
    (vendor !== 'claude' || w?.kind === 'session' || w?.kind === 'weekly_all' || ownScope(w))
    && Number.isFinite(w?.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100
    && Number.isFinite(w.resetsAt) && w.resetsAt > now
  ));
  if (!active.length) return unknownUsage(`cached ${vendor} reading has no current applicable window`);
  const used = Math.max(...active.map((w) => w.usedPercent));
  const remainingPercent = 100 - used;
  if (used === 100) return { status: 'limited', remainingPercent, reason: `cached ${vendor} usage is exhausted` };
  const over = active.filter((w) => w.usedPercent > 100 - reserve);
  if (over.some((w) => w.resetsAt - now > resetDays * DAY_MS)) {
    return { status: 'limited', remainingPercent, reason: `cached ${vendor} usage is below the ${reserve}% reserve` };
  }
  if (over.length) {
    return { status: 'available', remainingPercent, reason: `cached ${vendor} usage is below the ${reserve}% reserve, lifted because it resets within ${resetDays} days` };
  }
  return { status: 'available', remainingPercent, reason: `cached ${vendor} usage meets the reserve` };
}

/**
 * The cached usage snapshot, read once on first use and refreshed once
 * through `refreshUsage` when it is missing or stale. `judge(member, policy)`
 * returns that member's usage; `refresh` says what a refresh did, null when
 * none was tried.
 */
function usageReader({ home, now, env, refreshUsage }) {
  const explicitNow = now !== undefined;
  let currentNow = explicitNow ? now : Date.now();
  let snapshot;
  let refresh = null;
  const isFreshSnapshot = (snap, at) => Array.isArray(snap?.seats) && freshUsageAt(snap.takenAt, at);
  const load = () => {
    snapshot = readUsageSnapshot(home);
    if (!refreshUsage || isFreshSnapshot(snapshot, currentNow)) return;
    const refreshed = refreshUsage() ?? { error: 'usage refresh returned no result' };
    if (refreshed.error) {
      refresh = { attempted: true, fresh: false, error: refreshed.error };
      return;
    }
    // Re-anchor currentNow after the child finishes so a snapshot stamped during the run is not rejected as future.
    if (!explicitNow) currentNow = Date.now();
    const next = readUsageSnapshot(home);
    if (isFreshSnapshot(next, currentNow)) {
      snapshot = next;
      refresh = { attempted: true, fresh: true };
    } else {
      refresh = { attempted: true, fresh: false, error: 'the usage reader exited 0 without writing a fresh usage snapshot' };
    }
  };
  return {
    judge(member, { reservePercent = 0, reserveResetDays = DEFAULT_RESERVE_RESET_DAYS } = {}) {
      if (!subscriptionOf(vendorOf(member.id))) return unknownUsage('no subscription mapping for this model');
      if (snapshot === undefined) load();
      return familyUsage(member, snapshot, { reserve: reservePercent, resetDays: reserveResetDays }, { home, now: currentNow, env });
    },
    get refresh() { return refresh; },
  };
}

export const BUILDER_PICK_ESCAPE = 'no_fit';

function jevBuilder(eligible, flavor, choose) {
  if (eligible.length === 1) return { member: eligible[0], selectedBy: 'ordered', reason: 'only eligible builder' };
  const profiles = eligible.map(({ family }) => {
    const { likes = [], quirks = [], avoid = [] } = flavor[family] || {};
    return { family, likes, quirks, avoid };
  });
  const { answer, error } = choose?.(profiles) ?? { error: 'Jev is unavailable' };
  const fallback = (why) => ({ member: eligible[0], selectedBy: 'fallback', reason: `${why}; using first eligible builder` });
  if (error) return fallback(error);
  if (answer?.type !== 'choice' || !Number.isFinite(answer.confidence) || answer.confidence < 0 || answer.confidence > 1) {
    return fallback('Jev returned an invalid choice');
  }
  if (answer.confidence < 0.7) return fallback('Jev confidence was below 0.7');
  if (answer.choice === BUILDER_PICK_ESCAPE) return fallback('Jev did not find a suitable choice');
  const member = eligible.find((m) => m.family === answer.choice);
  if (!member) return fallback('Jev chose an ineligible builder');
  return { member, selectedBy: 'jev', reason: `Jev confidence ${answer.confidence}` };
}

function selectBuilder(resolved, { policy, design, exclude, usageFor, randomIndex, choose }) {
  const saved = policy.exclude ?? [];
  const { members, skipped, pause, loaded } = resolved;
  const omitted = skipped.map(({ family, by }) => ({ family, reason: `paused by ${by}` }));
  const eligible = [];
  const usage = [];
  for (const member of members) {
    const { family } = member;
    if (saved.includes(family)) {
      omitted.push({ family, reason: 'excluded from automatic picks in ACS builder settings' });
      continue;
    }
    if (exclude.includes(family)) {
      omitted.push({ family, reason: 'explicitly excluded' });
      continue;
    }
    if (usageFor) {
      const state = usageFor(member);
      usage.push({ family, ...state });
      if (state.status === 'limited') {
        omitted.push({ family, reason: state.reason });
        continue;
      }
    }
    eligible.push(member);
  }
  const details = {
    role: 'builder', mode: policy.mode, eligible: eligible.map((m) => m.family), skipped: omitted, usage,
    ...(pause.error ? { pauseError: pause.error } : {}),
  };
  if (!eligible.length) return { ...details, error: 'no eligible builder' };
  const preferred = design && eligible.find((m) => m.family === policy.design);
  let selection;
  if (preferred) selection = { member: preferred, selectedBy: 'design', reason: 'configured preference for new visual design' };
  else if (policy.mode === 'random') {
    selection = { member: eligible[randomIndex(eligible.length)], selectedBy: 'random', reason: 'uniform draw from eligible builders' };
  } else if (policy.mode === 'jev') {
    selection = jevBuilder(eligible, loaded.flavor, choose);
  } else {
    selection = { member: eligible[0], selectedBy: 'ordered', reason: 'first eligible builder in role order' };
  }
  const { member: { family, id, effort, source: effortSource }, selectedBy, reason } = selection;
  return { ...details, family, id, effort, effortSource, selectedBy, reason };
}

/** A task pick uses the builder's role members and never its second opinion. */
export function pickBuilder({
  home = homeDir(), now, env = process.env, design = false, exclude = [], randomIndex = randomInt, choose, refreshUsage,
} = {}) {
  const resolved = resolveMembers('builder', { home, now: now ?? Date.now() });
  if (resolved.error) return { role: 'builder', ...resolved };
  if (typeof design !== 'boolean') return { role: 'builder', error: 'design must be a boolean' };
  if (!Array.isArray(exclude) || exclude.some((family) => !resolved.loaded.families.includes(family))) {
    return { role: 'builder', error: 'each exclusion must name a known model family' };
  }
  const policy = resolved.role.pick ?? { mode: 'ordered' };
  const reader = usageReader({ home, now, env, refreshUsage });
  const usageFor = policy.reservePercent === undefined ? null : (member) => reader.judge(member, policy);
  const picked = selectBuilder(resolved, { policy, design, exclude, usageFor, randomIndex, choose });
  return reader.refresh ? { ...picked, usageRefresh: reader.refresh } : picked;
}

/**
 * A pick from any role but the builder, for a job another family's work goes
 * to (a review, a Grade): members in role order, paused and excluded ones
 * out. With an author family, the first usable member on a CLI vendor other
 * than the author's wins; when no other vendor is usable, the first usable
 * member on the author's own vendor, said in `why` and `sameVendor`. When
 * every member is out of usage, the first member anyway: a pick never blocks
 * and never waits. Unknown usage counts as usable. Without an author there is
 * no vendor skip. `usage` lists every member's reading.
 */
export function pickRole(name, {
  author, exclude = [], home = homeDir(), now, env = process.env, refreshUsage,
} = {}) {
  if (name === 'builder') return { role: name, error: 'the builder role is picked by pickBuilder (model-id --pick builder)' };
  const resolved = resolveMembers(name, { home, now: now ?? Date.now() });
  if (resolved.error) return { role: name, ...resolved };
  const { loaded, role, pause } = resolved;
  if (!Array.isArray(exclude) || exclude.some((family) => !loaded.families.includes(family))) {
    return { role: name, error: 'each exclusion must name a known model family' };
  }
  let authorVendor = null;
  if (author !== undefined && author !== null) {
    if (typeof author !== 'string' || !loaded.families.includes(author)) {
      return { role: name, error: `unknown author family ${JSON.stringify(author)} (known: ${loaded.families.join(', ')})` };
    }
    const { registry } = loadRegistry({ home });
    const r = idFor(author, registry.models);
    if (r.error) return { role: name, error: `author: ${r.error}` };
    authorVendor = vendorOf(r.id);
    if (!authorVendor) return { role: name, error: `author "${author}" resolves to ${r.id}, whose CLI vendor is unknown` };
  }
  const skipped = resolved.skipped.map(({ family, by }) => ({ family, reason: `paused by ${by}` }));
  const members = [];
  for (const m of resolved.members) {
    if (exclude.includes(m.family)) skipped.push({ family: m.family, reason: 'explicitly excluded' });
    else members.push(m);
  }
  const base = { role: name, skipped, ...(pause.error ? { pauseError: pause.error } : {}) };
  if (!members.length) return { ...base, error: `every member of the ${name} role is paused or excluded` };
  const reader = usageReader({ home, now, env, refreshUsage });
  const usage = members.map((m) => ({ family: m.family, ...reader.judge(m, role.pick) }));
  const usable = members.filter((_, i) => usage[i].status !== 'limited');
  let chosen;
  let why;
  let sameVendor = false;
  const other = authorVendor ? usable.find((m) => vendorOf(m.id) !== authorVendor) : null;
  if (other) {
    chosen = other;
    why = `first usable member on a vendor other than the author's (${author} is ${authorVendor})`;
  } else if (usable.length) {
    chosen = usable[0];
    if (authorVendor) {
      sameVendor = true;
      why = members.some((m) => vendorOf(m.id) !== authorVendor)
        ? `same vendor: other vendors out of usage (author ${author} is ${authorVendor})`
        : `same vendor: every member is ${authorVendor}, the author's vendor`;
    } else why = 'first usable member in role order';
  } else {
    chosen = members[0];
    sameVendor = !!authorVendor && vendorOf(chosen.id) === authorVendor;
    why = 'every member is out of usage — using role order';
  }
  return {
    ...base,
    family: chosen.family,
    id: chosen.id,
    effort: chosen.effort,
    effortSource: chosen.source,
    sameVendor,
    why,
    usage,
    ...(reader.refresh ? { usageRefresh: reader.refresh } : {}),
  };
}

/**
 * A family's effort for a job, the one rule ask-model --effort-from and model-id --effort share: the first of
 * `roleNames` that holds the family (in its members, or as its alt unless `alt` is false) and gives it an effort
 * there, its own else the role's; a role holding it with neither is passed over, as the skills' jq lookups did. In no
 * role, its flavor effort; else '' (no effort flag at all). `role` names the role it came from, '' when none.
 */
export function familyEffort(family, roleNames = [], { home = homeDir(), alt = true } = {}) {
  const loaded = loadRoles({ home });
  if (loaded.error) return { error: `roles are invalid — ${loaded.error}` };
  if (typeof family !== 'string' || !loaded.families.includes(family)) {
    return { error: `unknown model family "${family}" (known: ${loaded.families.join(', ')})${familyNote(loadRegistry({ home }), family)}` };
  }
  const unknown = roleNames.find((name) => !knownRoles(loaded).includes(name));
  if (unknown !== undefined) return { error: `unknown role "${unknown}" (known: ${knownRoles(loaded).join(', ')})` };
  for (const name of roleNames) {
    const role = loaded.roles[name];
    if (!role) continue; // unset: it holds no family
    const m = role.members.find((x) => x.family === family) || (alt && role.alt === family ? role.altMember : null);
    if (m?.effort) return { family, effort: m.effort, source: 'member', role: name };
    if (m && role.effort) return { family, effort: role.effort, source: 'role', role: name };
  }
  const fl = loaded.flavor[family]?.effort;
  return { family, effort: fl || '', source: fl ? 'flavor' : '', role: '' };
}

/** One family's flavor, merged; `{}` for a known family with none. */
export function resolveFlavor(family, { home = homeDir() } = {}) {
  const loaded = loadRoles({ home });
  if (loaded.error) return { error: `roles are invalid — ${loaded.error}` };
  if (typeof family !== 'string' || !loaded.families.includes(family)) {
    return { error: `unknown model family "${family}" (known: ${loaded.families.join(', ')})${familyNote(loadRegistry({ home }), family)}` };
  }
  const flavor = loaded.flavor[family] || {};
  return { family, flavor, provenance: loaded.provenance.flavor[family] || {}, text: flavorText(family, flavor), source: loaded.source };
}

/** The guidance a skill pastes into a delegation brief. Empty when nothing is set. */
export function flavorText(family, flavor) {
  const lines = [];
  if (flavor.brief) lines.push(`Briefing ${family}: ${flavor.brief}`);
  if (flavor.likes?.length) lines.push(`Good at: ${flavor.likes.join('; ')}.`);
  if (flavor.quirks?.length) lines.push(`Watch for: ${flavor.quirks.join('; ')}.`);
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/**
 * Every role that hands a job to a family marked to avoid it, in role order:
 * `{ role, family, slot }`, slot 'use' or 'alt'. A warning to show, never a
 * refusal — the role still resolves as written.
 */
export function roleConflicts(loaded) {
  const out = [];
  for (const role of Object.keys(loaded.roles).sort()) {
    const r = loaded.roles[role];
    const avoids = (f) => (loaded.flavor[f]?.avoid || []).includes(role);
    for (const f of r.use) if (avoids(f)) out.push({ role, family: f, slot: 'use' });
    if (r.alt && avoids(r.alt)) out.push({ role, family: r.alt, slot: 'alt' });
  }
  return out;
}

/** An avoid list naming a role that does not exist: valid, but likely a typo or a deleted role. */
export function avoidWarnings(loaded) {
  const out = [];
  for (const f of loaded.families) {
    for (const role of loaded.flavor[f]?.avoid || []) {
      if (!knownRoles(loaded).includes(role)) out.push(`flavor.${f}.avoid names "${role}", which is not a role.`);
    }
  }
  return out;
}

const reserveLift = (pick) => {
  const days = pick.reserveResetDays ?? DEFAULT_RESERVE_RESET_DAYS;
  return days > 0 ? ` (lifted within ${days} day${days === 1 ? '' : 's'} of a reset)` : '';
};

/** The guide's limit, and the strings that would break the block that carries it. */
export const GUIDE_MAX_BYTES = 8 * 1024;
const GUIDE_BANNED = ['<!--', '-->', 'acs:model-guide', '\r'];

/**
 * The model guide: every role as Markdown, for the block Agent Config Studio
 * keeps in each harness's global instruction file. Each family's briefing notes
 * and avoid list are not in it: `model-id --flavor <family>` prints the notes
 * and the avoid list.
 * Pure — the same merged roles always give the same bytes — and id-free:
 * families are stable, ids change with every release. A bullet list rather
 * than a table, so a note needs no escaping. Throws, never escapes, when the
 * roles are invalid or the text could break the block's markers.
 */
export function guideText(loaded) {
  if (loaded.error) throw new Error(`roles are invalid — ${loaded.error}`);
  const at = (role, m) => `${m.family} at ${memberEffort(m, role, loaded.flavor).effort || 'default'} effort`;
  const pick = loaded.roles.builder?.pick;
  const lines = [
    '## Model guide',
    '',
    'Generated by Agent Config Studio from your model roles. Edit roles in ACS, not here. Edits inside this block are overwritten.',
    '',
    pick
      ? '**Roles.** Role lookup uses the first available family in order. A role’s configured second opinion is an alternate that role lookups never pick on their own. It doesn’t limit when an agent may consult another model.'
      : '**Roles.** The first family is the answer; the rest are fallbacks, in order. A role’s configured second opinion is an alternate that role lookups never pick on their own. It doesn’t limit when an agent may consult another model.',
    '',
    'Roles skip paused accounts (ACS → Usage → Pause); `model-id --role <name>` gives the current answer.',
    '',
  ];
  if (pick) {
    const strategy = {
      ordered: 'Use the first eligible family in the builder lineup.',
      random: 'Give every eligible builder an equal chance.',
      jev: 'Use Jev to choose by task fit from the eligible builders. Fall back to the first eligible builder when Jev cannot give a confident choice.',
    }[pick.mode];
    const command = `model-id --pick builder --json${pick.mode === 'jev' ? ' --task-file <summary-file>' : ''}`;
    lines.push(`**Builder selection.** ${strategy} Run \`${command}\` once per meaningful task. Record the chosen family and use it for the task’s phases, fixes and resumes.`, '');
    if (pick.exclude?.length) {
      lines.push(`Automatic picks skip ${pick.exclude.join(', ')} (saved in ACS → Models → Roles). Role and family lookups ignore this list.`, '');
    }
    if (pick.design !== undefined) lines.push(`For tasks that need new frontend visual design, pass \`--design\` to prefer ${pick.design} when eligible.`, '');
    if (pick.reservePercent !== undefined) {
      lines.push(`Cached usage filters out builders known to be exhausted${pick.reservePercent > 0 ? ` or below a ${pick.reservePercent}% reserve${reserveLift(pick)}` : ''}.`, '');
    }
  }
  const names = knownRoles(loaded).sort();
  if (!names.length) lines.push('- (no roles are defined)');
  for (const name of names) {
    const role = loaded.roles[name];
    if (!role) { lines.push(`- **${name}**: not set — choose its model in ACS → Models → Roles`); continue; }
    const [first, ...rest] = role.members;
    let line = pick && name === 'builder' ? `- **builder** lineup includes ${role.members.map((m) => at(role, m)).join(', ')}` : `- **${name}**: ${at(role, first)}`;
    if (rest.length && !(pick && name === 'builder')) line += `; fallbacks: ${rest.map((m) => at(role, m)).join(', ')}`;
    if (role.alt) line += `; second opinion: ${at(role, role.altMember)}`;
    if (name !== 'builder' && role.pick?.reservePercent > 0) line += `; keeps a ${role.pick.reservePercent}% usage reserve${reserveLift(role.pick)}`;
    if (role.note) line += ` — ${role.note}`;
    lines.push(line);
  }
  lines.push('', 'Run `model-id --flavor <family>` before briefing or choosing a family; `model-id --role <name>` prints a role, `model-id <family>` its current id.');
  const out = `${lines.join('\n')}\n`;
  const hit = GUIDE_BANNED.find((s) => out.includes(s));
  if (hit) throw new Error(`the model guide would contain ${JSON.stringify(hit)}, which would break its markers; change the role text that has it`);
  const size = Buffer.byteLength(out);
  if (size > GUIDE_MAX_BYTES) throw new Error(`the model guide is ${size} bytes; the limit is ${GUIDE_MAX_BYTES}. Shorten some role notes.`);
  return out;
}
