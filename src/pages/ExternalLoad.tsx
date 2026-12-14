import { useEffect, useMemo, useState } from 'react'
import * as G from '../lib/gps'
import GpsProfile, { AlertList, ColorChip, ColorLegend } from '../components/GpsProfile'

// Carga externa (GPS Kinexon): equipa (estado e alertas de cada atleta), sessão (todos os atletas num treino)
// e atleta (perfil completo).
const fmtDay = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit' })
const fmtLong = new Intl.DateTimeFormat('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit' })
const dm = (d: string) => fmtDay.format(new Date(d + 'T12:00:00'))

type Athlete = { id: string; name: string; sessions: G.TeamSession[]; lastDay: string; r7: ReturnType<typeof G.rolling>; alerts: G.GpsAlert[] }

export default function ExternalLoad() {
  const [mode, setMode] = useState<'team' | 'session' | 'athlete'>('team')
  const [sessions, setSessions] = useState<G.TeamSession[] | null>(null)
  const [alerts, setAlerts] = useState<G.GpsAlert[]>([])
  const [est, setEst] = useState<G.Estimate[]>([])
  const [personId, setPersonId] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    G.loadAllGps().then((s) => (s ? setSessions(s) : setError('Ainda não há dados de GPS (migração 045 por correr?).')))
    G.loadAlerts().then(setAlerts)
    G.loadEstimates().then(setEst)
  }, [])

  const athletes = useMemo<Athlete[]>(() => {
    const by = new Map<string, G.TeamSession[]>()
    for (const s of sessions ?? []) by.set(s.person_id, [...(by.get(s.person_id) ?? []), s])
    const sev = (a: Athlete) => (a.alerts.some((x) => x.level === 'red') ? 2 : a.alerts.length ? 1 : 0)
    return [...by.entries()]
      .map(([id, ss]) => {
        const lastDay = ss[ss.length - 1].session_date
        return { id, name: ss[0].person_name, sessions: ss, lastDay, r7: G.rolling(ss, lastDay, est.filter((e) => e.person_id === id)), alerts: alerts.filter((a) => a.person_id === id) }
      })
      .sort((a, b) => sev(b) - sev(a) || (b.r7.ratio ?? 0) - (a.r7.ratio ?? 0) || a.name.localeCompare(b.name))
  }, [sessions, alerts, est])

  function openAthlete(id: string) {
    setPersonId(id)
    setMode('athlete')
  }

  if (error) return <p className="muted">{error}</p>
  if (!sessions) return <p className="muted">A carregar…</p>
  if (!sessions.length) return <p className="muted">Ainda não há sessões de GPS. Põe os ficheiros do Kinexon na pasta Desktop\GPS.</p>

  return (
    <>
      <div className="seg" role="tablist">
        <button className={mode === 'team' ? 'active' : ''} onClick={() => setMode('team')}>Equipa</button>
        <button className={mode === 'session' ? 'active' : ''} onClick={() => setMode('session')}>Sessão</button>
        <button className={mode === 'athlete' ? 'active' : ''} onClick={() => setMode('athlete')}>Atleta</button>
      </div>
      {mode === 'team' && <Team athletes={athletes} onOpen={openAthlete} />}
      {mode === 'session' && <Session sessions={sessions} onOpen={openAthlete} />}
      {mode === 'athlete' && (
        <>
          <div className="row filters">
            <select value={personId} onChange={(e) => setPersonId(e.target.value)}>
              <option value="">Escolhe o atleta…</option>
              {[...athletes].sort((a, b) => a.name.localeCompare(b.name)).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          {personId && (
            <article className="card">
              <GpsProfile key={personId} personId={personId} open />
            </article>
          )}
        </>
      )}
    </>
  )
}

