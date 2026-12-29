import { useEffect, useMemo, useState } from 'react'
import * as G from '../lib/gps'
import * as R from '../lib/loadReport'

// Relatório de carga para partilhar (dia ou semana): pré-visualização editável, copiar texto, copiar/partilhar/descarregar PNG.
export default function LoadReport({ sessions, est }: { sessions: G.TeamSession[]; est: G.Estimate[] }) {
  const [kind, setKind] = useState<'day' | 'week'>('day')
  const days = useMemo(() => [...new Set(sessions.map((s) => s.session_date))].sort().reverse(), [sessions])
  const weeks = useMemo(() => [...new Set(days.map(G.mondayOf))], [days])
  const [day, setDay] = useState(days[0])
  const [week, setWeek] = useState(weeks[0])
  const [games, setGames] = useState<R.GameEvent[] | null>(null)
  const [lines, setLines] = useState<R.ReportLine[]>([])
  const [closing, setClosing] = useState('')
  const [png, setPng] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    const from = days[days.length - 1], to = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10)
    R.loadGames(from, to).then(setGames).catch(() => setGames([]))
  }, [days])

  const report = useMemo(() => {
    if (!games) return null
    return kind === 'day' ? R.dayReport(sessions, day, games) : R.weekReport(sessions, est, week, games)
  }, [kind, day, week, games, sessions, est])

  useEffect(() => {
    if (!report) return
    setLines(report.lines)
    setClosing(report.closing)
    setMsg(null)
  }, [report])

  const current = report ? { ...report, lines } : null

  useEffect(() => {
    if (!current) return
    let url = ''
    const t = setTimeout(() => R.reportPng(current, closing).then((b) => { url = URL.createObjectURL(b); setPng(url) }), 150)
    return () => { clearTimeout(t); if (url) URL.revokeObjectURL(url) }
  }, [current && JSON.stringify(current), closing])

  if (!current) return <p className="muted">A carregar…</p>

  const name = `carga-${kind === 'day' ? day : `semana-${week}`}.png`
  async function copyText() {
    await navigator.clipboard.writeText(R.reportText(current!, closing))
    setMsg('Texto copiado: cola no WhatsApp.')
  }
  async function blob() { return R.reportPng(current!, closing) }
  async function copyImage() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': await blob() })])
      setMsg('Imagem copiada: cola no WhatsApp.')
    } catch { setMsg('Este browser não deixa copiar imagens: usa Descarregar.') }
  }
  async function share() {
    const file = new File([await blob()], name, { type: 'image/png' })
    try { await navigator.share({ files: [file] }) } catch { /* cancelado */ }
  }
  async function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(await blob())
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })
  const label = (d: string) => {
    const ss = sessions.filter((s) => s.session_date === d)
    const g = ss.find((s) => s.kind === 'game')
    return `${R.dm(d)} · ${g ? `jogo vs ${g.opponent ?? g.activity}` : [...new Set(ss.map((s) => s.md ?? 'treino'))].join(', ')}`
  }

  return (
    <div className="load-report">
      <div className="row filters">
        <div className="seg" role="tablist">
          <button className={kind === 'day' ? 'active' : ''} onClick={() => setKind('day')}>Dia</button>
          <button className={kind === 'week' ? 'active' : ''} onClick={() => setKind('week')}>Semana</button>
        </div>
        {kind === 'day' ? (
          <select value={day} onChange={(e) => setDay(e.target.value)}>{days.map((d) => <option key={d} value={d}>{label(d)}</option>)}</select>
        ) : (
          <select value={week} onChange={(e) => setWeek(e.target.value)}>
            {weeks.map((w) => <option key={w} value={w}>Semana de {R.dm(w)}</option>)}
          </select>
        )}
      </div>

      <div className="report-grid">
        <article className="card report-edit">
          <h4>{current.headline}</h4>
          <p className="muted small">{current.facts}</p>
          <h4>{current.section}</h4>
          {lines.length ? lines.map((l) => (
            <label key={l.id} className="inline report-line">
              <input type="checkbox" checked={l.on} onChange={(e) => setLines(lines.map((x) => (x.id === l.id ? { ...x, on: e.target.checked } : x)))} />
              <span>{l.text}</span>
            </label>
          )) : <p className="muted small">{current.empty}</p>}
          <h4>Frase final</h4>
          <textarea rows={2} value={closing} onChange={(e) => setClosing(e.target.value)} placeholder="(opcional)" />
          <p className="muted small">Só entram dados de GPS e de carga. Liga ou desliga linhas; a frase final é tua.</p>
          <div className="row">
            <button onClick={copyText}>Copiar texto</button>
            <button onClick={copyImage}>Copiar imagem</button>
            {canShare && <button onClick={share}>Partilhar</button>}
            <button onClick={download}>Descarregar</button>
          </div>
          {msg && <p className="small">{msg}</p>}
        </article>
        <div className="report-preview">{png ? <img src={png} alt={`Relatório: ${current.title}. ${current.headline}`} /> : <p className="muted">A gerar…</p>}</div>
      </div>
    </div>
  )
}
