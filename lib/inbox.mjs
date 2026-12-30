// Messages for an agent at work. Colleagues can add to it while the agent is busy.

const userMessage = (text) => ({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, priority: 'next' })

export class Inbox {
  #waiting = []
  #wake = null
  closed = false

  /** False when the agent has already finished. */
  push(text) {
    if (this.closed) return false
    this.#waiting.push(text)
    this.#wake?.()
    return true
  }

  close() {
    this.closed = true
    this.#wake?.()
  }

  async *messages(first) {
    yield userMessage(first)
    while (!this.closed) {
      while (this.#waiting.length) yield userMessage(this.#waiting.shift())
      if (!this.closed) await new Promise((resolve) => (this.#wake = resolve))
    }
  }
}
