// The map of the code that every agent starts with: each file, and what else it offers. It is made from the
// files, so it is never out of date. A project too big for that gets a coarser map, because everyone reads it.

import path from 'node:path'

const LIMIT = 24_000 // characters
const JS = /^export (?:default )?(?:async )?(?:function|const|class|type|interface|enum) (\w+)/gm
const TYPES = /^\s*(?:(?:public|internal|open|final|sealed|abstract|data|static|partial|export)\s+)*(?:class|interface|struct|enum|protocol|trait|object|record|mixin|extension)\s+(\w+)/gm
/** How each language names what a file offers. */
const OFFERS = {
  ts: JS, tsx: JS, mts: JS, js: JS, jsx: JS, mjs: JS, cjs: JS, vue: JS, svelte: JS, astro: JS,
  py: /^(?:async def|def|class) ([A-Za-z]\w*)/gm,
  go: /^(?:func (?:\([^)]*\) )?|type )([A-Z]\w*)/gm,
  rs: /^pub (?:async )?(?:fn|struct|enum|trait|type|mod) (\w+)/gm,
  rb: /^\s*(?:class|module) ([\w:]+)/gm,
  ex: /^\s*defmodule ([\w.]+)/gm,
  gd: /^(?:class_name|func) ([A-Za-z]\w*)/gm,
  lua: /^function ([\w.:]+)/gm,
  sql: /^create (?:or replace )?(?:table|view|function)(?: if not exists)? ([\w."]+)/gim,
  dart: TYPES, swift: TYPES, kt: TYPES, java: TYPES, cs: TYPES, php: TYPES, scala: TYPES, c: null, h: TYPES, cpp: TYPES, hpp: TYPES, m: null, sh: null, ps1: null, html: null, css: null, scss: null, tf: null,
}
const kindOf = (file) => path.posix.extname(file).slice(1).toLowerCase()
const TEST = /(^|\/)(__tests__|tests?|spec)\/|[._](test|spec)\.\w+$|(^|\/)test_[^/]*\.py$/
const FOREIGN = /(^|\/)(vendor|third_party|node_modules|dist)\/|\.min\.(js|css)$/

function print(files, line) {
  const folders = Map.groupBy(files, (f) => path.posix.dirname(f))
  return [...folders].map(([dir, list]) => `${dir}/: ${line(list)}`).join('\n')
}

/** `read(file)` gives the text of a file. */
export async function mapOf(all, read, limit = LIMIT) {
  const files = all.filter((f) => Object.hasOwn(OFFERS, kindOf(f)) && !TEST.test(f) && !FOREIGN.test(f))
  const names = (list) => list.map((f) => path.posix.basename(f)).join('; ')
  const plain = print(files, names)
  if (plain.length <= limit) {
    const offers = new Map()
    for (const file of files) {
      const found = OFFERS[kindOf(file)]
      if (!found) continue
      const own = path.posix.basename(file).replace(/\.\w+$/, '')
      const said = [...new Set([...(await read(file)).matchAll(found)].map((m) => m[1]))].filter((n) => n !== own).slice(0, 6)
      if (said.length) offers.set(file, said)
    }
    const full = print(files, (list) => list.map((f) => path.posix.basename(f) + (offers.has(f) ? ` (${offers.get(f).join(', ')})` : '')).join('; '))
    return full.length <= limit ? full : plain
  }
  const count = print(files, (list) => `${list.length} file${list.length === 1 ? '' : 's'}`)
  if (count.length <= limit) return `This project is big, so here are only its folders. Search for the files you need.\n${count}`
  const top = Map.groupBy(files, (f) => f.split('/').slice(0, -1).slice(0, 2).join('/') || '.')
  return `This project is very big, so here are only its main folders. Search for the files you need.\n${[...top].map(([dir, list]) => `${dir}/: ${list.length} files`).join('\n')}`.slice(0, limit)
}
