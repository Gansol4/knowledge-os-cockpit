import { useEffect, useMemo, useRef, useState } from 'react'
import * as G from '../lib/gps'

// Carga externa (GPS) na ficha do atleta: semana mais recente, carga e saltos por semana com as queixas no tempo,
// treino vs jogo, perfil por dia de jogo e última sessão comparada com a média dele.
const fmtDay = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit' })
const dm = (day: string) => fmtDay.format(new Date(day + 'T12:00:00'))

// Etiqueta da cor do treino (sempre com texto, nunca só a cor)
// Treino face ao mesmo dia do microciclo (MD-2 com MD-2…): volume e intensidade em % do típico; ±15% fica marcado
export function MdCompare({ s, long }: { s: G.GpsSession; long?: boolean }) {
  if (s.kind !== 'training' || s.md_vol_pct == null || s.md_int_pct == null) return <span className="muted">–</span>
  const off = (v: number) => (v >= 115 ? 'md-high' : v <= 85 ? 'md-low' : '')
  const ref = s.md_ref === 'own' ? `típico dele em ${s.md} (${s.md_ref_n} treinos)` : `típico da equipa em ${s.md} (${s.md_ref_n} dias)`
  return (
    <span className="md-compare" title={`Face ao ${ref}. Volume = distância e carga; intensidade = o mesmo por minuto.`}>
      <span className={off(s.md_vol_pct)}>{long ? 'volume ' : 'V '}{G.fmtNum(s.md_vol_pct)}%</span>
      {' · '}
      <span className={off(s.md_int_pct)}>{long ? 'intensidade ' : 'I '}{G.fmtNum(s.md_int_pct)}%</span>
      {s.md_ref === 'team' && <span className="muted"> (equipa)</span>}
    </span>
  )
}

export function ColorChip({ color, full }: { color: G.SessionColor | null; full?: boolean }) {
  if (!color) return <span className="qchip qchip-none" title="Sem classificação (sessão curta ou poucos treinos)">–</span>
  const c = G.COLORS[color]
  return (
    <span className={`qchip qchip-${color}`} title={`${c.label}: ${c.desc}`}>
      {full ? c.label : c.short}
    </span>
  )
}

export function ColorLegend() {
  return (
    <div className="legend small">
      {(Object.keys(G.COLORS) as G.SessionColor[]).map((k) => (
        <span key={k} className="legend-item"><ColorChip color={k} /><span>{G.COLORS[k].label}<span className="muted"> — {G.COLORS[k].desc}</span></span></span>
      ))}
    </div>
  )
}

