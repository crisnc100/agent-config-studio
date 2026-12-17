import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as history from './history.js';
import { openUserFile, tilde } from './paths.js';
import { EFFORTS, ID_RE, homeDir, loadRegistry } from './models.js';
import {
  FLAVOR_FIELDS, LIMITS, ROLE_RE, ROLES_VERSION, avoidWarnings, checkRoles, isLegacy, legacyFill, loadRoles, memberEffort, readUserRoles,
  roleConflicts, roleFields, rolesUserPath,
} from './roles.js';
import { insertMember, member, removeMember, replaceValue, scan } from './jsontext.js';

/**
 * The Models panel's roles and flavor: the view, and every write to
 * roles.json — a direct edit, a reset, or an accepted Describe proposal.
 *
 * One write path, writeRoles, and it is a boundary rather than a helper:
 * the file is written only at its fixed path in the studio folder, never
 * through a symlink (it or its folder), from a temp file created
 * exclusively, and only while the file still has the bytes the edit was
 * based on (`base`, its sha256). Anything else refuses and writes nothing.
 * A history failure is reported as a warning, never swallowed.
 */

const bad = (status, message) => Object.assign(new Error(message), { status });

/** The base an edit names: the sha256 of the bytes it was made against. */
export const hashOf = (text) => (text === null ? 'absent' : `sha256:${crypto.createHash('sha256').update(text).digest('hex')}`);

const STALE = 'roles.json changed since this was shown (another tab, an editor, or an accepted proposal). Reload and try again.';

/** The defaults and families to check against, or a 500 when the shipped file itself is broken. */
function shipped(home) {
  const loaded = loadRoles({ home });
  if (!loaded.source) throw bad(500, `The shipped roles are invalid: ${loaded.error}`);
  return loaded;
}

/** The whole text checked as a user roles.json; the parsed document, or a 400 naming what failed. */
export function validateRoles(text, home = homeDir()) {
  const { defaults, families } = shipped(home);
  let doc;
  try { doc = JSON.parse(text); } catch (e) { throw bad(400, `roles.json: not valid JSON (${e.message})`); }
  try { checkRoles(doc, 'roles.json', { families, shipped: defaults }); } catch (e) { throw bad(400, e.message); }
  return doc;
}

/** Where `acs install-model-id` puts the resolver's copies of lib/roles.js and lib/models.js, and the ones this studio ships. */
const installedRolesJs = (home) => path.join(home, '.agent-config-studio', 'resolver', 'lib', 'roles.js');
const SHIPPED_ROLES_JS = fileURLToPath(new URL('./roles.js', import.meta.url));
const installedModelsJs = (home) => path.join(home, '.agent-config-studio', 'resolver', 'lib', 'models.js');
const SHIPPED_MODELS_JS = fileURLToPath(new URL('./models.js', import.meta.url));

