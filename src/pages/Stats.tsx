import { useEffect, useMemo, useRef, useState } from 'react'
import { shareElementAsImage } from '../lib/exportImage'
import Scouting from './Scouting'
import {
  TEAM_METRICS, PLAYER_METRICS, Z_LIMIT, deviation, goodZ, isFlag, fmt, n, loadOwnTeam, loadReportData,
  RANKS, compOf, roundLabel, topCut, type Dev, type Metric, type Row, type GameInfo,
} from '../lib/stats'

type Data = Awaited<ReturnType<typeof loadReportData>>
const fmtDate = new Intl.DateTimeFormat('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
const dateLabel = (d: string | null) => (d ? fmtDate.format(new Date(d + 'T12:00:00')) : '')

type TeamDev = { m: Metric; d: Dev; gz: number | null }
type PlayerLine = { id: string; name: string; starter: boolean; number: string; row: Row; devs: Record<string, Dev> }

// Estatística: relatório pós-jogo do Benfica ou scouting do adversário
export default function Stats() {
  const [mode, setMode] = useState<'post' | 'scout'>('post')
  return (
    <>
      <div className="seg no-print" role="tablist">
        <button className={mode === 'post' ? 'active' : ''} onClick={() => setMode('post')}>Pós-jogo</button>
        <button className={mode === 'scout' ? 'active' : ''} onClick={() => setMode('scout')}>Scouting</button>
      </div>
      {mode === 'post' ? <PostGame /> : <Scouting />}
    </>
  )
}

// Relatório pós-jogo: o que fugiu à média (coletivo e individual), posição na liga, exportar para WhatsApp
function PostGame() {
  const [own, setOwn] = useState<{ id: string; name: string } | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [gameId, setGameId] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const reportRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    ;(async () => {
      try {
        const team = await loadOwnTeam()
        if (!team) return setError('Ainda não há estatística importada da FPB.')
        setOwn(team)
        const d = await loadReportData(team.id)
        setData(d)
        setGameId(d.games[0]?.id ?? '')
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })()
  }, [])

  const report = useMemo(() => (data && own && gameId ? buildReport(data, own.id, gameId) : null), [data, own, gameId])

  async function shareImage() {
    if (!reportRef.current || !report) return
    setBusy(true)
    setMsg(null)
    try {
      setMsg(await shareElementAsImage(reportRef.current, `relatorio-${roundLabel(report.game).replace('/', '-')}-${report.opp.short_name || report.opp.name}.png`, report.title))
    } catch (e) {
      setMsg(`Não consegui gerar a imagem: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
    }
  }

  async function copySummary() {
    if (!report) return
    await navigator.clipboard.writeText(report.text)
    setMsg('Resumo copiado — cola no WhatsApp.')
  }

  if (error) return <p className="error">{error}</p>
  if (!data || !own) return <p className="muted">A carregar…</p>
  if (!data.games.length) return <p className="muted">Ainda não há jogos do {own.name} importados.</p>

  return (
    <div className="stats">
      <div className="row no-print stats-toolbar">
        <select value={gameId} onChange={(e) => setGameId(e.target.value)} aria-label="Jogo">
          {data.games.map((g) => (
            <option key={g.id} value={g.id}>
              {compOf(g.competition).short} {roundLabel(g)} · {g.home.short_name || g.home.name} {g.home_pts}–{g.away_pts} {g.away.short_name || g.away.name}
            </option>
          ))}
        </select>
        <button className="primary" disabled={busy || !report} onClick={shareImage}>{busy ? 'A gerar…' : 'Partilhar imagem'}</button>
        <button disabled={!report} onClick={copySummary}>Copiar resumo</button>
        <button className="ghost" onClick={() => window.print()}>PDF</button>
      </div>
      {msg && <p className="small muted no-print">{msg}</p>}
      {report && <Report r={report} innerRef={reportRef} />}
    </div>
  )
}

function buildReport(data: Data, ownId: string, gameId: string) {
  const game = data.games.find((g) => g.id === gameId)!
  const home = game.home.id === ownId
  const opp = home ? game.away : game.home
  const us = home ? game.home : game.away
  const ourPts = home ? game.home_pts : game.away_pts
  const oppPts = home ? game.away_pts : game.home_pts
  // Médias e posições só com jogos da mesma competição e época
  const same = (r: Row) => Number(r.competition) === game.competition && r.season === game.season
  const comp = compOf(game.competition)
  const cur = data.teamRows.find((r) => r.game_id === gameId)
  const others = data.teamRows.filter((r) => r.game_id !== gameId && same(r))

  const team: TeamDev[] = TEAM_METRICS.map((m) => {
    const d = deviation(n(cur?.[m.key]), others.map((r) => n(r[m.key])))
    return { m, d, gz: d.z == null ? null : goodZ(d.z, m.better) }
  }).sort((a, b) => Math.abs(b.d.z ?? 0) - Math.abs(a.d.z ?? 0))

  // Jogadores: este jogo contra os outros jogos do próprio jogador
  const byPlayer = new Map<string, Row[]>()
  for (const r of data.playerRows.filter(same)) {
    const k = String(r.player_id)
    byPlayer.set(k, [...(byPlayer.get(k) ?? []), r])
  }
  const players: PlayerLine[] = data.playerRows
    .filter((r) => r.game_id === gameId)
    .map((row) => {
      const id = String(row.player_id)
      const rest = (byPlayer.get(id) ?? []).filter((r) => r.game_id !== gameId)
      const devs: Record<string, Dev> = {}
      for (const m of PLAYER_METRICS) devs[m.key] = deviation(n(row[m.key]), rest.map((r) => n(r[m.key])))
      return { id, name: data.nick.get(id) ?? String(row.name), starter: Boolean(row.starter), number: String(row.number ?? ''), row, devs }
    })
    .sort((a, b) => (n(b.row.minutes) ?? 0) - (n(a.row.minutes) ?? 0))

  // Destaques individuais: maiores desvios (|z| ≥ 1,28) em métricas com "melhor/pior"
  const playerFlags = players.flatMap((p) =>
    PLAYER_METRICS.filter((m) => m.better !== 'none' && m.key !== 'val')
      .map((m) => ({ p, m, d: p.devs[m.key] }))
      .filter((x) => isFlag(x.d, x.m) && (x.m.key !== 'ts_pct' || shots(x.p.row) >= 5)),
  ).sort((a, b) => Math.abs(b.d.z!) - Math.abs(a.d.z!)).slice(0, 8)

  const seasonRows = data.season.filter(same)
  const season = seasonRows.find((s) => s.team_id === ownId)
  const teams = seasonRows.length
  const result = ourPts > oppPts ? 'Vitória' : ourPts < oppPts ? 'Derrota' : 'Empate'
  const title = `${us.name} ${ourPts}–${oppPts} ${opp.name}`
  const flagged = team.filter((t) => t.d.z != null && Math.abs(t.d.z) >= Z_LIMIT)

  const arrow = (gz: number | null, better: string) => (better === 'none' ? '•' : (gz ?? 0) >= 0 ? '▲' : '▼')
  const text = [
    `🏀 *${title}*`,
    `${comp.name} · ${game.round ? `J${game.round} · ` : ''}${dateLabel(game.game_date)} · ${home ? 'casa' : 'fora'} · ${result}`,
    '',
    flagged.length ? '*Fora da média (coletivo):*' : '*Sem desvios grandes no coletivo.*',
    ...flagged.slice(0, 6).map((t) => `${arrow(t.gz, t.m.better)} ${t.m.label}: ${fmt(t.d.value, t.m)} (média ${fmt(t.d.mean, t.m)})`),
    ...(playerFlags.length ? ['', '*Individual:*'] : []),
    ...playerFlags.slice(0, 6).map((x) => `${arrow(goodZ(x.d.z!, x.m.better), x.m.better)} ${x.p.name}: ${x.m.label} ${fmt(x.d.value, x.m)} (média ${fmt(x.d.mean, x.m)})`),
    ...(season ? ['', `*N${comp.inComp.slice(1)}:* net rating ${n(season.rk_netrtg)}.º, ataque ${n(season.rk_ortg)}.º, defesa ${n(season.rk_drtg)}.º (de ${teams})`] : []),
  ].join('\n')

  return { game, comp, home, us, opp, ourPts, oppPts, result, title, team, players, playerFlags, season, teams, others: others.length, text }
}
const shots = (r: Row) => (n(r.fg2a) ?? 0) + (n(r.fg3a) ?? 0) + (n(r.fta) ?? 0)

type R = NonNullable<ReturnType<typeof buildReport>>

function Report({ r, innerRef }: { r: R; innerRef: React.RefObject<HTMLDivElement | null> }) {
  const g: GameInfo = r.game
  return (
    <div className="report card" ref={innerRef}>
      <div className="rep-head">
        <div className="small muted">
          {r.comp.name}{g.round ? ` · J${g.round}` : ''} · {dateLabel(g.game_date)} · {r.home ? 'Casa' : 'Fora'}
        </div>
        <div className="rep-score">
          <span>{g.home.name}</span>
          <b>{g.home_pts}–{g.away_pts}</b>
          <span>{g.away.name}</span>
        </div>
        {g.periods?.length > 0 && (
          <div className="rep-periods small muted">
            {g.periods.map((p) => <span key={p.p}>{p.p} {p.home}–{p.away}</span>)}
          </div>
        )}
      </div>

      <h3 className="section-title">O que fugiu à média</h3>
      <p className="small muted rep-note">
        Este jogo comparado com os outros {r.others} jogos da época {r.comp.inComp}. Destaque quando o desvio acontece só em ~1 jogo em cada 5 (|z| ≥ 1,28).
      </p>
      <div className="legend small">
        <span className="legend-item"><span className="swatch s1" /> melhor que a média</span>
        <span className="legend-item"><span className="swatch s2" /> pior que a média</span>
        <span className="legend-item"><span className="swatch neutral" /> só informativo</span>
      </div>
      <DevChart rows={r.team} />

      {r.playerFlags.length > 0 && (
        <>
          <h3 className="section-title">Destaques individuais</h3>
          <ul className="rep-flags">
            {r.playerFlags.map((x, i) => {
              const gz = goodZ(x.d.z!, x.m.better)
              return (
                <li key={i}>
                  <span className={gz >= 0 ? 'up' : 'down'}>{gz >= 0 ? '▲' : '▼'}</span> <b>{x.p.name}</b> — {x.m.label} {fmt(x.d.value, x.m)}{' '}
                  <span className="muted">(média {fmt(x.d.mean, x.m)} em {x.d.games} jogos)</span>
                </li>
              )
            })}
          </ul>
        </>
      )}

      <h3 className="section-title">Jogadores</h3>
      <div className="table-wrap">
        <table className="data rep-players">
          <thead>
            <tr>
              <th>Jogador</th>
              {PLAYER_METRICS.map((m) => <th key={m.key} className="num">{m.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {r.players.map((p) => (
              <tr key={p.id}>
                <td>{p.number && <span className="muted">{p.number} </span>}{p.name}{p.starter ? ' *' : ''}</td>
                {PLAYER_METRICS.map((m) => {
                  const d = p.devs[m.key]
                  const flag = isFlag(d, m) && m.better !== 'none' && (m.key !== 'ts_pct' || shots(p.row) >= 5)
                  const gz = d.z == null ? 0 : goodZ(d.z, m.better)
                  return (
                    <td key={m.key} className={`num${flag ? (gz >= 0 ? ' up' : ' down') : ''}`}
                      title={d.mean != null ? `média ${fmt(d.mean, m)} em ${d.games} jogos` : 'sem jogos suficientes'}>
                      {fmt(d.value, m)}{flag ? (gz >= 0 ? ' ▲' : ' ▼') : ''}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">* titular · ▲/▼ = fora da média do próprio jogador (≥ 3 jogos para comparar)</p>

      {r.season && (
        <>
          <h3 className="section-title">N{r.comp.inComp.slice(1)} · época ({n(r.season.games)} jogos)</h3>
          <div className="rep-ranks">
            {RANKS.map((k) => (
              <div key={k.rk} className={`rep-rank${n(r.season![k.rk]) != null && n(r.season![k.rk])! <= topCut(r.teams) ? ' rk-top' : ''}`}>
                <span className="rk">{n(r.season![k.rk])}.º</span>
                <span className="small">{k.label}</span>
                <span className="small muted">{fmt(n(r.season![k.key]), k.m)}</span>
              </div>
            ))}
          </div>
          <p className="small muted">Posição entre {r.teams} equipas (1.º = melhor; na defesa, perdas e eFG% adversário, menos é melhor).</p>
        </>
      )}
      <p className="small muted rep-foot">Fonte: {r.comp.source} · Knowledge OS</p>
    </div>
  )
}

// Barras divergentes do desvio (z), orientadas para "melhor para nós" à direita. Faixa cinzenta = ±1,28.
function DevChart({ rows }: { rows: TeamDev[] }) {
  const MAX = 3
  const pos = (z: number) => 50 + (Math.max(-MAX, Math.min(MAX, z)) / MAX) * 50
  return (
    <div className="dev">
      <div className="dev-row dev-axis small muted">
        <span />
        <span className="num">Jogo</span>
        <span className="num">Média</span>
        <span className="dev-scale"><span>pior</span><span>melhor</span></span>
      </div>
      {rows.map(({ m, d, gz }) => {
        const flag = d.z != null && Math.abs(d.z) >= Z_LIMIT
        const shown = gz ?? 0
        const cls = m.better === 'none' ? 'neutral' : shown >= 0 ? 's1' : 's2'
        const left = Math.min(pos(0), pos(shown))
        const width = Math.abs(pos(shown) - pos(0))
        return (
          <div key={m.key} className={`dev-row${flag ? ' dev-flag' : ''}`}
            title={`${m.label}${m.hint ? ` (${m.hint})` : ''}: ${fmt(d.value, m)} · média ${fmt(d.mean, m)} · z ${d.z == null ? '–' : d.z.toFixed(2)}`}>
            <span className="dev-label">{m.label}</span>
            <span className="num">{fmt(d.value, m)}</span>
            <span className="num muted">{fmt(d.mean, m)}</span>
            <span className="dev-track">
              <span className="dev-band" style={{ left: `${pos(-Z_LIMIT)}%`, width: `${pos(Z_LIMIT) - pos(-Z_LIMIT)}%` }} />
              <span className="dev-zero" />
              {d.z != null && <span className={`dev-bar ${flag ? cls : 'calm'}`} style={{ left: `${left}%`, width: `${Math.max(width, 0.8)}%` }} />}
            </span>
          </div>
        )
      })}
    </div>
  )
}
