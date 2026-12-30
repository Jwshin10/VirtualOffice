// Runs one agent with the Claude Agent SDK and translates what happens into office events.
// It signs in the same way Claude Code does on this computer, so work counts toward your Claude plan.

import path from 'node:path'
import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { Inbox } from './inbox.mjs'
import { emptyTokens } from './office.mjs'

const READ = ['Read', 'Grep', 'Glob', 'Bash']
const WEB = ['WebSearch', 'WebFetch']
// Commands that only look. Claude Code already lets plain reading commands through by itself.
const LOOK = ['Bash(git log *)', 'Bash(git diff *)', 'Bash(git show *)', 'Bash(git status *)']
/** Checks agents run all day. Naming them skips the safety review of each one, which takes a moment. */
export const checkRules = ({ checks = [], commands = [] }) => [...new Set([...checks.map((c) => c.run), ...commands])].map((c) => `Bash(${c.replace(/ ?\*$/, '')} *)`)

/**
 * What each kind of work may use. `allowed` runs at once. In 'auto' mode Claude reviews anything else
 * and blocks what looks risky; in 'default' mode anything else is refused. Nobody waits for the owner.
 */
const KINDS = {
  talk: { tools: [], allowed: [], mode: 'default' },
  read: { tools: READ, allowed: ['Read', 'Grep', 'Glob', ...LOOK], mode: 'default' },
  study: { tools: [...READ, ...WEB], allowed: ['Read', 'Grep', 'Glob', ...WEB, ...LOOK], mode: 'default' },
  build: { tools: [...READ, 'Edit', 'Write', 'TodoWrite', ...WEB], allowed: ['Read', 'Grep', 'Glob', 'TodoWrite', ...WEB, ...LOOK], mode: 'auto' },
}
// Everyone is shown all of these, in the same order: see tools.mjs. What isn't in someone's own list is refused.
const EVERY = [...KINDS.build.tools, 'Agent']
// Only the office sends work out, after its checks. Agents also get no GitHub sign-in: see childEnv.
const NEVER = ['Bash(git push *)', 'Bash(gh *)', 'PowerShell(git push *)', 'PowerShell(gh *)']

/** Refuses the tools an agent sees but that aren't part of its work. This also holds for tools that never ask first. */
export function onlyOwn(own) {
  return async ({ tool_name: name }) => {
    const known = EVERY.includes(name) || name.startsWith('mcp__office__')
    if (!known || own.includes(name)) return {}
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'That tool is not part of this work. Go on without it.' } }
  }
}

export function schemaFor(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([name, f]) => {
      const type = f.type === 'choice' ? z.enum(f.values) : z.string()
      const said = f.about || f.max ? type.describe([f.about, f.max && `Up to ${f.max} characters`].filter(Boolean).join('. ')) : type
      return [name, f.optional ? said.optional() : said]
    }),
  )
}

function officeServer(officeTools) {
  return createSdkMcpServer({
    name: 'office',
    tools: Object.entries(officeTools).map(([name, t]) =>
      tool(name, t.about, schemaFor(t.fields), async (input) => ({ content: [{ type: 'text', text: String(await t.run(input)) }] })),
    ),
  })
}

/** A short line for the speech bubble: which file, which command, which page. */
export function describeTool(name, input = {}) {
  const file = input.file_path ?? input.notebook_path
  if (file) return path.basename(String(file).replaceAll('\\', '/'))
  if (name === 'WebFetch') {
    try {
      return new URL(input.url).hostname
    } catch {
      return String(input.url ?? '')
    }
  }
  return String(input.command ?? input.pattern ?? input.query ?? input.description ?? input.title ?? input.question ?? '').split('\n')[0]
}

export function tokensFrom(modelUsage = {}) {
  const total = emptyTokens()
  for (const m of Object.values(modelUsage)) {
    total.input += m.inputTokens ?? 0
    total.output += m.outputTokens ?? 0
    total.cacheWrite += m.cacheCreationInputTokens ?? 0
    total.cacheRead += m.cacheReadInputTokens ?? 0
  }
  return total
}

function minus(a, b) {
  return Object.fromEntries(Object.keys(a).map((k) => [k, Math.max(0, a[k] - (b[k] ?? 0))]))
}