export function AlertList({ alerts }: { alerts: G.GpsAlert[] }) {
  if (!alerts.length) return null
  return (
    <ul className="gps-alerts">
      {alerts.map((a) => (
        <li key={a.person_id + a.rule} className={`flag flag-${a.level}`}>
          <span className="flag-tag">{a.level === 'red' ? '🔴 Alerta' : '🟡 Atenção'}</span>
          <span>
            {a.message}
            {a.health && <span className="muted"> · ⚕️ {a.health}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

export default function GpsProfile({ personId, open }: { personId: string; open?: boolean }) {
  const [sessions, setSessions] = useState<G.GpsSession[] | null>(null)
  const [marks, setMarks] = useState<G.HealthMark[]>([])
  const [alerts, setAlerts] = useState<G.GpsAlert[]>([])
  const [est, setEst] = useState<G.Estimate[]>([])
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    setSessions(null)
    setEst([])
    G.loadEstimates(personId).then(setEst)
    G.loadGps(personId).then(setSessions)
    G.loadHealthMarks(personId).then(setMarks).catch(() => setMarks([]))
    G.loadAlerts(personId).then(setAlerts)
  }, [personId])

  // Depois de mudar os minutos de uma sessão: estimativas e alertas novos
  async function changeMinutes(e: G.Estimate, minutes: number | null) {
    const err = await G.saveMinutes(e, minutes)
    if (err) return err
    const [ne, na] = await Promise.all([G.loadEstimates(personId), G.loadAlerts(personId)])
    setEst(ne)
    setAlerts(na)
    return null
  }

  const weeks = useMemo(() => G.buildWeeks(sessions ?? [], marks, est), [sessions, marks, est])
  if (!sessions || sessions.length === 0) return null

  const lastDay = sessions[sessions.length - 1].session_date
  const r7 = G.rolling(sessions, lastDay, est)
  const lvl = G.ratioLevel(r7.ratio, r7.incomplete)
  const games = sessions.filter((s) => s.kind === 'game')
  const trainings = sessions.filter((s) => s.kind === 'training')
  const h = hover != null ? weeks[hover] : null

  return (
    <details className="links gps" open={open}>
      <summary>
        <span className="links-label">📡 Carga externa (GPS) · {sessions.length} sessões</span>{' '}
        <span className={`lvl lvl-${lvl.cls}`}>7 dias até {dm(lastDay)}: {lvl.label}{r7.ratio != null ? ` (${G.fmtNum(r7.ratio, 2)})` : ''}</span>
        {alerts.length > 0 && <span className={`lvl lvl-${alerts[0].level === 'red' ? 'very-high' : 'high'}`}>{alerts.length} alerta{alerts.length > 1 ? 's' : ''}</span>}
      </summary>

      <AlertList alerts={alerts} />
      <p className="muted small">
        Últimos 7 dias até {dm(lastDay)} (última sessão). O rácio compara a carga desses 7 dias com a média dos 4 blocos de 7 dias
        anteriores com 2 ou mais sessões (menos é tratado como falta de dados): acima de 1,3 é uma subida brusca, acima de 1,5 muito brusca.
        {r7.estimated > 0 && ` Inclui ${r7.estimated} ${r7.estimated === 1 ? 'sessão estimada' : 'sessões estimadas'} (fora, sem GPS).`}
        {r7.incomplete && ` Há ${r7.missing} sessões sem dados nestes 7 dias, por isso o rácio não é calculado.`}
      </p>
      <div className="tiles">
        <Tile label="Carga (AAL)" value={G.fmtNum(r7.aal)} note={ratioNote(r7.ratio)} />
        <Tile label="Saltos" value={G.fmtNum(r7.jumps)} note={ratioNote(r7.ratioJumps)} />
        <Tile label="Sessões" value={String(r7.sessions.length)} note={`${r7.games ? `${r7.games} jogo(s)` : 'sem jogos'}${r7.estimated ? ` · ${r7.estimated} est.` : ''}`} />
        <div className="tile">
          <span className="tile-label">Rácio de carga</span>
          <span className="tile-value">{G.fmtNum(r7.ratio, 2)}</span>
          <span className={`lvl lvl-${lvl.cls}`}>{lvl.label}</span>
        </div>
      </div>

      <RecentSessions sessions={sessions} />
      <NoGps est={est} onChange={changeMinutes} />

      <h4>Por semana (segunda a domingo)</h4>
      <div className="legend small">
        <span className="legend-item"><span className="swatch s1" /> Semana normal</span>
        <span className="legend-item"><span className="swatch warn" /> Subida brusca (rácio &gt; 1,3)</span>
        <span className="legend-item"><span className="swatch bad" /> Muito brusca (&gt; 1,5)</span>
        <span className="legend-item"><span className="swatch mark" /> Queixa registada</span>
      </div>
      <WeekBars title="Carga (AAL) por semana" weeks={weeks} value={(w) => w.aal} ratio={(w) => w.ratioAal} hover={hover} setHover={setHover} />
      <WeekBars title="Saltos por semana" weeks={weeks} value={(w) => w.jumps} ratio={(w) => w.ratioJumps} hover={hover} setHover={setHover} />
      <div className="tooltip small gps-tip">
        {h ? (
          <>
            <b>Semana de {dm(h.start)}</b>
            {h.sessions.length + h.estimated === 0 ? (
              <span className="muted"> · sem dados</span>
            ) : (
              <>
                {' '}· {h.sessions.length + h.estimated} sessões{h.estimated ? `, ${h.estimated} est.` : ''}{h.games ? ` (${h.games} jogo${h.games > 1 ? 's' : ''})` : ''} · carga {G.fmtNum(h.aal)}
                {h.ratioAal != null && ` (rácio ${G.fmtNum(h.ratioAal, 2)})`} · {G.fmtNum(h.jumps)} saltos
                {h.ratioJumps != null && ` (rácio ${G.fmtNum(h.ratioJumps, 2)})`} · {G.fmtNum(h.distance)} m · {G.fmtNum(h.hsr)} m &gt; 18 km/h
              </>
            )}
            {h.marks.map((m) => (
              <div key={m.id}>⚕️ {dm(m.day)} · {m.title}</div>
            ))}
          </>
        ) : (
          <span className="muted">Passa o rato ou o dedo por uma semana para ver o detalhe.</span>
        )}
      </div>

      <h4>Treino vs jogo (média por sessão)</h4>
      <div className="table-wrap">
        <table className="data gps-table">
          <thead>
            <tr><th /><th className="num">Treino ({trainings.length})</th><th className="num">Jogo ({games.length})</th></tr>
          </thead>
          <tbody>
            {G.METRICS.filter((m) => sessions.some((s) => s[m.key] != null)).map((m) => (
              <tr key={m.key}>
                <td>{m.label}</td>
                <td className="num">{G.fmtNum(G.avg(trainings, m.key), m.dec)}</td>
                <td className="num">{G.fmtNum(G.avg(games, m.key), m.dec)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <MdTable trainings={trainings} />
      <LastSession sessions={sessions} />
    </details>
  )
}

function ratioNote(r: number | null) {
  return r == null ? 'sem base de comparação' : `rácio ${G.fmtNum(r, 2)} · ${G.ratioLevel(r).label.toLowerCase()}`
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className="tile-value">{value}</span>
      <span className="muted small">{note}</span>
    </div>
  )
}

const W = 640
const H = 150
const M = { top: 14, right: 8, bottom: 22, left: 44 }

function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= v)!
}

function WeekBars(props: {
  title: string
  weeks: G.Week[]
  value: (w: G.Week) => number
  ratio: (w: G.Week) => number | null
  hover: number | null
  setHover: (i: number | null) => void
}) {
  const { title, weeks, value, ratio, hover, setHover } = props
  const ref = useRef<SVGSVGElement>(null)
  const n = weeks.length
  const iw = W - M.left - M.right
  const ih = H - M.top - M.bottom
  const band = iw / n
  const bw = Math.max(3, Math.min(28, band - 2))
  const max = niceMax(Math.max(...weeks.map(value)))
  const y = (v: number) => M.top + ih - (v / max) * ih
  const xc = (i: number) => M.left + band * i + band / 2
  const every = Math.max(1, Math.ceil(n / 6))

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const px = ((e.clientX - r.left) / r.width) * W
    setHover(Math.max(0, Math.min(n - 1, Math.floor((px - M.left) / band))))
  }

  return (
    <div className="chart">
      <div className="small chart-title">{title}</div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {[0, max / 2, max].map((v) => (
          <g key={v}>
            <line className="grid" x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} />
            <text className="axis" x={M.left - 6} y={y(v) + 4} textAnchor="end">{G.fmtNum(v)}</text>
          </g>
        ))}
        {hover != null && <rect className="hover-band" x={M.left + band * hover} y={M.top} width={band} height={ih} />}
        {weeks.map((w, i) => {
          const v = value(w)
          if (v <= 0) return null
          const top = y(v)
          const x0 = xc(i) - bw / 2
          const r = Math.min(4, bw / 2, M.top + ih - top)
          const d = `M${x0},${M.top + ih}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${M.top + ih}Z`
          return <path key={w.start} d={d} className={(ratio(w) ?? 0) > 1.5 ? 'bar bar-red' : (ratio(w) ?? 0) > 1.3 ? 'bar bar-high' : 'bar'} />
        })}
        {weeks.map((w, i) =>
          w.marks.length ? (
            <g key={'m' + w.start} className="mark">
              <line x1={xc(i)} x2={xc(i)} y1={M.top - 6} y2={M.top + ih} />
              <circle cx={xc(i)} cy={M.top - 6} r={4} />
            </g>
          ) : null,
        )}
        {weeks.map((w, i) =>
          i % every === 0 || i === n - 1 ? (
            <text key={'x' + w.start} className="axis" x={xc(i)} y={H - 6} textAnchor="middle">{dm(w.start)}</text>
          ) : null,
        )}
      </svg>
    </div>
  )
}

function MdTable({ trainings }: { trainings: G.GpsSession[] }) {
  const groups = new Map<string, G.GpsSession[]>()
  for (const s of trainings) {
    const k = s.md ?? ''
    groups.set(k, [...(groups.get(k) ?? []), s])
  }
  const rows = [...groups.entries()].sort((a, b) => G.mdOrder(a[0] || null) - G.mdOrder(b[0] || null))
  const cols: { key: keyof G.GpsSession; label: string }[] = [
    { key: 'minutes', label: 'Min' },
    { key: 'distance', label: 'Dist. (m)' },
    { key: 'hsr', label: '> 18 km/h' },
    { key: 'jumps', label: 'Saltos' },
    { key: 'aal', label: 'Carga' },
  ]
  return (
    <>
      <h4>Treinos por dia de jogo (média)</h4>
      <div className="table-wrap">
        <table className="data gps-table">
          <thead>
            <tr><th>Dia</th><th className="num">Sessões</th>{cols.map((c) => <th key={c.key} className="num">{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(([md, ss]) => (
              <tr key={md || 'none'}>
                <td>{md === 'MD' ? 'MD (treino no dia do jogo)' : md || 'Sem etiqueta (pré-época…)'}</td>
                <td className="num">{ss.length}</td>
                {cols.map((c) => <td key={c.key} className="num">{G.fmtNum(G.avg(ss, c.key))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function LastSession({ sessions }: { sessions: G.GpsSession[] }) {
  const last = sessions[sessions.length - 1]
  // Compara com as sessões do mesmo tipo; nos treinos, com o mesmo dia de jogo se houver pelo menos 3
  const same = sessions.filter((s) => s.kind === last.kind && s.id !== last.id)
  const sameMd = same.filter((s) => s.md === last.md)
  const base = last.kind === 'training' && last.md && sameMd.length >= 3 ? sameMd : same
  const baseLabel = base === sameMd ? `treinos ${last.md}` : last.kind === 'game' ? 'jogos' : 'treinos'
  return (
    <>
      <h4>
        Última sessão: {dm(last.session_date)} <ColorChip color={last.color} full />{' '}
        {last.intensity_pct != null && <span className="muted small">{G.fmtNum(last.intensity_pct)}% da intensidade de jogo · </span>}
        {last.md_vol_pct != null && <span className="small">face ao {last.md} típico: <MdCompare s={last} long /> · </span>}
        {last.kind === 'game' ? `jogo vs ${last.opponent ?? last.activity}` : `${last.activity}${last.md ? ` (${last.md})` : ''}`}
      </h4>
      <div className="table-wrap">
        <table className="data gps-table">
          <thead>
            <tr><th /><th className="num">Sessão</th><th className="num">Média ({baseLabel}, {base.length})</th><th className="num">Diferença</th></tr>
          </thead>
          <tbody>
            {G.METRICS.filter((m) => last[m.key] != null).map((m) => {
              const v = last[m.key] as number | null
              const a = G.avg(base, m.key)
              const d = v != null && a ? (v - a) / a : null
              const big = d != null && Math.abs(d) >= 0.25
              return (
                <tr key={m.key} className={big ? 'gps-big' : ''}>
                  <td>{m.label}</td>
                  <td className="num">{G.fmtNum(v, m.dec)}</td>
                  <td className="num">{G.fmtNum(a, m.dec)}</td>
                  <td className="num">{d == null ? '–' : `${d > 0 ? '▲ +' : d < 0 ? '▼ ' : ''}${G.fmtNum(d * 100)}%`}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">A negrito: diferenças de 25% ou mais face à média.</p>
    </>
  )
}

// Sessões sem GPS: carga estimada (jogos e treinos fora) e minutos que se podem corrigir
function NoGps({ est, onChange }: { est: G.Estimate[]; onChange: (e: G.Estimate, minutes: number | null) => Promise<string | null> }) {
  const [edit, setEdit] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!est.length) return null
  const key = (e: G.Estimate) => e.session_date + e.kind
  async function save(e: G.Estimate, minutes: number | null) {
    if (minutes != null && (!Number.isFinite(minutes) || minutes < 0)) return setError('Escreve um número de minutos.')
    const err = await onChange(e, minutes)
    setError(err)
    if (!err) setEdit(null)
  }
  return (
    <>
      <h4>Sessões sem GPS</h4>
      <p className="muted small">
        Jogos: carga média dele em jogo, ajustada aos minutos jogados. Treinos fora: um treino leve típico dele. Entram nos totais e nos rácios, sem cor. Quando
        chegam os dados reais, a estimativa desaparece. Toca nos minutos para os corrigir (0 = não jogou ou não treinou).
      </p>
      {error && <p className="error small">{error}</p>}
      <div className="table-wrap">
        <table className="data gps-table">
          <thead>
            <tr><th>Dia</th><th>Sessão</th><th className="num">Min</th><th className="num">Carga</th><th className="num">Saltos</th><th>Base</th></tr>
          </thead>
          <tbody>
            {est.slice(-10).reverse().map((e) => (
              <tr key={key(e)}>
                <td>{dm(e.session_date)}</td>
                <td>{e.kind === 'game' ? 'Jogo' : 'Treino'}{e.away ? ' fora' : ''}{e.kind === 'game' ? ` · ${e.label}` : ''}</td>
                <td className="num">
                  {edit === key(e) ? (
                    <form className="row" onSubmit={(ev) => { ev.preventDefault(); save(e, value.trim() ? Number(value.replace(',', '.')) : null) }}>
                      <input className="min-input" inputMode="decimal" autoFocus aria-label="Minutos" value={value} onChange={(ev) => setValue(ev.target.value)} />
                      <button type="submit">OK</button>
                    </form>
                  ) : (
                    <button className="linklike" onClick={() => { setEdit(key(e)); setValue(e.minutes != null ? String(Math.round(e.minutes)) : ''); setError(null) }}>
                      {e.minutes != null ? G.fmtNum(e.minutes) : 'indicar'}
                    </button>
                  )}
                </td>
                <td className="num">{e.aal != null ? `~${G.fmtNum(e.aal)}` : '–'}</td>
                <td className="num">{e.jumps != null ? `~${G.fmtNum(e.jumps)}` : '–'}</td>
                <td className="muted">{e.status === 'missing' ? `em falta: ${e.basis}` : e.basis}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

// Últimas sessões: fila de cores (20) e tabela (10)
function RecentSessions({ sessions }: { sessions: G.GpsSession[] }) {
  const last = sessions.slice(-20)
  const hasColors = sessions.some((s) => s.color && s.color !== 'game')
  return (
    <>
      <h4>Últimas sessões</h4>
      {hasColors ? (
        <div className="qstrip" aria-label="Cor das últimas 20 sessões">
          {last.map((s) => (
            <span key={s.id} title={`${dm(s.session_date)} · ${s.kind === 'game' ? 'jogo' : s.md ?? s.activity}`}>
              <ColorChip color={s.color} />
            </span>
          ))}
        </div>
      ) : (
        <p className="muted small">As cores dos treinos aparecem depois de correres a migração 046.</p>
      )}
      <div className="table-wrap">
        <table className="data gps-table">
          <thead>
            <tr><th>Dia</th><th>Sessão</th><th>Cor</th><th className="num">Min</th><th className="num">Intens.</th><th className="num" title="Face ao mesmo dia do microciclo: V = volume, I = intensidade, em % do típico">vs MD</th><th className="num">Carga</th><th className="num">Saltos</th><th className="num">&gt; 18 km/h</th></tr>
          </thead>
          <tbody>
            {sessions.slice(-10).reverse().map((s) => (
              <tr key={s.id}>
                <td>{dm(s.session_date)}</td>
                <td>{s.kind === 'game' ? `Jogo · ${s.opponent ?? s.activity}` : `${s.activity}${s.md ? ` · ${s.md}` : ''}`}</td>
                <td><ColorChip color={s.color} full /></td>
                <td className="num">{G.fmtNum(s.minutes)}</td>
                <td className="num">{s.intensity_pct != null ? `${G.fmtNum(s.intensity_pct)}%` : '–'}</td>
                <td className="num"><MdCompare s={s} /></td>
                <td className="num">{G.fmtNum(s.aal)}</td>
                <td className="num">{G.fmtNum(s.jumps)}</td>
                <td className="num">{G.fmtNum(s.hsr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Intens. = % da intensidade média do próprio atleta em jogo, por minuto. A cor compara o volume e a intensidade com os outros treinos dele na época.</p>
      <ColorLegend />
    </>
  )
}
