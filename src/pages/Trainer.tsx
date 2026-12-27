import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'

// Agente de treino (função training-agent, migration 059): conversas guardadas sobre exercícios, sessões e planos.
type Conv = { id: string; title: string; updated_at: string }
type Msg = { id: string; role: 'user' | 'assistant'; content: string; tools: string[]; status: 'working' | 'done' | 'error'; created_at: string; usage?: { cost_usd?: number } | null }

const EXAMPLES = [
  'Tenho 30 min de individual com o Gameiro amanhã. O que tenho registado sobre ele e o que trabalhamos?',
  'Que dificuldades técnico-táticas da equipa registei nas últimas semanas? Propõe um bloco de treino para a pior.',
  'Prepara uma sessão de 20 min de tiro para os exteriores, tendo em conta a carga desta semana.',
]

// Markdown simples (títulos, listas, negrito, itálico, links http) sem HTML injetado
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)]*[^\s).,;:!?])/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const url = m[4] ?? m[5]
    out.push(m[1] ? <strong key={m.index}>{m[1]}</strong>
      : m[2] ? <em key={m.index}>{m[2]}</em>
      : <a key={m.index} href={url} target="_blank" rel="noopener noreferrer">{m[3] ?? url}</a>)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: string[] = []
  const flush = () => {
    if (list.length) blocks.push(<ul key={`l${blocks.length}`}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>)
    list = []
  }
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/)
    if (li) { list.push(li[1]); continue }
    flush()
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) blocks.push(<div key={blocks.length} className={`md-h md-h${h[1].length}`}>{inline(h[2])}</div>)
    else if (/^---+$/.test(line)) blocks.push(<hr key={blocks.length} />)
    else if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>)
  }
  flush()
  return <div className="md">{blocks}</div>
}

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function Trainer() {
  const [convs, setConvs] = useState<Conv[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  const loadConvs = useCallback(async () => {
    const { data, error } = await supabase.from('agent_conversations').select('id, title, updated_at').order('updated_at', { ascending: false }).limit(40)
    if (error) setError(error.message.includes('agent_conversations') ? 'Falta correr a migração 059 no Supabase.' : error.message)
    else setConvs(data ?? [])
  }, [])

  const loadMsgs = useCallback(async (id: string) => {
    const { data, error } = await supabase.from('agent_messages').select('id, role, content, tools, status, created_at, usage').eq('conversation_id', id).order('created_at')
    if (error) setError(error.message)
    else setMsgs((data ?? []) as Msg[])
  }, [])

  useEffect(() => { loadConvs() }, [loadConvs])
  useEffect(() => { if (current) loadMsgs(current); else setMsgs([]) }, [current, loadMsgs])

  // Enquanto o agente trabalha, lê a mensagem de 2 em 2 s
  const working = msgs.some((m) => m.status === 'working')
  useEffect(() => {
    if (!working || !current) return
    const t = setInterval(() => loadMsgs(current), 2000)
    return () => clearInterval(t)
  }, [working, current, loadMsgs])

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.length, working])

  async function send(message: string) {
    const m = message.trim()
    if (!m || sending || working) return
    setSending(true)
    setError(null)
    const { data, error } = await supabase.functions.invoke('training-agent', { body: { conversation_id: current, message: m } })
    setSending(false)
    if (error || !data?.conversation_id) {
      setError(`Não consegui falar com o agente${error ? `: ${error.message}` : ''}. A função training-agent está publicada?`)
      return
    }
    setText('')
    if (data.conversation_id !== current) setCurrent(data.conversation_id)
    else loadMsgs(data.conversation_id)
    loadConvs()
  }

  async function remove(id: string) {
    if (!confirm('Apagar esta conversa? Não dá para recuperar.')) return
    await supabase.from('agent_conversations').delete().eq('id', id)
    if (current === id) setCurrent(null)
    loadConvs()
  }

  // Uma mensagem "a trabalhar" há mais de 4 min já não vai acabar (a função tem limite de tempo)
  const stale = (m: Msg) => m.status === 'working' && Date.now() - new Date(m.created_at).getTime() > 240_000

  return (
    <section className="trainer">
      <div className="row trainer-head">
        <select value={current ?? ''} onChange={(e) => setCurrent(e.target.value || null)}>
          <option value="">+ Nova conversa</option>
          {convs.map((c) => <option key={c.id} value={c.id}>{c.title} · {fmt(c.updated_at)}</option>)}
        </select>
        {current && <button className="ghost" onClick={() => remove(current)} title="Apagar conversa">🗑️</button>}
      </div>

      {error && <p className="error">{error}</p>}

      {!current && (
        <div className="card">
          <p><strong>Agente de treino</strong> — exercícios, sessões, planeamento e planos.</p>
          <p className="muted">Consulta os teus registos (dificuldades de jogadores e da equipa, aprendizagens, ideias), as bibliotecas de basket e ginásio, os planos em vigor, o calendário, a carga GPS, a estatística, a tua bibliografia (pasta "05. Bibliografia" do Obsidian) e, quando pedires, a internet. As conversas ficam guardadas.</p>
          <div className="trainer-examples">
            {EXAMPLES.map((e) => <button key={e} className="ghost" onClick={() => send(e)} disabled={sending}>{e}</button>)}
          </div>
        </div>
      )}

      <div className="trainer-msgs">
        {msgs.map((m) => (
          <div key={m.id} className={`bubble ${m.role}${m.status === 'error' ? ' err' : ''}`}>
            {m.role === 'assistant' && m.tools?.length > 0 && (
              <details className="tools" open={m.status === 'working'}>
                <summary>{m.status === 'working' ? '🔎 A consultar…' : `🔎 Consultou ${m.tools.length}${m.usage?.cost_usd != null ? ` · ≈ ${m.usage.cost_usd.toFixed(2).replace('.', ',')} $` : ''}`}</summary>
                {m.tools.map((t, i) => <Fragment key={i}><span className="chip">{t}</span> </Fragment>)}
              </details>
            )}
            {m.status === 'working'
              ? <p className="muted">{stale(m) ? '⚠️ Demorou demasiado e não terminou. Tenta um pedido mais concreto.' : 'A pensar…'}</p>
              : m.role === 'assistant' ? <Markdown text={m.content} /> : <p className="user-text">{m.content}</p>}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form className="trainer-input" onSubmit={(e) => { e.preventDefault(); send(text) }}>
        <textarea
          value={text}
          rows={3}
          placeholder={current ? 'Continua: "muda o bloco 2", "agora para 8 jogadores", "guarda esta ideia"…' : 'Pede uma sessão, um exercício ou um plano…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(text) } }}
        />
        <button className="primary" disabled={!text.trim() || sending || working}>{sending ? 'A enviar…' : 'Enviar'}</button>
      </form>
    </section>
  )
}