function Team({ athletes, onOpen }: { athletes: Athlete[]; onOpen: (id: string) => void }) {
  const all = athletes.flatMap((a) => a.alerts.map((x) => ({ ...x, message: `${a.name}: ${x.message}` })))
  return (
    <>
      <h3>Alertas</h3>
      {all.length ? <AlertList alerts={all} /> : <p className="muted small">Sem alertas na última sessão de cada atleta.</p>}
      <h3>Atletas</h3>
      <p className="muted small">
        Últimos 7 dias até à última sessão de cada atleta. Rácio = carga desses 7 dias ÷ média dos 4 blocos de 7 dias anteriores com 2 ou mais sessões (acima de 1,3
        é uma subida brusca). «est.» = jogos e treinos fora, sem GPS, com carga estimada. Toca num atleta para ver o perfil.
      </p>
      <div className="table-wrap">
        <table className="data gps-table load-team">
          <thead>
            <tr>
              <th>Atleta</th><th>Última</th><th className="num">Carga 7 d</th><th>Rácio</th><th className="num">Saltos 7 d</th>
              <th>Últimas 10 sessões</th><th>Alertas</th>
            </tr>
          </thead>
          <tbody>
            {athletes.map((a) => {
              const lvl = G.ratioLevel(a.r7.ratio, a.r7.incomplete)
              return (
                <tr key={a.id} className="clickable" onClick={() => onOpen(a.id)}>
                  <td><b>{a.name}</b></td>
                  <td>{dm(a.lastDay)}</td>
                  <td className="num">{G.fmtNum(a.r7.aal)}{a.r7.estimated > 0 && <span className="muted" title="Sessões sem GPS com carga estimada"> ({a.r7.estimated} est.)</span>}</td>
                  <td><span className={`lvl lvl-${lvl.cls}`}>{G.fmtNum(a.r7.ratio, 2)} · {lvl.label}</span></td>
                  <td className="num">{G.fmtNum(a.r7.jumps)}{a.r7.ratioJumps != null && <span className="muted"> ({G.fmtNum(a.r7.ratioJumps, 2)})</span>}</td>
                  <td>
                    <span className="qstrip">
                      {a.sessions.slice(-10).map((s) => (
                        <span key={s.id} title={`${dm(s.session_date)} · ${s.kind === 'game' ? 'jogo' : s.md ?? s.activity}`}><ColorChip color={s.color} /></span>
                      ))}
                    </span>
                  </td>
                  <td>{a.alerts.length ? `${a.alerts.some((x) => x.level === 'red') ? '🔴' : '🟡'} ${a.alerts.length}` : '–'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ColorLegend />
    </>
  )
}

function Session({ sessions, onOpen }: { sessions: G.TeamSession[]; onOpen: (id: string) => void }) {
  const days = useMemo(() => [...new Set(sessions.map((s) => s.session_date))].sort().reverse(), [sessions])
  const [day, setDay] = useState(days[0])
  const rows = sessions.filter((s) => s.session_date === day).sort((a, b) => a.activity.localeCompare(b.activity) || (b.aal ?? 0) - (a.aal ?? 0))
  const groups = [...new Set(rows.map((s) => s.activity))]
  const allCols: { key: keyof G.GpsSession; label: string; dec?: number }[] = [
    { key: 'minutes', label: 'Min' },
    { key: 'distance', label: 'Dist. (m)' },
    { key: 'max_speed', label: 'V. máx', dec: 1 },
    { key: 'hsr', label: '> 18 km/h' },
    { key: 'jumps', label: 'Saltos' },
    { key: 'acc_hi', label: 'Acel. > 3' },
    { key: 'decelerations', label: 'Travagens' },
    { key: 'decels_hi', label: 'Trav. intensas' },
    { key: 'sprints_hi', label: 'Sprints intensos' },
    { key: 'aal', label: 'Carga' },
  ]
  // só as colunas com valores neste dia (a exportação e o print não têm as mesmas métricas)
  const cols = allCols.filter((c) => rows.some((r) => r[c.key] != null))
  return (
    <>
      <div className="row filters">
        <select value={day} onChange={(e) => setDay(e.target.value)}>
          {days.map((d) => {
            const ss = sessions.filter((s) => s.session_date === d)
            const g = ss.find((s) => s.kind === 'game')
            return (
              <option key={d} value={d}>
                {fmtLong.format(new Date(d + 'T12:00:00'))} · {g ? `jogo vs ${g.opponent ?? g.activity}` : [...new Set(ss.map((s) => s.md ?? s.activity))].join(', ')}
              </option>
            )
          })}
        </select>
      </div>
      {groups.map((act) => {
        const ss = rows.filter((s) => s.activity === act)
        return (
          <div key={act}>
            <h4>{ss[0].kind === 'game' ? `Jogo vs ${ss[0].opponent ?? act}` : `${act}${ss[0].md ? ` · ${ss[0].md}` : ''}`} · {ss.length} atleta{ss.length > 1 ? 's' : ''}</h4>
            <div className="table-wrap">
              <table className="data gps-table load-team">
                <thead>
                  <tr>
                    <th>Atleta</th><th>Cor</th><th className="num">Intens.</th>
                    {cols.map((c) => <th key={c.key} className="num">{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {ss.map((s) => (
                    <tr key={s.id} className="clickable" onClick={() => onOpen(s.person_id)}>
                      <td><b>{s.person_name}</b></td>
                      <td><ColorChip color={s.color} full /></td>
                      <td className="num">{s.intensity_pct != null ? `${G.fmtNum(s.intensity_pct)}%` : '–'}</td>
                      {cols.map((c) => <td key={c.key} className="num">{G.fmtNum(s[c.key] as number | null, c.dec)}</td>)}
                    </tr>
                  ))}
                  {ss.length > 1 && (
                    <tr className="muted">
                      <td>Média</td><td />
                      <td className="num">{G.fmtNum(G.avg(ss, 'intensity_pct'))}%</td>
                      {cols.map((c) => <td key={c.key} className="num">{G.fmtNum(G.avg(ss, c.key), c.dec)}</td>)}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )
      })}
      <p className="muted small">Intens. = % da intensidade média do próprio atleta em jogo, por minuto. A cor de cada atleta compara a sessão com os treinos dele na época.</p>
      <ColorLegend />
    </>
  )
}
