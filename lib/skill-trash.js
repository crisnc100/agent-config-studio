import fs from 'node:fs';
import path from 'node:path';
import { BATCH_LIMIT, preflight, RAW_LIMIT, removeBatch } from './batch-delete.js';
import { tilde } from './paths.js';
import { directoryIdentity, listSkills, skillRevision, skillRowRevision } from './skills.js';

const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
const changed = () => invalid('The selected skills or their locations changed. Refresh Skills and preview the move again.', 409);
const below = (child, dir) => child.startsWith(dir + path.sep);
const digest = /^[a-f0-9]{64}$/;

// Compare only ancestor identities so moving a sibling leaves the stamp valid.
// Inside the skill, a changed entry would move data the preview no longer describes.
function stampDirectory(dir, expectedIdentity) {
  const stats = (p) => fs.lstatSync(p, { bigint: true });
  const parts = dir.split(path.sep).slice(1);
  const ids = [];
  let current = path.parse(dir).root;
  for (const part of parts) {
    current = path.join(current, part);
    const st = stats(current);
    if (!st.isDirectory()) throw new Error('A link or a non-directory is on the path.');
    ids.push(directoryIdentity(current, st));
  }
  if (ids.at(-1) !== expectedIdentity) throw changed();
  const entries = [];
  function walk(p, rel, depth) {
    const st = stats(p);
    if (depth > 33 || (!st.isDirectory() && !st.isFile())) {
      throw new Error('The folder contains a link or an unsupported entry.');
    }
    entries.push([rel, `${st.dev}:${st.ino}:${st.birthtimeNs}:${st.ctimeNs}:${st.mtimeNs}:${st.size}:${st.mode}`]);
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(p).sort()) walk(path.join(p, name), path.join(rel, name), depth + 1);
    }
  }
  walk(dir, '', 0);
  return skillRevision([ids, entries]);
}

function selection(body) {
  const { skills } = body;
  if (!Array.isArray(skills) || !skills.length || skills.length > RAW_LIMIT
    || skills.some((row) => typeof row?.id !== 'string' || typeof row.revision !== 'string'
      || !/^[a-f0-9]{12}$/.test(row.id) || !digest.test(row.revision))
    || new Set(skills.map((row) => row.id)).size !== skills.length) {
    throw invalid('Select skill rows from the current Skills list.');
  }
  return skills.map(({ id, revision }) => ({ id, revision })).sort((a, b) => a.id.localeCompare(b.id));
}

function discoveryRefusal(copy) {
  if (copy.rootId && copy.source !== 'project') return 'Read-only folder.';
  if (copy.linkedRoot || copy.origin !== copy.dir) return 'Reached through a linked folder. The link stays in place.';
  if (copy.broken) return 'This skill is unavailable.';
  return null;
}

function plan(body) {
  const selected = selection(body);
  const rows = listSkills();
  const byId = new Map(rows.filter((row) => !row.broken).map((row) => [row.id, row]));
  const allCopies = rows.flatMap((row) => [row, ...row.aliases]);
  const targets = new Map();
  const skipped = [];
  const skip = (item, reason) => skipped.push({ name: item.name, display: item.display, reason });
  // A skipped spelling can share the directory of a writable discovery, or
  // reach a skill folder that contains another discovery.
  const refused = new Map();
  for (const copy of allCopies) {
    const reason = discoveryRefusal(copy);
    if (reason) refused.set(copy.dir, { display: tilde(copy.origin), reason });
  }
  for (const { id, revision } of selected) {
    const row = byId.get(id);
    if (!row || skillRowRevision(row) !== revision) throw changed();
    for (const copy of [row, ...row.aliases]) {
      const item = { name: row.displayName, display: tilde(copy.origin) };
      const reason = discoveryRefusal(copy);
      if (reason) {
        skip(item, reason);
      } else if (!targets.has(copy.dir)) {
        try { targets.set(copy.dir, { ...item, identity: copy.identity, stamp: stampDirectory(copy.dir, copy.identity) }); }
        catch (e) {
          const reason = e.code ? 'The skill folder could not be checked.' : e.message;
          refused.set(copy.dir, { display: item.display, reason });
          skip(item, reason);
        }
      }
    }
  }

  const removeRefusedTargets = () => {
    const blocked = [...refused];
    for (const [dir, item] of targets) {
      const match = blocked.find(([other]) => dir === other || below(dir, other));
      if (!match) continue;
      const [other, { display, reason }] = match;
      const relationship = dir === other ? 'This folder is also reached at' : 'This folder is inside the skill at';
      skip(item, `${relationship} ${display}. ${reason}`);
      targets.delete(dir);
    }
  };
  removeRefusedTargets();

  // The batch reports the first refusal. Remove only that copy and check the
  // rest so the preview can give the reason at each location.
  while (targets.size) {
    try { preflight({ paths: [...targets.keys()] }); break; }
    catch (e) {
      const dir = e.payload?.path;
      if (!targets.has(dir)) throw e;
      const item = targets.get(dir);
      const reason = e.message.replace(/ — nothing was deleted$/, '');
      const detail = reason.startsWith(item.display + ' ') ? reason.slice(item.display.length + 1) : reason;
      skip(item, detail);
      targets.delete(dir);
      refused.set(dir, { display: item.display, reason: detail });
      removeRefusedTargets();
    }
  }
  // The batch collapses overlapping paths; a refused child must block its parent too.
  for (const dir of [...targets.keys()].sort((a, b) => b.length - a.length)) {
    if (allCopies.some((copy) => (below(copy.dir, dir) && !targets.has(copy.dir))
      || (below(copy.origin, dir) && (copy.linkedRoot || copy.origin !== copy.dir || !targets.has(copy.origin))))) {
      skip(targets.get(dir), 'Contains another skill that cannot be moved with this selection.');
      targets.delete(dir);
    }
  }
  // A skipped parent can leave individually eligible children in the batch.
  if (targets.size > BATCH_LIMIT) preflight({ paths: [...targets.keys()] });
  return { targets, skipped, receipt: skillRevision([selected, [...targets], skipped]) };
}

export function previewSkillTrash(body) {
  const { targets, skipped, receipt } = plan(body);
  return { receipt, moves: [...targets.values()].map(({ name, display }) => ({ name, display })), skipped };
}

export async function trashSkills(body) {
  if (typeof body.receipt !== 'string' || !digest.test(body.receipt)) throw invalid('Preview the move before confirming it.');
  const { targets, receipt } = plan(body);
  if (receipt !== body.receipt) throw changed();
  if (!targets.size) throw invalid('There are no skill folders to move.');
  const { results, historyWarnings } = await removeBatch({ paths: [...targets.keys()] }, {
    sameDevice: true,
    validateItem(abs, input) {
      const item = targets.get(input);
      if (abs === input && item) {
        try { if (item.stamp === stampDirectory(input, item.identity)) return; } catch {}
      }
      throw changed();
    },
  });
  return { results: results.map(({ path: _path, ...result }) => result), historyWarnings };
}
