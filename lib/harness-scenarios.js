/**
 * Past situations a comparison can replay: the scenario folders the operator added (plus
 * ~/.agent-config-studio/harness/scenarios/ when it exists), each holding `<case>/situation.json` and
 * `<case>/key.json`. Only those two files are read in a folder; a case's project is read only through git's
 * object store at its base commit (lib/worktree.js fileAtCommit), never its working tree.
 *
 * The page and the API name a scenario by an opaque id made here; a path never comes back from the client.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HOME, isCredential, isDenied, readUserText } from './paths.js';
import { fileAtCommit, literalRepoPath } from './worktree.js';

export const MAX_FOLDERS = 10;
/** Entries looked at in one folder before it stops and says so. */
const MAX_ENTRIES = 2000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_CONTEXT_FILES = 60;
/** The answer-key rule types this studio checks itself; every other one is "not checked here". */
export const CHECKED_TYPES = Object.freeze(['patterns', 'paths', 'tests']);

export const harnessDir = (home = HOME) => path.join(home, '.agent-config-studio', 'harness');
const configPath = (home) => path.join(harnessDir(home), 'config.json');
const defaultFolder = (home) => path.join(harnessDir(home), 'scenarios');
const tildeIn = (home) => (p) => (p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p);
const bad = (status, message) => Object.assign(new Error(message), { status });
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.lstatSync(p).isFile(); } catch { return false; } };

/** Temp file and rename, so a reader never sees half a file. */
export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** The added folders, as stored. An unreadable config reads as none, with the reason. */
export function readConfig(home = HOME) {
  const file = configPath(home);
  if (!fs.existsSync(file)) return { folders: [] };
  try {
    const doc = JSON.parse(readUserText(file, { maxBytes: 64 * 1024 }));
    const folders = Array.isArray(doc?.folders) ? doc.folders.filter((f) => typeof f === 'string' && path.isAbsolute(f)).slice(0, MAX_FOLDERS) : [];
    return { folders };
  } catch (e) {
    return { folders: [], why: `The scenario folder list could not be read: ${e.message}` };
  }
}

const caseDirs = (folder) => {
  let names;
  try { names = fs.readdirSync(folder, { withFileTypes: true }); } catch { return { dirs: [], capped: false, readable: false }; }
  const capped = names.length > MAX_ENTRIES;
  return { dirs: names.slice(0, MAX_ENTRIES).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort(), capped, readable: true };
};
const hasBoth = (dir) => isFile(path.join(dir, 'situation.json')) && isFile(path.join(dir, 'key.json'));

/** Add or remove a scenario folder. Returns the new list. */
export function changeFolders({ action, path: input }, home = HOME) {
  if (action !== 'add' && action !== 'remove') throw bad(400, 'Say add or remove.');
  if (typeof input !== 'string' || !input.trim()) throw bad(400, 'Give the folder’s full path.');
  const typed = input.trim();
  const expanded = typed === '~' ? home : typed.startsWith('~/') ? path.join(home, typed.slice(2)) : typed;
  const { folders, why } = readConfig(home);
  if (why) throw bad(409, `${why}. Fix or remove ${tildeIn(home)(configPath(home))} first.`);
  if (action === 'remove') {
    let real = null;
    try { real = fs.realpathSync(expanded); } catch {}
    const at = folders.findIndex((f) => f === expanded || f === real);
    if (at === -1) throw bad(404, 'That folder is not in the list.');
    const next = folders.filter((_, i) => i !== at);
    writeAtomic(configPath(home), `${JSON.stringify({ folders: next }, null, 2)}\n`);
    return next;
  }
  if (!path.isAbsolute(expanded)) throw bad(400, `Type the folder’s full path, starting with / or ~/ — "${typed.slice(0, 80)}" is relative.`);
  let real;
  try { real = fs.realpathSync(expanded); } catch { throw bad(404, 'That folder does not exist.'); }
  if (!isDir(real)) throw bad(400, 'That path is not a folder.');
  if (isDenied(real) || isCredential(real)) throw bad(403, 'That folder is one the studio never reads.');
  if (folders.includes(real)) throw bad(409, 'That folder is already in the list.');
  if (folders.length >= MAX_FOLDERS) throw bad(409, `At most ${MAX_FOLDERS} folders. Remove one first.`);
  if (!caseDirs(real).dirs.some((name) => hasBoth(path.join(real, name)))) {
    throw bad(400, 'No scenario found there: a scenario is a folder holding situation.json and key.json.');
  }
  const next = [...folders, real];
  writeAtomic(configPath(home), `${JSON.stringify({ folders: next }, null, 2)}\n`);
  return next;
}

export const scenarioId = (realFolder, caseId) => `s-${crypto.createHash('sha256').update(`${realFolder}\0${caseId}`).digest('hex').slice(0, 12)}`;

function readJson(file) {
  return JSON.parse(readUserText(file, { maxBytes: MAX_FILE_BYTES }));
}

