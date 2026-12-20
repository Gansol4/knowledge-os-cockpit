import { useEffect, useMemo, useRef, useState } from 'react'
import { shareElementAsImage } from '../lib/exportImage'
import Scouting from './Scouting'
import {
  TEAM_METRICS, PLAYER_METRICS, Z_LIMIT, deviation, goodZ, isFlag, fmt, n, loadOwnTeam, loadReportData,
  RANKS, compOf, roundLabel, topCut, trendOf, TREND_PLAYER_KEYS, type Dev, type Metric, type Trend, type Row, type GameInfo,
} from '../lib/stats'

import type { Lang } from '../lib/scoutText'
import { R as RT, teamLabel, playerLabel, playerLong, hintOf, diffText } from '../lib/reportText'

const LANG_KEY = 'report:lang'
type Data = Awaited<ReturnType<typeof loadReportData>>
const dateLabel = (d: string | null, locale: string) =>
  d ? new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d + 'T12:00:00')) : ''
// Seta = sentido do número (subiu/desceu face à média); cor = melhor ou pior para nós
const tone = (gz: number | null, better: string) => (better === 'none' || !gz ? 'muted' : gz > 0 ? 'up' : 'down')
const arrowOf = (d: Dev) => ((d.value ?? 0) >= (d.mean ?? 0) ? '▲' : '▼')

