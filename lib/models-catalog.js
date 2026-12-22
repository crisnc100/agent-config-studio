import fs from 'node:fs';
import path from 'node:path';
import { EFFORTS, ID_RE, familyEntryProblem, homeDir, tracks, versionOf, versionOfNew, vendorOf } from './models.js';
import { readUserText } from './paths.js';

/**
 * What each CLI says it offers, read from the catalog it already caches on
 * disk — no spawn, no network, no credential — and what that means for the
 * registry: a newer id in a family, a pinned id being retired, or one no
 * longer offered. Antigravity caches no list of its own, so ACS keeps one for
 * it, written only by "Check now" (lib/models-panel.js); it is read here like
 * the others.
 *
 * The catalogs sit beside login state. Only the projected fields below ever
 * leave this module: no file path, filename, identity, auth_method, origin,
 * etag, model_messages or any other field does.
 */

export const STALE_MS = 7 * 24 * 3600 * 1000;

const VENDORS = ['claude', 'codex', 'grok', 'agy'];
const CLI = { claude: 'claude', codex: 'codex', grok: 'grok', agy: 'agy' };
const LABEL = { claude: 'Claude', codex: 'Codex', grok: 'Grok', agy: 'Antigravity' };
// Running a CLI rewrites its own catalog; only "Check now" rewrites ACS's Antigravity list.
const CHECK_ONLY = new Set(['agy']);
const refreshHint = (v) => (CHECK_ONLY.has(v) ? 'press Check now' : `run \`${CLI[v]}\` once`);

export function vendorLabel(vendor) {
  if (!Object.hasOwn(LABEL, vendor)) throw new Error(`no label for vendor "${vendor}"`);
  return LABEL[vendor];
}

export { vendorOf };

/**
 * The id's numeric segments, compared numerically so 10 beats 9. A segment
 * that mixes letters and digits makes the id unparseable, and an unparseable
 * id is never proposed.
 */
export function parseVersion(id) {
  if (typeof id !== 'string') return null;
  const nums = [];
  for (const seg of id.split(/[-.]/)) {
    if (/^\d+$/.test(seg)) nums.push(Number(seg));
    else if (/\d/.test(seg)) return null;
  }
  return nums.length ? nums : null;
}

/** An 8-digit date segment marks a dated snapshot of a model, not a newer release. */
export const isDated = (id) => /(?:^|[-.])\d{8}(?:$|[-.])/.test(id);

export function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? -1, y = b[i] ?? -1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

export const semver = (s) => {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(s ?? ''));
  return m ? m.slice(1).map(Number) : null;
};

const time = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : null);

/**
 * File access, swappable so tests can fail a read the way a disk does
 * (EACCES, EIO) — the only way to show those are not "missing".
 */
let io = fs;
export function _setCatalogIo(next) { io = next || fs; }

/** Only ENOENT means "not there"; any other failure is a read that failed. */
const readFailure = (e) => (e?.code === 'ENOENT' ? { missing: true } : { error: e?.code || 'read failed' });

function readJson(file) {
  let text;
  // The real read goes through lib/paths.js openUserFile, like every content read.
  try { text = io === fs ? readUserText(file) : io.readFileSync(file, 'utf8'); } catch (e) { return readFailure(e); }
  // The parser's message can quote the file's contents, so it is not passed on.
  try { return { doc: JSON.parse(text) }; } catch { return { error: 'catalog is not valid JSON' }; }
}

/* ── per-vendor readers: file → projected models ───────────────────────── */

function claudeFamily(m) {
  return typeof m.short_name === 'string' && /^[A-Za-z]+$/.test(m.short_name) ? m.short_name.toLowerCase() : null;
}

function codexFamily(slug, hidden) {
  if (hidden || slug.endsWith('-latest') || slug.startsWith('codex-')) return null;
  const last = slug.split('-').pop();
  return /^[a-z]+$/.test(last) ? last : null;
}

function grokFamily(id, hidden) {
  if (hidden) return null;
  return /^grok-\d+(?:\.\d+)*$/.test(id) ? 'grok' : null;
}

/** The `key` of each object in a catalog's effort list, or null when there is no list. */
const listed = (list, key) => (Array.isArray(list) ? list.map((o) => o?.[key]) : null);

