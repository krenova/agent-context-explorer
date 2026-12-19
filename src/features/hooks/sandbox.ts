// Runs code hooks in public/hook-sandbox.html: a sandboxed iframe (no access to the app, its storage or
// the API key) whose own policy forbids network access. The iframe runs each hook in a fresh worker
// and stops it after the time limit, so a hook that loops forever cannot freeze the app.
import type { HookInput } from '../../engine/agents/rules'

const TIMEOUT_MS = 1000

let frame: HTMLIFrameElement | null = null
let ready: Promise<void> | null = null
const waiting = new Map<string, { ok: (v: unknown) => void; fail: (e: Error) => void; timer: number }>()
let counter = 0

function boot(): Promise<void> {
  if (ready) return ready
  ready = new Promise<void>((resolve, reject) => {
    const f = document.createElement('iframe')
    f.setAttribute('sandbox', 'allow-scripts')
    f.setAttribute('aria-hidden', 'true')
    f.title = 'Code hook sandbox'
    f.style.display = 'none'
    f.src = `${import.meta.env.BASE_URL}hook-sandbox.html`
    const giveUp = window.setTimeout(() => { ready = null; reject(new Error('the sandbox did not start')) }, 5000)
    window.addEventListener('message', (e) => {
      if (!frame || e.source !== frame.contentWindow) return
      const d = e.data as { ready?: boolean; id?: string; value?: unknown; error?: string }
      if (d?.ready) { window.clearTimeout(giveUp); resolve(); return }
      const w = d?.id ? waiting.get(d.id) : undefined
      if (!w) return
      waiting.delete(d.id as string)
      window.clearTimeout(w.timer)
      if (d.error) w.fail(new Error(d.error)); else w.ok(d.value)
    })
    frame = f
    document.body.append(f)
  })
  return ready
}

/** Runs the body of a function `(input) => …` in the sandbox and returns what it returned. */
export async function runInSandbox(code: string, input: HookInput, timeoutMs = TIMEOUT_MS): Promise<unknown> {
  await boot()
  const id = `h${++counter}`
  return new Promise((ok, fail) => {
    // A backstop in case the sandbox itself stops answering.
    const timer = window.setTimeout(() => { waiting.delete(id); fail(new Error('the sandbox did not answer')) }, timeoutMs + 2000)
    waiting.set(id, { ok, fail, timer })
    frame?.contentWindow?.postMessage({ id, code, input: JSON.parse(JSON.stringify(input)), timeoutMs }, '*')
  })
}
