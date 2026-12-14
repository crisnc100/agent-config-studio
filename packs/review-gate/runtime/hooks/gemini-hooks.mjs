// Shared by install-agent-guard.mjs, lib/packs.js and ask-model (through the installed runtime) so all three read
// agy's ~/.gemini/config/hooks.json and recognise the guard's entry the same way.
import { isDeepStrictEqual } from 'node:util'
import { shellCommand } from './cursor-hooks.mjs'

export { shellCommand }

// agy's hooks.json is one object of named hook sets; the guard owns this one name and no other.
export const AGY_GUARD_KEY = 'acs-review-gate'

const jsonObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

export const agyCommand = (command) => `${command} --agy`

// The matcher-group shape builds/harness-spread/probe/run.sh proved: matcher run_command calls the hook for the shell tool only.
export const agyGuardEntry = (command) => ({
  PreToolUse: [{ matcher: 'run_command', hooks: [{ type: 'command', command: agyCommand(command), timeout: 30 }] }],
})

export function readGeminiHooks(path, bytes) {
  if (bytes == null) return {}
  let doc
  try { doc = JSON.parse(bytes.toString('utf8')) }
  catch { throw new Error(`${path} is not valid JSON; fix it before changing the agy hook`) }
  if (!jsonObject(doc) || (Object.hasOwn(doc, AGY_GUARD_KEY) && !jsonObject(doc[AGY_GUARD_KEY]))) {
    throw new Error(`${path} must be a JSON object, with an object under "${AGY_GUARD_KEY}" when that key is present`)
  }
  return doc
}

// Active means the ACS key holds exactly the entry install writes, in any key order (another program may rewrite the
// file); an edited or stale entry needs repair.
export const agyGuardActive = (doc, command) => Object.hasOwn(doc, AGY_GUARD_KEY)
  && isDeepStrictEqual(doc[AGY_GUARD_KEY], agyGuardEntry(command))

// Cursor is left alone so a repair for agy changes only agy's file.
export const agyRepairCommand = (node, installer, hooksPath) =>
  `ACS_PACKS_CURSOR_GUARD=0 ${shellCommand(node)} ${shellCommand(installer)} install --no-claude --no-codex --gemini-hooks ${shellCommand(hooksPath)}`