/** Turns the stream of SDK messages into office events. Kept apart from the SDK so it can be tested. */
export function translator(onEvent) {
  const live = emptyTokens()
  const seen = new Map() // message id -> usage already counted
  return (message) => {
    const helper = message.parent_tool_use_id ?? null
    if (message.type === 'assistant') {
      const { id, usage } = message.message
      if (usage) {
        // One answer arrives in several pieces that repeat its usage, so count only what is new.
        const now = { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0, cacheWrite: usage.cache_creation_input_tokens ?? 0, cacheRead: usage.cache_read_input_tokens ?? 0 }
        const before = seen.get(id) ?? emptyTokens()
        for (const key of Object.keys(live)) {
          live[key] += Math.max(0, now[key] - before[key])
          now[key] = Math.max(now[key], before[key])
        }
        seen.set(id, now)
        // How much the agent has in mind now. A long memory makes every next step slower.
        const context = helper ? undefined : now.input + now.cacheWrite + now.cacheRead
        onEvent({ type: 'tokens', tokens: { ...live }, context })
      }
      for (const block of message.message.content ?? []) {
        if (block.type === 'thinking') onEvent({ type: 'thinking', helper })
        if (block.type !== 'tool_use') continue
        if (block.name === 'TodoWrite') {
          const todos = block.input?.todos ?? []
          const at = todos.findIndex((t) => t.status === 'in_progress')
          if (at >= 0) onEvent({ type: 'step', helper, step: { at: at + 1, of: todos.length, text: todos[at].activeForm ?? todos[at].content } })
          continue
        }
        if (block.name === 'Agent' || block.name === 'Task') {
          onEvent({ type: 'helper-start', id: block.id, parent: helper, role: block.input?.subagent_type, title: block.input?.description })
        }
        const name = block.name.replace(/^mcp__office__/, '').replaceAll('_', ' ')
        const event = { type: 'tool', helper, name, detail: describeTool(block.name, block.input) }
        if (['Edit', 'Write'].includes(block.name)) event.file = block.input?.file_path
        onEvent(event)
      }
    }
    // A helper that works in the background reports its end here, long after its tool call returned.
    if (message.type === 'system' && message.subtype === 'task_notification' && message.tool_use_id) {
      onEvent({ type: 'helper-end', helper: message.tool_use_id })
    }
  }
}

/** What could push, publish or deploy from this computer. */
const KEYS = [
  'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'SSH_AUTH_SOCK',
  'EXPO_TOKEN', 'NPM_TOKEN', 'NODE_AUTH_TOKEN', 'VERCEL_TOKEN', 'NETLIFY_AUTH_TOKEN', 'CLOUDFLARE_API_TOKEN', 'FLY_API_TOKEN', 'RAILWAY_TOKEN',
  'HEROKU_API_KEY', 'SUPABASE_ACCESS_TOKEN', 'FIREBASE_TOKEN', 'TWINE_PASSWORD', 'UV_PUBLISH_TOKEN', 'CARGO_REGISTRY_TOKEN', 'NUGET_API_KEY', 'DOCKER_AUTH_CONFIG',
  'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AZURE_CLIENT_SECRET', 'GOOGLE_APPLICATION_CREDENTIALS',
]

/** The agents' surroundings: this computer's own, without the keys to GitHub and the usual places to publish. */
export function childEnv(noKeys, from = process.env) {
  const env = {
    ...from,
    CLAUDE_AGENT_SDK_CLIENT_APP: 'agent-office',
    // Helpers report back before their boss finishes, so no work is cut off at the end.
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    // The office keeps its own notebook. Claude's would also give each desk different instructions, paid for each time.
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '', // an empty helper clears the list, so git finds no saved sign-in
    GIT_SSH_COMMAND: 'false',
    GH_CONFIG_DIR: noKeys,
  }
  for (const key of KEYS) delete env[key]
  // A stray API key would quietly bill per token instead of using the plan you are signed in with.
  if (env.OFFICE_USE_API_KEY !== '1') delete env.ANTHROPIC_API_KEY
  return env
}

export function createRunner({ root, home, config = {} }) {
  const totals = new Map() // session id -> tokens already counted, for work that is picked up again
  const noKeys = path.join(home, 'no-keys')
  const checks = checkRules(config)

  return async function run({ kind, title, helpers = false, model, effort, system, prompt, cwd = root, resume, maxTurns, officeTools = {}, inbox = new Inbox(), signal, onEvent }) {
    const rules = KINDS[kind]
    const abortController = new AbortController()
    const stop = () => {
      inbox.close()
      abortController.abort()
    }
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop()

    let live = emptyTokens()
    const translate = translator((event) => {
      if (event.type === 'tokens') live = event.tokens
      onEvent(event)
    })
    const names = Object.keys(officeTools)
    const extra = helpers ? ['Agent'] : []
    const ours = names.filter((n) => !officeTools[n].off).map((n) => `mcp__office__${n}`)
    const own = [...rules.tools, ...extra, ...ours]
    const stream = query({
      prompt: inbox.messages(prompt),
      options: {
        cwd,
        model,
        effort,
        resume,
        title, // without one, Claude reads the whole assignment a second time just to name it
        maxTurns,
        abortController,
        env: childEnv(noKeys),
        systemPrompt: kind === 'talk' ? system : { type: 'preset', preset: 'claude_code', append: system, snapshot: true, excludeDynamicSections: true },
        // Personal plugins, hooks and servers stay out. The brief carries the repository's own rules.
        settingSources: [],
        strictMcpConfig: true,
        mcpServers: names.length ? { office: officeServer(officeTools) } : {},
        tools: kind === 'talk' ? [] : EVERY,
        allowedTools: [...rules.allowed, ...(kind === 'build' ? checks : []), ...extra, ...ours],
        hooks: { PreToolUse: [{ hooks: [onlyOwn(own)] }] },
        disallowedTools: NEVER,
        permissionMode: rules.mode,
        canUseTool: async () => ({ behavior: 'deny', message: 'That is not allowed here, and nobody is around to ask. Find another way. If there is none, finish what you can and say what is missing.' }),
      },
    })

    let last = null
    let sessionId = resume
    let text = ''
    try {
      for await (const message of stream) {
        sessionId = message.session_id ?? sessionId
        translate(message)
        if (message.type === 'result') {
          last = message
          if (message.subtype === 'success' && message.result) text = message.result
          inbox.close()
        }
      }
    } catch (error) {
      if (!last) return { ok: false, text, sessionId, tokens: live, error: plainError(error?.message ?? String(error)) }
    } finally {
      inbox.close()
      signal.removeEventListener('abort', stop)
    }

    if (!last) return { ok: false, text, sessionId, tokens: live, error: 'The work ended early.' }
    const total = tokensFrom(last.modelUsage)
    const tokens = resume ? minus(total, totals.get(resume) ?? minus(total, live)) : total
    totals.set(sessionId, total)
    const ok = finishedWell(last)
    return { ok, text, sessionId, tokens, error: ok ? null : plainError(last.result ?? last.errors?.join(' ') ?? last.subtype) }
  }
}