type TeamDev = { m: Metric; d: Dev; gz: number | null }
type TrendLine = { who: string | null; m: Metric; t: Trend }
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
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'pt'))
  const setLang = (l: Lang) => { setLangState(l); localStorage.setItem(LANG_KEY, l) }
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

  const report = useMemo(() => (data && own && gameId ? buildReport(data, own.id, gameId, lang) : null), [data, own, gameId, lang])

  async function shareImage() {
    if (!reportRef.current || !report) return
    setBusy(true)
    setMsg(null)
    try {
      setMsg(await shareElementAsImage(reportRef.current, `relatorio-${roundLabel(report.game).replace('/', '-')}-${report.opp.short_name || report.opp.name}${lang === 'en' ? '-en' : ''}.png`, report.title))
    } catch (e) {
      setMsg(`Não consegui gerar a imagem: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
    }
  }

  async function copySummary() {
    if (!data || !own || !gameId) return
    // O resumo para o WhatsApp sai sempre em inglês, qualquer que seja a língua do relatório
    await navigator.clipboard.writeText(buildReport(data, own.id, gameId, 'en').text)
    setMsg('Resumo em inglês copiado — cola no WhatsApp.')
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
        <div className="seg seg-small" role="group" aria-label="Língua do relatório">
          <button className={lang === 'pt' ? 'active' : ''} onClick={() => setLang('pt')} title="Relatório em português">PT</button>
          <button className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')} title="Relatório em inglês">EN</button>
        </div>
        <button className="primary" disabled={busy || !report} onClick={shareImage}>{busy ? 'A gerar…' : 'Partilhar imagem'}</button>
        <button disabled={!report} onClick={copySummary} title="Copia o resumo em inglês para colar no WhatsApp">Copiar resumo (EN)</button>
        <button className="ghost" onClick={() => window.print()}>PDF</button>
      </div>
      {msg && <p className="small muted no-print">{msg}</p>}
      {report && <Report r={report} innerRef={reportRef} />}
    </div>
  )
}

function buildReport(data: Data, ownId: string, gameId: string, lang: Lang) {
  const L = RT(lang)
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

  // Tendências: só jogos até à data deste (um relatório antigo sai como teria saído na altura). As 8 mais fortes.
  const upTo = (r: Row) => String(r.game_date ?? '') <= String(game.game_date ?? '')
  const byDate = (a: Row, b: Row) => String(a.game_date ?? '').localeCompare(String(b.game_date ?? ''))
  const teamSeries = data.teamRows.filter((r) => same(r) && upTo(r)).sort(byDate)
  const trends: TrendLine[] = [
    // pontos marcados/sofridos já estão no ORtg/DRtg, sem o efeito do ritmo
    ...TEAM_METRICS.filter((m) => m.key !== 'pts' && m.key !== 'opp_pts')
      .map((m) => ({ who: null, m, t: trendOf(teamSeries.map((r) => n(r[m.key])), m) })),
    ...players.flatMap((p) => {
      const rows = (byPlayer.get(p.id) ?? []).filter(upTo).sort(byDate)
      return PLAYER_METRICS.filter((m) => TREND_PLAYER_KEYS.includes(m.key))
        .map((m) => ({ who: p.name, m, t: trendOf(rows.map((r) => (m.key === 'ts_pct' && shots(r) < 5 ? null : n(r[m.key]))), m) }))
    }),
  ].filter((x): x is TrendLine => x.t != null).sort((a, b) => Math.abs(b.t.z) - Math.abs(a.t.z)).slice(0, 8)

  const seasonRows = data.season.filter(same)
  const season = seasonRows.find((s) => s.team_id === ownId)
  const teams = seasonRows.length
  const result = ourPts > oppPts ? L.win : ourPts < oppPts ? L.loss : L.draw
  const title = `${us.name} ${ourPts}–${oppPts} ${opp.name}`
  const flagged = team.filter((t) => t.d.z != null && Math.abs(t.d.z) >= Z_LIMIT)

  // Resumo copiado (sem cores no texto): 🟢 melhor, 🔴 pior, ⚪ só informativo
  const dot = (gz: number, better: string) => (better === 'none' ? '⚪' : gz >= 0 ? '🟢' : '🔴')
  const cmp = (d: Dev, m: Metric) => `${fmt(d.value, m, L.locale)} (${L.avg} ${fmt(d.mean, m, L.locale)})`
  const text = [
    `🏀 *${title}*`,
    `${comp.name} · ${game.round ? `${L.round}${game.round} · ` : ''}${dateLabel(game.game_date, L.locale)} · ${(home ? L.home : L.away).toLowerCase()} · ${result}`,
    '',
    flagged.length ? `*${L.tTeam}:*` : `*${L.tNone}*`,
    ...flagged.slice(0, 6).map((t) => {
      const x = diffText(t.m.key, t.d.value, t.d.mean, L.locale)
      return `${dot(t.gz ?? 0, t.m.better)} ${teamLabel(t.m, lang)}: ${cmp(t.d, t.m)}${x ? ` ${x.text}` : ''}`
    }),
    ...(playerFlags.length ? ['', `*${L.tInd}:*`] : []),
    ...playerFlags.slice(0, 6).map((x) => `${dot(goodZ(x.d.z!, x.m.better), x.m.better)} ${x.p.name}: ${playerLabel(x.m, lang)} ${cmp(x.d, x.m)}`),
    ...(trends.length ? ['', `*${L.trends}:*`] : []),
    ...trends.slice(0, 5).map((x) =>
      `${dot(goodZ(x.t.z, x.m.better), x.m.better)} ${x.who ? `${x.who}: ${playerLong(x.m, lang)}` : teamLabel(x.m, lang)} ${trendWord(x, lang)}, ${fmt(x.t.last, x.m, L.locale)} (${L.before} ${fmt(x.t.before, x.m, L.locale)})`),
    ...(season ? ['', L.tRanks(comp, L.ord(n(season.rk_netrtg)), L.ord(n(season.rk_ortg)), L.ord(n(season.rk_drtg)), teams)] : []),
  ].join('\n')

  return { lang, game, comp, home, us, opp, ourPts, oppPts, result, title, team, players, playerFlags, trends, season, teams, others: others.length, text }
}
const trendWord = (x: TrendLine, lang: Lang) => {
  const L = RT(lang)
  if (x.m.better === 'none') return x.t.z > 0 ? L.up3 : L.down3
  return goodZ(x.t.z, x.m.better) > 0 ? L.better3 : L.worse3
}
const shots = (r: Row) => (n(r.fg2a) ?? 0) + (n(r.fg3a) ?? 0) + (n(r.fta) ?? 0)

type R = NonNullable<ReturnType<typeof buildReport>>

function Report({ r, innerRef }: { r: R; innerRef: React.RefObject<HTMLDivElement | null> }) {
  const g: GameInfo = r.game
  const { lang } = r
  const L = RT(lang)
  return (
    <div className="report card" ref={innerRef} lang={lang}>
      <div className="rep-head">
        <div className="small muted">
          {r.comp.name}{g.round ? ` · ${L.round}${g.round}` : ''} · {dateLabel(g.game_date, L.locale)} · {r.home ? L.home : L.away}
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

      <h3 className="section-title">{L.devTitle}</h3>
      <p className="small muted rep-note">
        {L.devNote(r.others, r.comp)}
      </p>
      <div className="legend small">
        <span className="legend-item"><span className="swatch s1" /> {L.better}</span>
        <span className="legend-item"><span className="swatch s2" /> {L.worse}</span>
        <span className="legend-item"><span className="swatch neutral" /> {L.info}</span>
        <span className="legend-item"><span className="swatch calm" /> {L.calm}</span>
      </div>
      <DevChart rows={r.team} lang={lang} />

      {r.playerFlags.length > 0 && (
        <>
          <h3 className="section-title">{L.flags}</h3>
          <ul className="rep-flags">
            {r.playerFlags.map((x, i) => {
              const gz = goodZ(x.d.z!, x.m.better)
              return (
                <li key={i}>
                  <span className={gz >= 0 ? 'up' : 'down'}>{arrowOf(x.d)}</span> <b>{x.p.name}</b> — {playerLabel(x.m, lang)} {fmt(x.d.value, x.m, L.locale)}{' '}
                  <span className="muted">({L.avg} {fmt(x.d.mean, x.m, L.locale)} {L.inGames(x.d.games)})</span>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {r.trends.length > 0 && (
        <section className="rep-trends">
          <h3 className="section-title">{L.trends}</h3>
          {([[L.trendTeam, r.trends.filter((x) => !x.who)], [L.trendPlayers, r.trends.filter((x) => x.who)]] as const).map(([label, rows]) => rows.length > 0 && (
            <div key={label}>
              <h4>{label}</h4>
              <ul className="rep-flags">
                {rows.map((x) => (
                  <li key={`${x.who}-${x.m.key}`}>
                    <span className={tone(goodZ(x.t.z, x.m.better), x.m.better)}>{x.t.z > 0 ? '▲' : '▼'}</span>{' '}
                    {x.who ? <><b>{x.who}</b> — {playerLong(x.m, lang)}</> : <b>{teamLabel(x.m, lang)}</b>} {trendWord(x, lang)}: {fmt(x.t.last, x.m, L.locale)}{' '}
                    <span className="muted">({L.before} {fmt(x.t.before, x.m, L.locale)})</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="small muted">{L.trendNote}</p>
        </section>
      )}

      <h3 className="section-title">{L.players}</h3>
      <div className="table-wrap">
        <table className="data rep-players">
          <thead>
            <tr>
              <th>{L.player}</th>
              {PLAYER_METRICS.map((m) => <th key={m.key} className="num">{playerLabel(m, lang)}</th>)}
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
                      title={d.mean != null ? `${L.avg} ${fmt(d.mean, m, L.locale)} ${L.inGames(d.games)}` : L.few}>
                      {fmt(d.value, m, L.locale)}{flag && <span className={gz >= 0 ? 'up' : 'down'}> {arrowOf(d)}</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">{L.playersNote}</p>

      {r.season && (
        <>
          <h3 className="section-title">{L.season(r.comp, n(r.season.games) ?? 0)}</h3>
          <div className="rep-ranks">
            {RANKS.map((k) => (
              <div key={k.rk} className={`rep-rank${n(r.season![k.rk]) != null && n(r.season![k.rk])! <= topCut(r.teams) ? ' rk-top' : ''}`}>
                <span className="rk">{L.ord(n(r.season![k.rk]))}</span>
                <span className="small">{teamLabel(k, lang)}</span>
                <span className="small muted">{fmt(n(r.season![k.key]), k.m, L.locale)}</span>
              </div>
            ))}
          </div>
          <p className="small muted">{L.ranks(r.teams)}</p>
        </>
      )}
      <p className="small muted rep-foot">{L.source}: {r.comp.source} · Knowledge OS</p>
    </div>
  )
}

// Barras divergentes do desvio (z), orientadas para "melhor para nós" à direita. Faixa cinzenta = ±1,28.
function DevChart({ rows, lang }: { rows: TeamDev[]; lang: Lang }) {
  const L = RT(lang)
  const MAX = 3
  const pos = (z: number) => 50 + (Math.max(-MAX, Math.min(MAX, z)) / MAX) * 50
  return (
    <div className="dev">
      <div className="dev-row dev-axis small muted">
        <span />
        <span className="num">{L.game}</span>
        <span className="num">{L.mean}</span>
        <span className="num">{L.diff}</span>
        <span className="dev-scale"><span>{L.axisWorse}</span><span>{L.axisBetter}</span></span>
      </div>
      {rows.map(({ m, d, gz }) => {
        const flag = d.z != null && Math.abs(d.z) >= Z_LIMIT
        const shown = gz ?? 0
        const cls = m.better === 'none' ? 'neutral' : shown >= 0 ? 's1' : 's2'
        const left = Math.min(pos(0), pos(shown))
        const width = Math.abs(pos(shown) - pos(0))
        const label = teamLabel(m, lang), hint = hintOf(m, lang)
        const x = diffText(m.key, d.value, d.mean, L.locale)
        return (
          <div key={m.key} className={`dev-row${flag ? ' dev-flag' : ''}`}
            title={`${label}${hint ? ` (${hint})` : ''}: ${fmt(d.value, m, L.locale)} · ${L.avg} ${fmt(d.mean, m, L.locale)} · z ${d.z == null ? '–' : d.z.toFixed(2)}`}>
            <span className="dev-label">{label}</span>
            <span className="num">{fmt(d.value, m, L.locale)}</span>
            <span className="num muted">{fmt(d.mean, m, L.locale)}</span>
            <span className={`num dev-diff ${tone(gz, m.better)}`}>{x ? `${x.dir > 0 ? '▲' : x.dir < 0 ? '▼' : '='} ${x.text}` : '–'}</span>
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