/** A file's bytes through the read chokepoint, or null when there is none. */
function bytesOrNull(p) {
  try { return openUserFile(p).buf; } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

/**
 * The installed resolver is a copy whose lib/roles.js or lib/models.js differs
 * from this studio's: models.js is where it learns the families added in
 * families.json. None installed is not stale: nothing reads roles.json then
 * (and a copy from before roles has no lib/roles.js, so never reads it).
 */
export function resolverStale(home = homeDir()) {
  const installed = bytesOrNull(installedRolesJs(home));
  if (installed === null) return false;
  if (!installed.equals(openUserFile(SHIPPED_ROLES_JS).buf)) return true;
  const models = bytesOrNull(installedModelsJs(home));
  return models !== null && !models.equals(openUserFile(SHIPPED_MODELS_JS).buf);
}

const staleFor = (what) => `Your installed model-id is older than this version of ACS and would stop working with ${what}. Run: acs install-model-id, then save again.`;
const AVOID_STALE = staleFor("'Avoid for'");
const CHOSEN_STALE = staleFor('roles you choose yourself (roles.json version 2)');
const MEMBER_EFFORT_STALE = staleFor('per-model effort');
const BUILDER_PICK_STALE = staleFor('builder selection settings');
const ROLE_PICK_STALE = staleFor('a usage reserve on a role other than the builder');

function checkPickerCompatibility(doc, home) {
  if (doc.roles?.builder?.pick && resolverStale(home)) throw bad(409, BUILDER_PICK_STALE);
  const other = Object.entries(doc.roles || {}).some(([name, r]) => name !== 'builder' && r?.pick !== undefined);
  if (other && resolverStale(home)) throw bad(409, ROLE_PICK_STALE);
}

/** An avoid key anywhere in the document, [] and null included: older resolvers refuse the key itself. */
const hasAvoid = (doc) => Object.values(doc.flavor || {}).some((fl) => fl && Object.hasOwn(fl, 'avoid'));

/** A `{family, effort}` member in any role's use or alt: older resolvers take only family names there. */
const hasMemberEffort = (doc) => Object.values(doc.roles || {}).some((r) => r
  && ([].concat(r.use ?? []).some(isObj) || isObj(r.alt)));

/** Refuse a symlink at the file or its folder, and anything that is not a plain file or folder. */
function checkBoundary(file) {
  const dir = path.dirname(file);
  for (const [p, kind] of [[dir, 'folder'], [file, 'file']]) {
    let st;
    try { st = fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    if (st.isSymbolicLink()) throw bad(409, `${tilde(p)} is a symlink; roles.json is written only at its own path, never through a link.`);
    if (kind === 'folder' ? !st.isDirectory() : !st.isFile()) throw bad(409, `${tilde(p)} is not a plain ${kind}.`);
  }
}

/** The compare-and-rename, one at a time in this process: two writers can never both pass the base check. */
let queue = Promise.resolve();
function serialized(fn) {
  const run = queue.then(fn, fn);
  queue = run.then(() => {}, () => {});
  return run;
}

/** The folder's identity, so a folder swapped in under the same name is told apart. */
const idOf = (p) => { const st = fs.lstatSync(p); return `${st.dev}:${st.ino}`; };

let writeHook = null;
/** A test seam: runs inside the compare-and-rename, after the temp write and before the last checks. Nothing in the app sets it. */
export function _setWriteHook(fn) { writeHook = fn; }

/**
 * The write. History is outside the queue: a hung git call (bounded by
 * history's own timeout) must not hold every later save, and history.js
 * already orders its own commits. The baseline is taken first, outside the
 * queue — if another writer lands between it and this write, that writer's
 * commit is already the baseline, so nothing goes unversioned.
 *
 * Inside the queue, the studio folder is pinned by dev/ino; right before the
 * rename — synchronously, with no await between the checks and renameSync —
 * the folder must still be that one and not a link, the file not a link, and
 * its bytes still the base. Node has no renameat, so this is the strongest
 * form without a native dependency: the residual is the syscall gap between
 * the last lstat and rename(2), not an await.
 */
export async function writeRoles({ text, base, message, home = homeDir(), hist = history }) {
  const file = rolesUserPath(home);
  const doc = validateRoles(text, home);
  checkPickerCompatibility(doc, home);
  // Before anything is touched: a stale installed resolver would refuse every
  // role flag once the file holds `avoid`, breaking each skill that calls it.
  if (hasAvoid(doc) && resolverStale(home)) throw bad(409, AVOID_STALE);
  if (hasMemberEffort(doc) && resolverStale(home)) throw bad(409, MEMBER_EFFORT_STALE);
  if (!isLegacy(doc) && resolverStale(home)) throw bad(409, CHOSEN_STALE);
  checkBoundary(file);
  const current = readUserRoles(home);
  if (typeof base !== 'string' || hashOf(current) !== base) throw bad(409, STALE);
  if (current === text) return { saved: false, unchanged: true, base };

  const warnings = [];
  if (current !== null) {
    try { await hist.recordBaseline(file, `state of ${tilde(file)} before edit`); }
    catch (e) { warnings.push(`The previous roles.json was not versioned first: ${e.message}`); }
  }
  await serialized(() => replaceRoles({ text, base, file, home }));
  let sha = null;
  try { sha = await hist.record(file, message); }
  catch (e) { warnings.push(`roles.json was written, but not versioned in history: ${e.message}`); }
  return { saved: true, sha, base: hashOf(text), warnings, historyError: warnings.length ? warnings.join(' ') : null };
}

async function replaceRoles({ text, base, file, home }) {
  const dir = path.dirname(file);
  await fsp.mkdir(dir, { recursive: true });
  checkBoundary(file);
  const pinned = idOf(dir);
  if (hashOf(readUserRoles(home)) !== base) throw bad(409, STALE);
  let mode = 0o644;
  try { mode = fs.statSync(file).mode & 0o777; } catch {}
  const tmp = path.join(dir, `${path.basename(file)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  const fh = await fsp.open(tmp, 'wx', mode);
  try { await fh.writeFile(text); } finally { await fh.close(); }
  try {
    if (writeHook) await writeHook();
    // No await from here to the rename.
    let still = false;
    try { still = idOf(dir) === pinned; } catch {}
    if (!still) throw bad(409, `${tilde(dir)} was replaced during the write; nothing was written.`);
    checkBoundary(file);
    if (hashOf(readUserRoles(home)) !== base) throw bad(409, STALE);
    // Checked again here: a family removed from families.json since writeRoles checked the text must not be written in.
    checkPickerCompatibility(validateRoles(text, home), home);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw e;
  }
}

/* ── direct edits: one role or one family's flavor at a time ─────────── */

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const asList = (v) => (typeof v === 'string' ? [v] : v);

/** A form value: '' / [] / undefined mean "not set". */
const given = (v) => !(v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length));

/**
 * What the user file must hold for an entry to end up as `want`: fields
 * equal to the default are left out, a default the user emptied becomes
 * null (cleared), and anything else is stored as given.
 */
function override(want, dflt, fields) {
  const out = {};
  for (const k of fields) {
    const w = want[k];
    const d = dflt?.[k];
    if (!given(w)) { if (d !== undefined) out[k] = null; continue; }
    const norm = k === 'use' ? asList(w) : w;
    if (d !== undefined && same(norm, k === 'use' ? asList(d) : d)) continue;
    out[k] = norm;
  }
  return out;
}

/** The user text with `section.key` set to `value` (or removed when null), every other byte kept. */
function withEntry(text, section, key, value) {
  if (text === null) {
    if (value === null) return null;
    return `${JSON.stringify({ version: ROLES_VERSION, [section]: { [key]: value } }, null, 2)}\n`;
  }
  let root = scan(text);
  let sec = member(root, section);
  if (!sec || sec.value.type !== 'object') {
    if (value === null) return text;
    if (sec) throw bad(409, `roles.json: "${section}" is not an object; fix the file first.`);
    text = insertMember(text, root, section, '{}');
    root = scan(text);
    sec = member(root, section);
  }
  const m = member(sec.value, key);
  if (value === null) return m ? removeMember(text, sec.value, m) : text;
  const raw = JSON.stringify(value);
  return m ? replaceValue(text, m, raw) : insertMember(text, sec.value, key, raw);
}

/** Edits need a readable user file: an invalid one is fixed by hand or replaced by an accepted proposal. */
function editableText(home) {
  const loaded = loadRoles({ home });
  if (loaded.error && loaded.source) throw bad(409, `roles.json is invalid, so edits are refused until it is fixed: ${loaded.error}`);
  if (!loaded.source) throw bad(500, `The shipped roles are invalid: ${loaded.error}`);
  return { loaded, text: readUserRoles(home) };
}

async function editEntry({ section, key, value, base, message, home }) {
  const { text } = editableText(home);
  const next = withEntry(text, section, key, value);
  if (next === null || next === text) return { saved: false, unchanged: true, base: hashOf(text) };
  return writeRoles({ text: next, base, message, home });
}

/** A form's fields, with any key the schema does not have refused — never dropped. */
function knownFields(fields, allowed, where) {
  if (!isObj(fields)) throw bad(400, 'fields must be an object');
  for (const k of Object.keys(fields)) {
    if (!allowed.includes(k)) throw bad(400, `${where}: unknown key "${k}" (allowed: ${allowed.join(', ')})`);
  }
  return fields;
}

const roleName = (name) => {
  if (typeof name !== 'string' || !ROLE_RE.test(name)) throw bad(400, `role name ${JSON.stringify(name)} must match [a-z][a-z0-9-]{0,31}`);
  return name;
};
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export async function setRole({ name, fields, base, home = homeDir() }) {
  roleName(name);
  const allowed = roleFields(name);
  knownFields(fields, allowed, `roles.${name}`);
  const { loaded } = editableText(home);
  // Only a legacy file is filled from the shipped role, so only there is a field stored as its difference from it.
  const dflt = loaded.legacy ? loaded.defaults.roles[name] : undefined;
  if (!given(fields.use) && !(dflt && loaded.roles[name])) throw bad(400, `role "${name}": choose at least one family in "use"`);
  const value = override(fields, dflt, allowed);
  // Existing clients can edit a role without sending its pick settings.
  const pick = Object.hasOwn(fields, 'pick') ? fields.pick : loaded.user?.roles?.[name]?.pick;
  if (pick !== undefined) value.pick = pick;
  return editEntry({ section: 'roles', key: name, value: Object.keys(value).length ? value : null, base, message: `roles: ${name} edited`, home });
}

export async function resetRole({ name, base, home = homeDir() }) {
  roleName(name);
  const { loaded } = editableText(home);
  if (!Object.hasOwn(loaded.defaults.roles, name)) throw bad(400, `"${name}" is your own role, with no default to reset to — delete it instead.`);
  return editEntry({ section: 'roles', key: name, value: null, base, message: `roles: ${name} ${loaded.legacy ? 'reset to default' : 'unset'}`, home });
}

/**
 * A legacy roles.json's pending rewrite: the shipped roles it leans on,
 * written out with the values they resolve to today, and the file made
 * version 2 so they never change under it. Null when there is nothing to do
 * (no file, already version 2, or unreadable — the fix then is by hand).
 */
export function pendingAdoption(home = homeDir()) {
  const loaded = loadRoles({ home });
  if (loaded.error || !loaded.legacy) return null;
  return { roles: Object.keys(legacyFill(loaded.defaults, loaded.user)).sort() };
}

/** That rewrite, through writeRoles: every other byte kept, history recorded. */
export async function adoptShippedRoles({ home = homeDir() } = {}) {
  const { loaded, text } = editableText(home);
  if (!loaded.legacy) return { saved: false, unchanged: true, roles: [] };
  const fill = legacyFill(loaded.defaults, loaded.user);
  let next = text;
  for (const [name, entry] of Object.entries(fill)) next = withEntry(next, 'roles', name, entry);
  const root = scan(next);
  const v = member(root, 'version');
  next = v ? replaceValue(next, v, String(ROLES_VERSION)) : insertMember(next, root, 'version', String(ROLES_VERSION));
  const names = Object.keys(fill).sort();
  const r = await writeRoles({ text: next, base: hashOf(text), message: `roles: wrote out ${names.join(', ') || 'no'} shipped roles; roles.json is version ${ROLES_VERSION}`, home });
  return { ...r, roles: names };
}

export async function deleteRole({ name, base, home = homeDir() }) {
  roleName(name);
  const { loaded } = editableText(home);
  if (Object.hasOwn(loaded.defaults.roles, name)) throw bad(400, `"${name}" is a default role; reset it instead of deleting it.`);
  if (!Object.hasOwn(loaded.roles, name)) throw bad(404, `there is no role "${name}"`);
  return editEntry({ section: 'roles', key: name, value: null, base, message: `roles: ${name} deleted`, home });
}

function knownFamily(family, loaded) {
  if (typeof family !== 'string' || !loaded.families.includes(family)) throw bad(400, `unknown model family "${family}"`);
  return family;
}

export async function setFlavor({ family, fields, base, home = homeDir() }) {
  knownFields(fields, FLAVOR_FIELDS, `flavor.${family}`);
  const { loaded } = editableText(home);
  knownFamily(family, loaded);
  const value = override(fields, loaded.defaults.flavor[family], FLAVOR_FIELDS);
  return editEntry({ section: 'flavor', key: family, value: Object.keys(value).length ? value : null, base, message: `roles: ${family} flavor edited`, home });
}

export async function resetFlavor({ family, base, home = homeDir() }) {
  const { loaded } = editableText(home);
  knownFamily(family, loaded);
  return editEntry({ section: 'flavor', key: family, value: null, base, message: `roles: ${family} flavor reset to default`, home });
}

/* ── the view ──────────────────────────────────────────────────────────── */

/**
 * Why a family needs a second look before a role leans on it: its id is
 * malformed, or the catalog says it is retiring or gone. A warning only:
 * resolution never substitutes another family, and track=false changes
 * nothing here.
 */
function familyWarnings(family, models, rows) {
  const id = models[family];
  const out = [];
  if (typeof id !== 'string' || !ID_RE.test(id)) out.push(`${family} resolves to ${JSON.stringify(id)}, which is not a valid model id.`);
  for (const a of rows.find((r) => r.family === family)?.alerts || []) {
    if (a.kind === 'retiring') out.push(`${family} (${id}) is retiring${a.date ? ` on ${String(a.date).slice(0, 10)}` : ''}.`);
    if (a.kind === 'vanished') out.push(`${family} (${id}) is no longer in its CLI's catalog.`);
  }
  return out;
}

export function rolesView({ home = homeDir(), modelRows = [] } = {}) {
  const loaded = loadRoles({ home });
  const { registry } = loadRegistry({ home });
  let text = null, readError = null;
  try { text = readUserRoles(home); } catch (e) { readError = e.message; }
  const roles = Object.keys(loaded.roles).sort().map((name) => {
    const r = loaded.roles[name];
    const shown = (m) => ({ family: m.family, own: m.effort || '', ...memberEffort(m, r, loaded.flavor) });
    const members = r.members.map(shown);
    const warnings = [...new Set([...r.use, ...(r.alt ? [r.alt] : [])].flatMap((f) => familyWarnings(f, registry.models, modelRows)))];
    return {
      name,
      use: r.use,
      ids: r.use.map((f) => registry.models[f] ?? null),
      effort: r.effort ?? '',
      resolvedEffort: members[0].effort,
      members,
      altMember: r.alt ? shown(r.altMember) : null,
      alt: r.alt ?? '',
      altId: r.alt ? registry.models[r.alt] ?? null : '',
      note: r.note ?? '',
      ...(r.pick ? { pick: r.pick } : {}),
      custom: loaded.custom.includes(name),
      provenance: loaded.provenance.roles[name],
      defaults: loaded.legacy ? loaded.defaults.roles[name] ?? null : null,
      warnings,
    };
  });
  // A role the user has not chosen yet: shown to be set, with no family put forward.
  for (const name of loaded.unset) {
    const pick = loaded.user?.roles?.[name]?.pick;
    roles.push({ name, unset: true, use: [], ids: [], effort: '', resolvedEffort: '', members: [], altMember: null, alt: '', altId: '', note: loaded.defaults.roles[name]?.note ?? '', custom: false, provenance: {}, defaults: null, warnings: [], ...(pick ? { pick } : {}) });
  }
  roles.sort((a, b) => a.name.localeCompare(b.name));
  const flavor = loaded.families.map((family) => ({
    family,
    flavor: loaded.flavor[family] || {},
    provenance: loaded.provenance.flavor[family] || {},
    defaults: loaded.defaults.flavor?.[family] ?? null,
  }));
  return {
    roles,
    flavor,
    families: loaded.families,
    efforts: [...EFFORTS],
    limits: LIMITS,
    conflicts: roleConflicts(loaded),
    resolverStale: (() => { try { return resolverStale(home); } catch { return false; } })(),
    avoidWarnings: avoidWarnings(loaded),
    base: hashOf(text),
    userText: text,
    error: loaded.error || readError,
    userFile: tilde(rolesUserPath(home)),
  };
}
