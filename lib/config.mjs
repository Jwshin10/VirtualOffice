// A project's settings: `.office/config.json` in the project says what the office needs to know about it,
// and `.office/brief.md` holds the rules every agent reads. SETUP.md explains each field.

import path from 'node:path'

export const FOLDER = '.office'
/** Changes here always wait for the owner: they decide what runs on their computer and on GitHub. */
const ALWAYS_SENSITIVE = [`${FOLDER}/`, '.github/', '.claude/', '.mcp.json']

const text = (v) => typeof v === 'string' && v.trim() !== ''
const texts = (v) => Array.isArray(v) && v.every(text)
const inside = (v) => text(v) && !path.posix.isAbsolute(v) && !path.win32.isAbsolute(v) && !v.split(/[\\/]/).includes('..')
const command = (v) => text(v) || (v && typeof v === 'object' && text(v.windows) && text(v.other) && Object.keys(v).length === 2)

const LIST = { ok: texts, want: 'a list of texts' }
const TEXT = { ok: text, want: 'a text' }
const RUN = { ok: command, want: 'a command, or { "windows": "…", "other": "…" }' }
const PLACE = { ok: inside, want: 'a folder inside the project, such as "." or "web"' }

const FIELDS = {
  name: { ...TEXT, needed: true },
  project: { ...TEXT, needed: true },
  about: { ...TEXT, needed: true },
  areas: { ...LIST, needed: true },
  base: TEXT,
  map: LIST,
  quickTest: TEXT,
  commands: LIST,
  tryIt: TEXT,
  sensitive: LIST,
  publishes: LIST,
  afterMerge: TEXT,
  install: { each: { in: PLACE, run: { ...RUN, needed: true }, files: LIST, keep: { ok: (v) => Array.isArray(v) && v.every(inside), want: 'a list of folders' } } },
  checks: { each: { name: { ...TEXT, needed: true }, in: PLACE, run: { ...RUN, needed: true }, for: LIST } },
  topics: { inner: { build: LIST, polish: LIST } },
}

function problemsIn(value, fields, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${where || 'The file'} must be written as { … }`]
  const at = (key) => (where ? `${where}.${key}` : key)
  const unknown = Object.keys(value).filter((key) => !Object.hasOwn(fields, key)).map((key) => `${at(key)} is not a setting. There are: ${Object.keys(fields).join(', ')}`)
  return [...unknown, ...Object.entries(fields).flatMap(([key, field]) => {
    const v = value[key]
    if (v === undefined) return field.needed ? [`${at(key)} is missing`] : []
    if (field.inner) return problemsIn(v, field.inner, at(key))
    if (field.each) return Array.isArray(v) ? v.flatMap((item, i) => problemsIn(item, field.each, `${at(key)}[${i}]`)) : [`${at(key)} must be a list`]
    return field.ok(v) ? [] : [`${at(key)} must be ${field.want}`]
  })]
}

const here = (run, platform) => (typeof run === 'string' ? run : platform === 'win32' ? run.windows : run.other)

/** The settings with every gap filled, for this kind of computer. Says everything that is wrong at once. */
export function readConfig(json, platform = process.platform) {
  let raw
  try {
    raw = JSON.parse(json.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new Error(`${FOLDER}/config.json is not valid JSON: ${error.message}`)
  }
  const problems = problemsIn(raw, FIELDS, '')
  if (/"TODO\b/.test(json)) problems.push('some settings still say TODO')
  if (problems.length) throw new Error(`${FOLDER}/config.json needs a change:\n${problems.map((p) => `- ${p}`).join('\n')}`)
  return {
    ...raw,
    areas: [...new Set([...raw.areas, 'other'])],
    map: raw.map ?? [],
    commands: raw.commands ?? [],
    publishes: raw.publishes ?? [],
    sensitive: [...new Set([...(raw.sensitive ?? []), ...ALWAYS_SENSITIVE])],
    install: (raw.install ?? []).map((i) => ({ in: i.in ?? '.', run: here(i.run, platform), files: i.files ?? [], keep: i.keep ?? [] })),
    checks: (raw.checks ?? []).map((c) => ({ name: c.name, in: c.in ?? '.', run: here(c.run, platform), for: c.for ?? [''] })),
    topics: { build: raw.topics?.build ?? [], polish: raw.topics?.polish ?? [] },
  }
}

/** The line a draft of the brief starts with. Setup waits until somebody has written the real one. */
export const UNFINISHED = '<!-- DRAFT: replace this file with the real brief, then delete this line. SETUP.md says how. -->'

export function readBrief(brief) {
  if (!brief.trim() || brief.includes('<!-- DRAFT')) throw new Error(`${FOLDER}/brief.md is still a draft. Write what the agents must know, then delete its DRAFT line.`)
  return brief.trim()
}
