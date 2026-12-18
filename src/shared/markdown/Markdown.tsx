import 'katex/dist/katex.min.css'
import { memo, useEffect, useId, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'

/**
 * Models often write maths as \( … \) and \[ … \]; remark-math only knows $ … $ and $$ … $$.
 * Converts the first form to the second, leaving code blocks and inline code alone.
 */
export function normaliseMath(md: string): string {
  return md.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g).map((part, i) => {
    if (i % 2 === 1) return part
    return part
      .replace(/\\\[([\s\S]+?)\\\]/g, (_m, x: string) => `\n$$\n${x.trim()}\n$$\n`)
      .replace(/\\\(([\s\S]+?)\\\)/g, (_m, x: string) => `$${x.trim()}$`)
  }).join('')
}

function useDark() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const o = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => o.disconnect()
  }, [])
  return dark
}

let mermaidQueue: Promise<unknown> = Promise.resolve()
let diagramCount = 0

/** A mermaid diagram. The library is large, so it loads only when the first diagram appears. */
function Mermaid({ code, streaming }: { code: string; streaming: boolean }) {
  const base = `ace-mermaid-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const dark = useDark()
  const [svg, setSvg] = useState('')
  const [error, setError] = useState('')
  const [showCode, setShowCode] = useState(false)
  useEffect(() => {
    if (streaming) return
    let cancelled = false
    // mermaid keeps global settings, so diagrams are drawn one at a time.
    mermaidQueue = mermaidQueue.then(async () => {
      try {
        const { default: mermaid } = await import('mermaid')
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default', fontFamily: 'inherit' })
        const out = await mermaid.render(`${base}-${++diagramCount}`, code)
        if (!cancelled) { setSvg(out.svg); setError('') }
      } catch (e) {
        if (!cancelled) setError((e as Error).message?.split('\n')[0] || 'The diagram could not be drawn.')
      }
    })
    return () => { cancelled = true }
  }, [code, streaming, dark, base])

  if (streaming) return <pre className="md-pre"><code>{code}</code></pre>
  return (
    <figure className="md-mermaid">
      {error
        ? <div className="text-xs text-red-600 dark:text-red-400">Diagram error: {error}</div>
        // mermaid's strict mode sanitises the SVG (no scripts, no links that run code).
        : svg ? <div className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="text-xs text-zinc-500">Drawing diagram…</div>}
      <button type="button" className="mt-1 text-[11px] text-zinc-500 hover:underline" onClick={(e) => { e.stopPropagation(); setShowCode((s) => !s) }}>
        {showCode ? 'Hide' : 'Show'} mermaid source
      </button>
      {(showCode || error) && <pre className="md-pre"><code>{code}</code></pre>}
    </figure>
  )
}

function components(streaming: boolean): Components {
  return {
    a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{children}</a>,
    pre: ({ children }) => <>{children}</>,
    code: ({ className, children }) => {
      const lang = /language-([\w-]+)/.exec(className ?? '')?.[1]
      const text = String(children ?? '')
      const block = !!lang || text.includes('\n')
      if (!block) return <code className="md-code">{children}</code>
      if (lang === 'mermaid') return <Mermaid code={text.replace(/\n$/, '')} streaming={streaming} />
      return (
        <pre className="md-pre">
          {lang && <span className="md-lang">{lang}</span>}
          <code>{text.replace(/\n$/, '')}</code>
        </pre>
      )
    },
    table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
  }
}

/**
 * Renders a model's answer: GitHub-flavoured Markdown (tables, task lists), LaTeX maths with KaTeX
 * and mermaid diagrams. Raw HTML in the text is not rendered, so an answer cannot run code on the page.
 */
export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: 'ignore', trust: false }]]}
        components={components(streaming)}>
        {normaliseMath(text)}
      </ReactMarkdown>
    </div>
  )
})
