// Monitorização de um item (migration 042): reflexão qualitativa de X em X dias durante um período,
// e no fim uma síntese (escrita pelo fecho do dia) com a decisão: concluir · prolongar · ação · parar.
import { useState } from 'react'
import * as A from '../lib/actions'
import { fmtDate, localDay } from '../lib/format'
import { dayDiff, monitorDay } from '../lib/monitor'
import type { InboxItem } from '../lib/types'

const PERIODS = [
  { v: '7', l: '1 semana' },
  { v: '14', l: '2 semanas' },
  { v: '28', l: '4 semanas' },
  { v: 'date', l: 'Até uma data…' },
]
const EVERY = [
  { v: '1', l: 'Todos os dias' },
  { v: '2', l: 'De 2 em 2 dias' },
  { v: '7', l: '1 vez por semana' },
]


const everyLabel = (n: number) => (n === 1 ? 'todos os dias' : n === 7 ? '1 vez por semana' : `de ${n} em ${n} dias`)

// Texto da síntese (vem no formato do WhatsApp: *negrito*)
function Rich({ text }: { text: string }) {
  return (
    <div className="monitor-synth">
      {text.split(/(\*[^*\n]+\*)/g).map((p, i) => (p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <b key={i}>{p.slice(1, -1)}</b> : p))}
    </div>
  )
}

// Formulário para começar: período, frequência e pergunta-guia (opcional)
export function MonitorStart({ itemId, busy, act, onCancel }: {
  itemId: string; busy: boolean; act: (fn: () => Promise<unknown>) => void; onCancel: () => void
}) {
  const [period, setPeriod] = useState('14')
  const [until, setUntil] = useState(localDay(13))
  const [every, setEvery] = useState('1')
  const [question, setQuestion] = useState('')
  // Depois das 21:30 o fecho de hoje já passou: a primeira reflexão (e o 1.º dia) é amanhã
  const [late] = useState(() => {
    const d = new Date()
    return d.getHours() * 60 + d.getMinutes() >= 21 * 60 + 30
  })
  const days = period === 'date' ? dayDiff(localDay(late ? 1 : 0), until) + 1 : Number(period)

  return (
    <div className="links stack monitor-start">
      <span className="links-label">🔍 Monitorizar: refletir sobre este registo durante um período</span>
      <div className="row">
        <select value={period} onChange={(e) => setPeriod(e.target.value)}>
          {PERIODS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
        </select>
        {period === 'date' && <input type="date" value={until} min={localDay(late ? 1 : 0)} onChange={(e) => setUntil(e.target.value)} />}
        <select value={every} onChange={(e) => setEvery(e.target.value)}>
          {EVERY.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
        </select>
      </div>
      <label>
        Pergunta-guia (opcional): o que queres perceber?
        <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ex: Como reage o Aaron quando sai do cinco inicial?" />
      </label>
      <p className="small muted">
        Primeira reflexão no fecho de {late ? 'amanhã' : 'hoje'} (21:30) · {days >= 1 ? `${days} ${days === 1 ? 'dia' : 'dias'}` : 'escolhe uma data futura'} · no fim recebes uma síntese.
      </p>
      <div className="row">
        <button className="primary" disabled={busy || days < 1} onClick={() => act(() => A.startMonitor(itemId, days, Number(every), question))}>
          Começar
        </button>
        <button className="ghost" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  )
}

// Na revisão: reflexão de hoje (fase ativa) ou síntese e decisão (fim do período)
export function MonitorPanel({ item, busy, act }: {
  item: InboxItem; busy: boolean; act: (fn: () => Promise<unknown>) => void
}) {
  const m = item.monitor!
  const [note, setNote] = useState('')
  const [extend, setExtend] = useState('14')
  const [action, setAction] = useState(m.synthesis?.action ?? '')
  const [showAction, setShowAction] = useState(false)
  const reflections = (item.item_updates ?? [])
    .filter((u) => u.trend === 'reflection')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const ending = m.phase === 'synthesis'

  return (
    <>
      <div className="links">
        <span className="links-label">
          🔍 Em monitorização · {ending ? 'período terminado' : `dia ${monitorDay(m)} de ${m.days}`} · {everyLabel(m.every)} · até {fmtDate(m.until)}
        </span>
        {m.question && <div className="small"><b>❓ {m.question}</b></div>}
      </div>

      {ending && (
        <div className="links">
          <span className="links-label">🧩 Síntese</span>
          {m.synthesis ? (
            <>
              <Rich text={m.synthesis.text} />
              {m.synthesis.action && <p className="small">👉 Próximo passo sugerido: <b>{m.synthesis.action}</b></p>}
            </>
          ) : (
            <p className="small muted">A síntese chega no próximo fecho do dia (21:30). Podes decidir já, se quiseres.</p>
          )}
        </div>
      )}

      <label>
        {ending ? 'Mais uma reflexão (opcional)' : 'Reflexão de hoje'}
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)}
          placeholder={m.question ? `Ex: o que notaste hoje sobre "${m.question}"` : 'O que notaste hoje? O que mudou? O que te surpreendeu?'} />
      </label>

      {showAction && (
        <div className="row" style={{ marginTop: 8 }}>
          <input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Título da ação (tarefa)" style={{ flex: 1 }} />
          <button className="primary" disabled={busy || !action.trim()} onClick={() => act(() => A.monitorFinish(item.id, 'action', undefined, action))}>
            Criar ação
          </button>
          <button className="ghost" onClick={() => setShowAction(false)}>Cancelar</button>
        </div>
      )}

      {!ending ? (
        <footer className="row actions">
          <button className="primary" disabled={busy || !note.trim()} onClick={() => act(() => A.monitorStep(item.id, note))}>
            💭 Guardar reflexão
          </button>
          <button disabled={busy} onClick={() => act(() => A.monitorStep(item.id, null))} title="Passa para a próxima data">Hoje não</button>
          <button className="ghost" disabled={busy} onClick={() => act(() => A.monitorFinish(item.id, 'stop'))}
            title="Volta à revisão normal; as reflexões ficam no histórico">
            Parar
          </button>
        </footer>
      ) : (
        <footer className="row actions">
          {note.trim() && (
            <button disabled={busy} onClick={() => act(() => A.monitorStep(item.id, note))}>💭 Guardar reflexão</button>
          )}
          <button className="primary" disabled={busy} onClick={() => act(() => A.monitorFinish(item.id, 'complete'))}
            title="A síntese e as reflexões ficam no histórico do registo">
            ✓ Concluir
          </button>
          <span className="row" style={{ gap: 4 }}>
            <select value={extend} onChange={(e) => setExtend(e.target.value)} disabled={busy}>
              <option value="7">+1 semana</option>
              <option value="14">+2 semanas</option>
              <option value="28">+4 semanas</option>
            </select>
            <button disabled={busy} onClick={() => act(() => A.monitorFinish(item.id, 'extend', Number(extend)))}>🔁 Prolongar</button>
          </span>
          <button disabled={busy} onClick={() => setShowAction(!showAction)}>📝 Transformar em ação…</button>
          <button className="ghost" disabled={busy} onClick={() => act(() => A.monitorFinish(item.id, 'stop'))}>Parar</button>
        </footer>
      )}

      {reflections.length > 0 && (
        <div className="links">
          <span className="links-label">Reflexões ({reflections.length})</span>
          {reflections.map((r) => (
            <div key={r.id} className="small"><b>{fmtDate(r.created_at)}</b> · {r.content}</div>
          ))}
        </div>
      )}
    </>
  )
}