/**
 * Whether an agent got to the end of its work. Claude also marks a run as an error when one command was
 * refused because its safety check gave no answer. The agent went on without that command and finished, so
 * the work counts, and the checks and the review judge it as usual.
 */
export function finishedWell(result) {
  if (result.subtype !== 'success') return false
  if (!result.is_error) return true
  return result.terminal_reason === 'completed' && !result.api_error_status && (result.permission_denials ?? []).some((d) => d.auto_mode_unchecked)
}

export function plainError(raw) {
  if (/error_max_turns|maximum number of turns/i.test(raw)) return 'This took more steps than allowed.'
  if (/log ?in|authenticat|signed in|oauth|401/i.test(raw)) return 'Claude is not signed in on this computer. Open a terminal, run "claude", sign in, then try again.'
  if (/limit/i.test(raw)) return `Your Claude plan's limit was reached. ${raw}`
  return raw
}

const WINDOWS = { five_hour: '5-hour limit', seven_day: 'Weekly limit', seven_day_opus: 'Weekly Opus limit', seven_day_sonnet: 'Weekly Sonnet limit' }

export function planFrom(usage, at) {
  const limits = usage?.rate_limits
  if (!usage?.rate_limits_available || !limits) {
    return { available: false, windows: [], note: 'Claude did not report plan limits for this sign-in.', at }
  }
  const row = (name, w) => ({ name, percent: w.utilization_precise ?? w.utilization, resetsAt: w.resets_at ? Date.parse(w.resets_at) : null })
  const windows = Object.entries(WINDOWS).filter(([key]) => limits[key]?.utilization != null).map(([key, name]) => row(name, limits[key]))
  for (const w of limits.model_scoped ?? []) if (w.utilization != null) windows.push(row(`Weekly ${w.display_name} limit`, w))
  return { available: windows.length > 0, plan: usage.subscription_type, windows, at }
}

/** Opens a session without sending a message, so it uses no tokens, and asks it something. */
async function askClaude({ root, home }, ask) {
  let finish
  const quiet = new Promise((resolve) => (finish = resolve))
  const abortController = new AbortController()
  const stream = query({
    prompt: (async function* () {
      await quiet
    })(),
    options: { cwd: root, tools: [], settingSources: [], strictMcpConfig: true, persistSession: false, env: childEnv(path.join(home, 'no-keys')), abortController },
  })
  const timer = setTimeout(() => abortController.abort(), 45_000)
  try {
    return await ask(stream)
  } finally {
    clearTimeout(timer)
    finish()
    stream.close()
  }
}

/** Reads how full the plan's limits are. */
export const readPlan = (place) =>
  askClaude(place, async (stream) => {
    // The SDK marks this call as experimental. If it goes away, new work waits until the owner says to go on without it.
    const ask = stream.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET
    if (!ask) return { available: false, windows: [], note: 'This version of Claude does not report plan limits.', at: Date.now() }
    return planFrom(await ask.call(stream, { skipBehaviors: true }), Date.now())
  })

/** Whether Claude is signed in here. Throws when it isn't. */
export const readAccount = (place) =>
  askClaude(place, async (stream) => {
    const info = await stream.accountInfo()
    const source = [info.tokenSource, info.apiKeySource].find((s) => s && s !== 'none')
    if (!info.email && !info.subscriptionType && !source) throw new Error('Not signed in')
    return info.subscriptionType ? `Signed in, ${info.subscriptionType}` : 'Signed in'
  })