/** One case folder → a scenario with its private parts (repo, situation, key) and what the page may see. */
async function readScenario(folder, caseId, tilde) {
  const dir = path.join(folder, caseId);
  const base = { id: scenarioId(folder, caseId), folder: tilde(folder), caseId, title: caseId, request: '', baseSha: null, contextFiles: [],
    keyLines: { script: 0, judge: 0, checkedHere: 0 }, ready: false, why: null };
  const notReady = (why, extra = {}) => ({ shown: { ...base, ...extra, why }, situation: null, key: null, repo: null });
  let situation, key;
  try { situation = readJson(path.join(dir, 'situation.json')); key = readJson(path.join(dir, 'key.json')); }
  catch (e) { return notReady(`Its files could not be read: ${e.message}`); }
  if (!isObj(situation) || !isObj(key)) return notReady('Its files are not JSON objects.');
  const request = typeof situation.request === 'string' ? situation.request.trim() : '';
  const lines = Array.isArray(key.lines) ? key.lines.filter(isObj) : null;
  const shownLines = lines ? {
    script: lines.filter((l) => l.kind === 'script').length,
    judge: lines.filter((l) => l.kind === 'judge').length,
    checkedHere: lines.filter((l) => l.kind === 'script' && CHECKED_TYPES.includes(l.rule?.type)).length,
  } : base.keyLines;
  const contextFiles = Array.isArray(situation.contextFiles) ? situation.contextFiles : null;
  const extra = {
    title: request.split('\n')[0].slice(0, 160) || caseId, request: request.slice(0, 4000),
    baseSha: typeof situation.baseSha === 'string' ? situation.baseSha : null,
    contextFiles: (contextFiles || []).filter((f) => typeof f === 'string').slice(0, MAX_CONTEXT_FILES),
    keyLines: shownLines,
  };
  if (!request) return notReady('It has no request.', extra);
  if (!lines) return notReady('Its answer key has no lines.', extra);
  if (!contextFiles) return notReady('It lists no context files.', extra);
  if (contextFiles.length > MAX_CONTEXT_FILES) return notReady(`It lists more than ${MAX_CONTEXT_FILES} context files.`, extra);
  const badPath = contextFiles.find((f) => !literalRepoPath(f));
  if (badPath !== undefined) return notReady(`A context file is not a plain path inside the project: ${JSON.stringify(String(badPath).slice(0, 80))}.`, extra);
  const repo = situation.repo;
  if (typeof repo !== 'string' || !path.isAbsolute(repo) || !isDir(repo) || !fs.existsSync(path.join(repo, '.git'))) {
    return notReady('The project it names is not a git repository on this machine.', extra);
  }
  if (typeof situation.baseSha !== 'string' || !/^[0-9a-f]{7,64}$/i.test(situation.baseSha)) return notReady('Its base commit is not a commit id.', extra);
  try { await fileAtCommit(repo, situation.baseSha, null); }
  catch (e) { return notReady(e.code === 'no-commit' ? 'Its base commit is not in that project.' : 'The project it names is not a git repository on this machine.', extra); }
  return { shown: { ...base, ...extra, ready: true, why: null }, situation, key: { lines }, repo };
}

/**
 * Every folder (the default one first when it exists) with its comparable scenarios, and the subfolders that are
 * not scenarios counted, never read. `full` keeps each scenario's private parts for the comparison.
 */
export async function listScenarios({ home = HOME, full = false } = {}) {
  const tilde = tildeIn(home);
  const config = readConfig(home);
  const folders = [];
  const dflt = defaultFolder(home);
  if (isDir(dflt)) folders.push({ path: fs.realpathSync(dflt), removable: false });
  for (const f of config.folders) if (!folders.some((x) => x.path === f)) folders.push({ path: f, removable: true });
  const scenarios = [];
  const shownFolders = [];
  for (const f of folders) {
    // A hand-edited list is held to the same rule as Add: a folder the studio never reads is listed, not read.
    if (isDenied(f.path) || isCredential(f.path)) {
      shownFolders.push({ path: tilde(f.path), removable: f.removable, present: false, scenarios: 0, other: 0, capped: false, why: 'This is a folder the studio never reads.' });
      continue;
    }
    const { dirs, capped, readable } = caseDirs(f.path);
    let comparable = 0, other = 0;
    for (const name of dirs) {
      if (!hasBoth(path.join(f.path, name))) { other++; continue; }
      const s = await readScenario(f.path, name, tilde);
      scenarios.push(full ? s : s.shown);
      comparable++;
    }
    shownFolders.push({ path: tilde(f.path), removable: f.removable, present: readable, scenarios: comparable, other, capped,
      ...(readable ? {} : { why: 'This folder is not there any more, or cannot be read.' }) });
  }
  return { folders: shownFolders, scenarios, ...(config.why ? { why: config.why } : {}) };
}

/** The scenarios a comparison asked for, by id, with their private parts; unknown ids are left out. */
export async function scenariosById(ids, home = HOME) {
  const { scenarios } = await listScenarios({ home, full: true });
  const byId = new Map(scenarios.map((s) => [s.shown.id, s]));
  return ids.map((id) => byId.get(id) || null);
}