function project(vendor, fields, fetchedAt) {
  return {
    vendor,
    id: fields.id,
    displayName: str(fields.displayName),
    family: fields.family ?? null,
    hidden: fields.hidden === true,
    minCliVersion: str(fields.minCliVersion, 32),
    upgrade: fields.upgrade ?? null,
    retirementAt: str(fields.retirementAt, 40),
    efforts: Array.isArray(fields.efforts) ? fields.efforts.filter((e) => EFFORTS.has(e)) : null,
    fetchedAt,
  };
}

function readClaude(home) {
  const dir = path.join(home, '.claude', 'cache', 'model-catalog');
  let names;
  try { names = io.readdirSync(dir).filter((n) => n.endsWith('-cc.json')); }
  catch (e) {
    const r = readFailure(e);
    if (r.error) return r;
    names = [];
  }
  // One file per login; the newest fetch wins.
  let best = null, lastError = null;
  for (const n of names) {
    const r = readJson(path.join(dir, n));
    if (r.error) { lastError = r.error; continue; }
    if (!r.doc) continue;
    const at = time(r.doc.fetchedAt);
    const list = r.doc.catalog?.config?.models;
    if (!Array.isArray(list)) { lastError = 'catalog has no model list'; continue; }
    if (!best || (at ?? 0) > (best.at ?? 0)) best = { at, list };
  }
  if (!best) return lastError ? { error: lastError } : { missing: true };
  const models = best.list
    .filter((m) => m && typeof m.id === 'string')
    .map((m) => project('claude', {
      id: m.id, displayName: m.name, family: claudeFamily(m), minCliVersion: m.min_claude_code_version,
      efforts: m.thinking?.type === 'effort' ? listed(m.thinking.effort_options, 'id') : null,
    }, best.at));
  return { fetchedAt: best.at, models };
}

/** A Codex home as the panel names it: under ~ when it is, never the file. */
export const shownHome = (h, home = homeDir()) => (h.startsWith(home + path.sep) ? `~${h.slice(home.length)}` : h);

/** ~/.codex, then every seat home that is not it — the homes readCodex unions. */
export function codexHomeList({ home = homeDir(), codexHomes = [] } = {}) {
  const shared = path.join(home, '.codex');
  return [shared, ...codexHomes.filter((h) => typeof h === 'string' && path.resolve(h) !== shared)];
}

/**
 * Each home's catalog stamp, or null when it has none: enough to tell whether
 * a refresh rewrote it, and no other field.
 */
export function codexCatalogStamps(homes) {
  return homes.map((h) => {
    const r = readJson(path.join(h, 'models_cache.json'));
    return r.doc ? { at: time(r.doc.fetched_at), version: str(r.doc.client_version, 32) } : null;
  });
}

function readCodex(homes, home) {
  // ~/.codex and every seat home, as a UNION. Why one home's list is sometimes
  // shorter is unknown (client version, the login's entitlements, rollout
  // timing), so no single file is trusted: an id is offered if any catalog
  // lists it. Per-id metadata comes from the highest client_version, then the
  // newest fetch — a heuristic, since the same cause is unknown.
  const loaded = [];
  let lastError = null;
  for (const h of homes) {
    const r = readJson(path.join(h, 'models_cache.json'));
    if (r.error) { lastError = r.error; continue; }
    if (!r.doc) continue;
    if (!Array.isArray(r.doc.models)) { lastError = 'catalog has no model list'; continue; }
    loaded.push({
      home: h, at: time(r.doc.fetched_at), version: str(r.doc.client_version, 32),
      client: semver(r.doc.client_version) || [0, 0, 0], list: r.doc.models.filter((m) => m && typeof m.slug === 'string'),
    });
  }
  if (!loaded.length) return lastError ? { error: lastError } : { missing: true };
  loaded.sort((a, b) => compareVersions(b.client, a.client) || (b.at ?? 0) - (a.at ?? 0));
  const newest = Math.max(...loaded.map((c) => c.at ?? 0)) || null;

  const bySlug = new Map();
  for (const c of loaded) for (const m of c.list) if (!bySlug.has(m.slug)) bySlug.set(m.slug, m);
  const models = [...bySlug.values()].map((m) => {
    // No visibility field means listed; only an explicit non-"list" value hides.
    const hidden = typeof m.visibility === 'string' && m.visibility !== 'list';
    const up = m.upgrade && typeof m.upgrade === 'object' ? m.upgrade : null;
    return project('codex', {
      id: m.slug,
      displayName: m.display_name,
      family: codexFamily(m.slug, hidden),
      hidden,
      upgrade: up && typeof up.model === 'string'
        ? { model: up.model, message: str(up.migration_markdown, 2000) }
        : null,
      retirementAt: up?.retirement_at ?? m.retirement_at,
      efforts: listed(m.supported_reasoning_levels, 'effort'),
    }, newest);
  });

  // Say so when the lists disagree, naming the home, never the file.
  const shown = (h) => shownHome(h, home);
  const lacking = loaded
    .map((c) => ({ c, missing: bySlug.size - new Set(c.list.map((m) => m.slug)).size }))
    .filter((x) => x.missing > 0);
  const disagree = lacking.length
    ? `Codex catalogs disagree: ${lacking.map(({ c, missing }) =>
      `${shown(c.home)}'s comes from Codex ${c.version ?? '(unknown version)'} and lacks ${missing} of the ${bySlug.size} models listed across all homes`).join('; ')}. An id listed by any of them counts as offered.`
    : null;
  return { fetchedAt: newest, models, disagree };
}

function readGrok(home) {
  const r = readJson(path.join(home, '.grok', 'models_cache.json'));
  if (!r.doc) return r;
  const at = time(r.doc.renewed_at) ?? time(r.doc.fetched_at);
  const entries = r.doc.models && typeof r.doc.models === 'object' ? Object.entries(r.doc.models) : null;
  if (!entries) return { error: 'catalog has no model list' };
  const models = entries.map(([key, v]) => {
    const info = v?.info || {};
    const id = typeof info.id === 'string' ? info.id : key;
    const hidden = info.hidden === true;
    return project('grok', { id, displayName: info.name, family: grokFamily(id, hidden), hidden, efforts: listed(info.reasoning_efforts, 'value') }, at);
  });
  return { fetchedAt: at, models };
}

/**
 * ACS's copy of the Gemini models agy offers. agy writes no model list to disk (`agy models` asks its server each
 * time), so "Check now" asks it and saves the answer here; reading never runs agy.
 */
export const agyModelsPath = (home = homeDir()) => path.join(home, '.agent-config-studio', 'cache', 'agy-models.json');

/** `gemini-<version>-<word>` → the word. Any other shape, an orchestrator for one, belongs to no family. */
function geminiFamily(id) {
  const m = /^gemini-[0-9]+(?:\.[0-9]+)*-([a-z]+)$/.exec(id);
  return m ? m[1] : null;
}

function readAgy(home) {
  const r = readJson(agyModelsPath(home));
  if (!r.doc) return r;
  if (!Array.isArray(r.doc.models)) return { error: 'catalog has no model list' };
  const at = time(r.doc.fetchedAt);
  const models = r.doc.models
    .filter((m) => m && typeof m.id === 'string' && ID_RE.test(m.id) && vendorOf(m.id) === 'agy')
    .map((m) => project('agy', { id: m.id, displayName: m.displayName, family: geminiFamily(m.id), efforts: m.efforts }, at));
  return { fetchedAt: at, models };
}

/**
 * Every vendor's catalog, projected. A missing or broken one is a note for
 * that vendor, never an exception.
 */
export function readCatalogs({ home = homeDir(), codexHomes = [], now = Date.now() } = {}) {
  const homes = codexHomeList({ home, codexHomes });
  const raw = { claude: readClaude(home), codex: readCodex(homes, home), grok: readGrok(home), agy: readAgy(home) };
  const out = {};
  for (const v of VENDORS) {
    const r = raw[v];
    // `missing` (never created: the CLI is absent or was never run) is not a
    // failure to read one — Home treats only the second as a check that failed.
    const cat = { vendor: v, label: vendorLabel(v), ok: !!r.models, missing: !!r.missing, fetchedAt: r.fetchedAt ?? null, models: r.models || [], note: null, stale: false };
    if (CHECK_ONLY.has(v)) cat.checkOnly = true;
    if (r.missing) cat.note = `No ${vendorLabel(v)} catalog on this machine — ${refreshHint(v)} to create it.`;
    else if (r.error) cat.note = `${vendorLabel(v)} catalog could not be read (${r.error}) — ${refreshHint(v)} to refresh it.`;
    else if (cat.fetchedAt == null || now - cat.fetchedAt > STALE_MS) {
      cat.stale = true;
      const days = cat.fetchedAt == null ? null : Math.floor((now - cat.fetchedAt) / 86400000);
      cat.note = `${vendorLabel(v)} catalog is ${days == null ? 'of unknown age' : `${days} days old`} — ${refreshHint(v)} to refresh it.`;
    }
    cat.disagree = r.disagree ?? null;
    out[v] = cat;
  }
  return out;
}

/* ── detection ─────────────────────────────────────────────────────────── */

const meetsCli = (m, cli) => {
  const need = semver(m.minCliVersion);
  return !need || (!!cli && compareVersions(cli, need) >= 0);
};

/**
 * The newest entry carrying `word`, or null: not hidden, with a version ACS can order, strictly above `above` when
 * there is a current id. A dated snapshot never beats an undated id: the current one, or, with none, any undated
 * entry. `gated` passes over an entry the installed Claude Code (`cli`) is too old for, where detect() instead
 * shows it with the reason.
 */
export function newestFor(models, word, { above = null, cli = null, gated = false } = {}) {
  const floor = above === null ? null : parseVersion(above);
  if (above !== null && !floor) return null;
  const pool = models.filter((m) => !m.hidden && m.family === word && parseVersion(m.id));
  const undatedOnly = above === null ? pool.some((m) => !isDated(m.id)) : !isDated(above);
  let top = null;
  for (const m of pool) {
    const v = parseVersion(m.id);
    if (floor && compareVersions(v, floor) <= 0) continue;
    if (undatedOnly && isDated(m.id)) continue;
    if (gated && !meetsCli(m, cli)) continue;
    if (!top || compareVersions(v, top.v) > 0) top = { m, v };
  }
  return top?.m ?? null;
}

export const alertKey = (a) => `${a.kind}:${a.candidate ?? a.id}`;

/**
 * The ids a family can be saved at as a separate version, newest first: its list's visible models of that family and
 * vendor, the shipped default and the current id, each only when an entry saved on it would be a version of this
 * family (a family repointed at another family's id offers that id to neither). `savedAs` is the other pinned entry
 * already on that id, if any. Null for a family that is itself a version.
 */
export function knownVersions({ family, registry, defaults, catalogs }) {
  if (!Object.hasOwn(registry.models, family) || versionOf(family, registry)) return null;
  const current = registry.models[family];
  const vendor = vendorOf(current);
  const cat = vendor ? catalogs?.[vendor] : null;
  const listedHere = cat?.ok ? cat.models.filter((m) => !m.hidden && m.family === family && vendorOf(m.id) === vendor) : [];
  const ids = [...new Set([...listedHere.map((m) => m.id), defaults.models?.[family], current])]
    // A dash never appears in an id segment, so the probe name can never count as naming itself.
    .filter((id) => typeof id === 'string' && ID_RE.test(id) && vendorOf(id) === vendor && versionOfNew('-probe', id, registry) === family);
  const holders = Object.keys(registry.models).filter((f) => f !== family && !tracks(registry, f));
  const rank = (id) => parseVersion(id) || [];
  return ids
    .map((id) => ({
      id,
      displayName: cat?.ok ? cat.models.find((m) => m.id === id)?.displayName ?? null : null,
      savedAs: holders.find((f) => registry.models[f] === id) ?? null,
    }))
    .sort((a, b) => compareVersions(rank(b.id), rank(a.id)) || a.id.localeCompare(b.id));
}

/**
 * Per registry family: where its id comes from and every alert that applies.
 * `overrides` names the families the user file sets, `synced` those families.json holds. `dismissed` is
 * `{ family: { id, keys: [] } }`; a dismissal holds only while
 * the family is still on the id it was dismissed against, and only for that
 * exact alert, so a different newer candidate shows again.
 */
export function detect({ registry, defaults, catalogs, overrides = [], synced = [], claudeVersion = null, dismissed = {} }) {
  const cli = semver(claudeVersion);
  const rows = [];
  for (const [family, id] of Object.entries(registry.models)) {
    const vendor = vendorOf(id);
    const cat = vendor ? catalogs[vendor] : null;
    const entry = cat?.models.find((m) => m.id === id) || null;
    const track = tracks(registry, family);
    const alerts = [];

    if (cat?.ok && track) {
      const top = newestFor(cat.models, family, { above: id });
      if (top) {
        const acceptable = meetsCli(top, cli);
        alerts.push({
          kind: 'update', family, id, candidate: top.id, displayName: top.displayName,
          acceptable,
          reason: acceptable ? null : `needs Claude Code ≥ ${top.minCliVersion}${cli ? ` (installed ${cli.join('.')})` : ' (installed version unknown)'}`,
        });
      }
    }
    if (entry && (entry.upgrade || entry.retirementAt)) {
      alerts.push({
        kind: 'retiring', family, id, date: entry.retirementAt,
        message: entry.upgrade?.message ?? null, candidate: entry.upgrade?.model ?? null, acceptable: !!entry.upgrade?.model,
      });
    }
    if (cat?.ok && !entry) alerts.push({ kind: 'vanished', family, id, acceptable: false });

    const d = dismissed[family];
    for (const a of alerts) {
      a.key = alertKey(a);
      a.dismissed = !!(d && d.id === id && Array.isArray(d.keys) && d.keys.includes(a.key));
    }
    rows.push({
      family, id, vendor, track,
      displayName: entry?.displayName ?? null,
      // What its CLI accepts for the current id, when the catalog says (agy refuses any other effort); null: no list.
      efforts: entry?.efforts?.length ? entry.efforts : null,
      source: synced.includes(family) ? 'synced' : overrides.includes(family) ? 'override' : 'default',
      defaultId: defaults.models?.[family] ?? null,
      versionOf: versionOf(family, registry),
      ...(versionOf(family, registry) ? {} : { versions: knownVersions({ family, registry, defaults, catalogs }) }),
      alerts,
    });
  }
  const pending = rows.reduce((n, r) => n + r.alerts.filter((a) => !a.dismissed).length, 0);
  return { rows, pending };
}

/* ── sync: families.json from the catalogs ────────────────────────────── */

/** Who takes a word two catalogs offer anew: the first here. */
const SYNC_ORDER = ['claude', 'codex', 'grok', 'agy'];

/**
 * What a sync would write to families.json: each word no family has yet, added at its newest id, and each
 * families.json family moved to a strictly higher id when nothing names it and it is not pinned. Every word left
 * out comes back with why. It never removes an entry and never moves one to a lower id: a partial list, a shorter
 * Codex home or another login's Claude catalog must not take away a family that is called by name. `inUse` is the
 * set of families a role, flavor or pause names, or null when that cannot be told; then nothing moves. Shipped
 * families are never written: they keep the update alert and Accept.
 */
export function planSync({ catalogs, reg, inUse, cli = null }) {
  const add = [], move = [], skipped = [];
  const shipped = reg.defaults.models || {};
  const entries = reg.userFamilies || {};
  const hidden = reg.familiesHidden || {};
  const claimed = new Map();
  for (const vendor of SYNC_ORDER) {
    const cat = catalogs?.[vendor];
    if (!cat?.ok) continue;
    // Only ids the registry would keep, and that this vendor's CLI runs, are ranked: a higher id it would hide must
    // neither be written nor shadow a lower valid one.
    const usable = cat.models.filter((m) => ID_RE.test(m.id) && vendorOf(m.id) === vendor);
    const words = [...new Set(usable.filter((m) => !m.hidden && m.family).map((m) => m.family))].sort();
    for (const word of words) {
      const skip = (why) => skipped.push({ family: word, vendor, why });
      const newest = (above) => {
        const top = newestFor(usable, word, { above, cli, gated: true });
        const problem = top && familyEntryProblem(word, { id: top.id }, shipped);
        return problem ? { problem } : { top };
      };
      if (Object.hasOwn(shipped, word)) {
        const own = vendorOf(reg.registry.models[word]);
        if (own !== vendor) skip(`the shipped ${own ? `${vendorLabel(own)} ` : ''}family has that name`);
        continue;
      }
      if (Object.hasOwn(hidden, word)) { skip(`families.json has a hidden entry by that name (${hidden[word]})`); continue; }
      const entry = entries[word];
      if (entry) {
        const own = vendorOf(entry.id);
        if (own !== vendor) { skip(`the ${vendorLabel(own)} family ${word} in families.json has that name`); continue; }
        if (!entry.track || !inUse || inUse.has(word)) continue;
        const { top, problem } = newest(entry.id);
        if (problem) skip(problem);
        else if (top) move.push({ family: word, vendor, from: entry.id, to: top.id });
        continue;
      }
      if (claimed.has(word)) { skip(`${vendorLabel(claimed.get(word))} offers ${word} too, and has the name`); continue; }
      const { top, problem } = newest(null);
      if (problem) { skip(problem); continue; }
      if (!top) {
        const blocked = newestFor(usable, word);
        skip(blocked ? `needs Claude Code ≥ ${blocked.minCliVersion}` : 'none of its ids has a version ACS can order');
        continue;
      }
      add.push({ family: word, vendor, id: top.id });
      claimed.set(word, vendor);
    }
  }
  return { add, move, skipped };
}
