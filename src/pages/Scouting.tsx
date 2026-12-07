import { useEffect, useMemo, useRef, useState } from 'react'
import { shareElementAsImage } from '../lib/exportImage'
import UsVsThem from '../components/UsVsThem'
import { duels, rankOf } from '../lib/duels'
import {
  RANKS, n, loadTeams, loadNextLeagueGames, loadScoutData, type Team, type NextGame, type Row,
} from '../lib/stats'
import { T, statLabel, duelText, playerTags, type Lang } from '../lib/scoutText'

type Scout = Awaited<ReturnType<typeof loadScoutData>>
const pct = (m: number, a: number) => (a ? Math.round((100 * m) / a) : null)
const LANG_KEY = 'scout:lang'
// No perfil, assistências e perdas aparecem por jogo (como os roubos); a posição na liga é calculada sobre esse valor
const PER_GAME: Record<string, string> = { tov_pct: 'tov', ast_pct: 'ast', opp_tov_pct: 'opp_tov' }

// Médias de um conjunto de jogos (percentagens pelos totais)
function summary(rows: Row[]) {
  const t = (k: string) => rows.reduce((a, r) => a + (n(r[k]) ?? 0), 0)
  const g = rows.length || 1
  const fga = t('fg2a') + t('fg3a')
  return {
    games: rows.length, starts: rows.filter((r) => r.starter).length,
    min: t('minutes') / g, pts: t('pts') / g, trb: t('trb') / g, orb: t('orb') / g, ast: t('ast') / g, tov: t('tov') / g,
    stl: t('stl') / g, blk: t('blk') / g, pf: t('pf') / g, fd: t('fd') / g,
    fg2m: t('fg2m'), fg2a: t('fg2a'), fg3m: t('fg3m'), fg3a: t('fg3a'), ftm: t('ftm'), fta: t('fta'),
    fga_g: fga / g, fg3a_g: t('fg3a') / g, fta_g: t('fta') / g,
    ts: fga + t('fta') ? (100 * t('pts')) / (2 * (fga + 0.44 * t('fta'))) : null,
    usg: rows.length ? rows.reduce((a, r) => a + (n(r.usg_pct) ?? 0), 0) / rows.length : null,
    pm: t('plus_minus') / g,
  }
}

const noteKey = (teamId: string, who: string) => `scout:${teamId}:${who}`

// Scouting do adversário: equipa (perfil e posição na liga, últimos jogos, Benfica vs adversário) e ficha de cada jogador.
// O relatório (ecrã, imagem, PDF e resumo) sai em inglês ou português; os botões ficam em português.
export default function Scouting() {
  const [teams, setTeams] = useState<Team[]>([])
  const [next, setNext] = useState<NextGame[]>([])
  const [teamId, setTeamId] = useState('')
  const [loaded, setLoaded] = useState<{ teamId: string; data: Scout } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, string>>({}) // notas alteradas nesta visita (o resto vem do dispositivo)
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem(LANG_KEY) === 'pt' ? 'pt' : 'en'))
  const ref = useRef<HTMLDivElement>(null)
  const L = T(lang)
  const dec = (x: number | null, d = 1) => (x == null ? '–' : x.toLocaleString(L.locale, { minimumFractionDigits: d, maximumFractionDigits: d }))
  const fmtDay = new Intl.DateTimeFormat(L.locale, { weekday: 'short', day: '2-digit', month: '2-digit' })
  const fmtTime = new Intl.DateTimeFormat(L.locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })
  const fmtDayPt = new Intl.DateTimeFormat('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit' })

  function setLang(l: Lang) {
    setLangState(l)
    localStorage.setItem(LANG_KEY, l)
  }

  useEffect(() => {
    ;(async () => {
      try {
        const ts = await loadTeams()
        setTeams(ts)
        const ng = await loadNextLeagueGames(ts)
        setNext(ng)
        setTeamId(ng[0]?.teamId ?? ts.find((t) => !t.is_own)?.id ?? '')
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })()
  }, [])

  useEffect(() => {
    if (!teamId) return
    loadScoutData(teamId).then((data) => setLoaded({ teamId, data })).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [teamId])

  const team = teams.find((t) => t.id === teamId)
  const data = loaded?.teamId === teamId ? loaded.data : null
  const game = next.find((g) => g.teamId === teamId) ?? null

  const view = useMemo(() => {
    if (!data || !team) return null
    const season = data.season.find((s) => s.team_id === team.id) ?? null
    const games = [...data.teamRows].sort((a, b) => String(a.game_date).localeCompare(String(b.game_date)))
    const oppName = (gid: unknown) => {
      const g = data.games.find((x) => x.id === gid)
      if (!g) return '?'
      const home = g.home_team_id === team.id
      return (home ? '' : '@') + ((home ? g.away.short_name : g.home.short_name) || (home ? g.away.name : g.home.name))
    }
    const byPlayer = new Map<string, Row[]>()
    for (const r of data.playerRows) byPlayer.set(String(r.player_id), [...(byPlayer.get(String(r.player_id)) ?? []), r])
    const players = [...byPlayer.entries()]
      .filter(([id]) => data.current.has(id))
      .map(([id, rows]) => {
        const rs = [...rows].sort((a, b) => String(a.game_date).localeCompare(String(b.game_date)))
        const s = summary(rs)
        const last3 = rs.length >= 6 ? summary(rs.slice(-3)) : null
        return { id, name: String(rs[0].name), number: String(rs[rs.length - 1].number ?? ''), s, last3, tags: playerTags(s, last3, lang) }
      })
      .sort((a, b) => b.s.min - a.s.min)
    const profile = RANKS.map((k) => {
      const key = PER_GAME[k.key]
      if (!key) return { ...k, rank: n(season?.[k.rk]) }
      return { ...k, key, m: { ...k.m, key, unit: undefined }, rank: rankOf(data.season, team.id, { key, better: k.m.better }) }
    })
    const strengths = profile.filter((k) => k.m.better !== 'none' && (k.rank ?? 99) <= 3)
    const weaknesses = profile.filter((k) => k.m.better !== 'none' && (k.rank ?? 0) >= 10)
    // Jogos desta época entre as duas equipas
    const own = teams.find((t) => t.is_own) ?? null
    const h2h = own ? data.games.filter((g) => g.home_team_id === own.id || g.away_team_id === own.id).map((g) =>
      `${lang === 'en' ? 'R' : 'J'}${g.round ?? '?'} ${g.home.short_name || g.home.name} ${g.home_pts}–${g.away_pts} ${g.away.short_name || g.away.name}`) : []
    return { season, games, oppName, players, profile, strengths, weaknesses, teamsCount: data.season.length, own, h2h }
  }, [data, team, teams, lang])

  // Nota de equipa ("team") ou de um jogador: a desta visita ou a guardada no dispositivo
  const note = (who: string) => {
    if (!team) return ''
    const k = noteKey(team.id, who)
    return k in edits ? edits[k] : localStorage.getItem(k) ?? ''
  }

  function setNote(who: string, v: string) {
    if (!team) return
    setEdits((x) => ({ ...x, [noteKey(team.id, who)]: v }))
    localStorage.setItem(noteKey(team.id, who), v)
  }

  async function share() {
    if (!ref.current || !team) return
    setBusy(true)
    setMsg(null)
    try {
      setMsg(await shareElementAsImage(ref.current, `scouting-${team.short_name || team.name}-${lang}.png`, `Scouting ${team.name}`))
    } catch (e) {
      setMsg(`Não consegui gerar a imagem: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
    }
  }

  const rd = (lang === 'en' ? 'R' : 'J')
  const wl = (s: Row) => L.record(n(s.wins) ?? 0, (n(s.games) ?? 0) - (n(s.wins) ?? 0))

  // Linhas "Benfica vs adversário" do resumo: vantagens de cada lado (sem o bloco Geral)
  function usVsThemLines(): string[] {
    if (!view?.own || !team || !data) return []
    const rows = duels(data.season, view.own.id, team.id).flatMap((g) => g.rows.map((r) => ({ ...r, g: g.title })))
    const side = (e: string) => rows.filter((r) => r.edge === e && r.g !== 'Geral')
      .map((r) => `${duelText(r.label, lang)}${r.g.includes('nosso ataque') ? ` (${L.ourAttack})` : r.g.includes('ataque deles') ? ` (${L.ourDefence})` : ''}`)
    return [
      '', `*${view.own.name} ${L.vs} ${team.name}*`,
      ...(view.h2h.length ? [`${L.h2h}: ${view.h2h.join(' · ')}`] : []),
      ...(side('us').length ? [`◀ ${L.ourEdge}: ${side('us').join(', ')}`] : []),
      ...(side('them').length ? [`▶ ${L.theirEdge}: ${side('them').join(', ')}`] : []),
    ]
  }

  async function copyText() {
    if (!view || !team) return
    const s = view.season
    const rk = (k: string) => L.ord(n(s?.[k]) ?? 0)
    const lines = [
      `🔎 *Scouting ${team.name}*${game ? ` · ${rd}${game.round ?? '?'} ${fmtDay.format(new Date(game.start_at))}` : ''}`,
      s ? `${wl(s)} · ${L.attack} ${rk('rk_ortg')} · ${L.defence} ${rk('rk_drtg')} · ${L.pace} ${rk('rk_pace')} (${L.of} ${view.teamsCount})` : '',
      view.strengths.length ? `*${L.strengths}:* ${view.strengths.map((k) => `${statLabel(k.key, lang, k.label)} (${L.ord(k.rank ?? 0)})`).join(', ')}` : '',
      view.weaknesses.length ? `*${L.weaknesses}:* ${view.weaknesses.map((k) => `${statLabel(k.key, lang, k.label)} (${L.ord(k.rank ?? 0)})`).join(', ')}` : '',
      ...usVsThemLines(),
      note('team') ? `\n${note('team')}` : '',
      '',
      ...view.players.slice(0, 9).flatMap((p) => [
        `*${p.number ? '#' + p.number + ' ' : ''}${p.name}* — ${Math.round(p.s.min)} min, ${dec(p.s.pts)} ${L.pts}, ${dec(p.s.trb)} ${L.reb}, ${dec(p.s.ast)} ${L.ast} · 3P ${p.s.fg3m}/${p.s.fg3a} · ${L.ft} ${pct(p.s.ftm, p.s.fta) ?? '–'}%`,
        ...p.tags.slice(0, 3).map((t) => `  ${t.tone === 'threat' ? '⚠️' : t.tone === 'weak' ? '🎯' : '•'} ${t.text}`),
        ...(note(p.id) ? [`  📝 ${note(p.id)}`] : []),
      ]),
    ].filter((x, i, a) => x !== '' || a[i - 1] !== '')
    await navigator.clipboard.writeText(lines.join('\n'))
    setMsg(lang === 'en' ? 'Resumo em inglês copiado — cola no WhatsApp.' : 'Resumo copiado — cola no WhatsApp.')
  }

  if (error) return <p className="error">{error}</p>
  if (!teams.length) return <p className="muted">A carregar…</p>

  return (
    <div className="stats">
      <div className="row no-print stats-toolbar">
        <select value={teamId} onChange={(e) => setTeamId(e.target.value)} aria-label="Adversário">
          {next.length > 0 && (
            <optgroup label="Próximos jogos (agenda)">
              {next.map((g) => (
                <option key={g.title + g.start_at} value={g.teamId}>
                  J{g.round ?? '?'} · {fmtDayPt.format(new Date(g.start_at))} · {teams.find((t) => t.id === g.teamId)?.name}{g.home == null ? '' : g.home ? ' (casa)' : ' (fora)'}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Todas as equipas">
            {teams.filter((t) => !t.is_own).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </optgroup>
        </select>
        <div className="seg seg-small" role="group" aria-label="Língua do relatório">
          <button className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')} title="Relatório em inglês">EN</button>
          <button className={lang === 'pt' ? 'active' : ''} onClick={() => setLang('pt')} title="Relatório em português">PT</button>
        </div>
        <button className="primary" disabled={busy || !view} onClick={share}>{busy ? 'A gerar…' : 'Partilhar imagem'}</button>
        <button disabled={!view} onClick={copyText}>Copiar resumo</button>
        <button className="ghost" onClick={() => window.print()}>PDF</button>
      </div>
      {msg && <p className="small muted no-print">{msg}</p>}
      {!view || !team ? <p className="muted">A carregar…</p> : (
        <div className="report card" ref={ref} lang={lang}>
          <div className="rep-head">
            <div className="small muted">
              Scouting · {L.league}{game ? ` · ${rd}${game.round ?? '?'} · ${fmtDay.format(new Date(game.start_at))} ${fmtTime.format(new Date(game.start_at))}${game.home == null ? '' : game.home ? ` · ${L.home}` : ` · ${L.away}`}` : ''}
            </div>
            <div className="rep-score"><b className="scout-name">{team.name}</b></div>
            {view.season && (
              <div className="small muted">
                {wl(view.season)} · {dec(n(view.season.pts))} {L.ptsFor} · {dec(n(view.season.opp_pts))} {L.ptsAgainst}
              </div>
            )}
            <div className="form-chips">
              {view.games.slice(-5).map((g) => {
                const w = (n(g.pts) ?? 0) > (n(g.opp_pts) ?? 0)
                return <span key={String(g.game_id)} className={`chip ${w ? 'win' : 'loss'}`} title={`${view.oppName(g.game_id)} ${g.pts}-${g.opp_pts}`}>{w ? L.win : L.loss}</span>
              })}
              <span className="small muted">{L.last5}</span>
            </div>
          </div>

          {view.own && data && (
            <>
              <h3 className="section-title">{view.own.name} {L.vs} {team.name}</h3>
              <UsVsThem season={data.season} us={view.own} them={team} h2h={view.h2h} lang={lang} />
            </>
          )}

          <h3 className="section-title">{L.profile}</h3>
          {view.season && (
            <div className="rep-ranks">
              {view.profile.map((k) => {
                const rk = k.rank
                const cls = k.m.better === 'none' ? '' : rk != null && rk <= 3 ? ' rk-top' : rk != null && rk >= 10 ? ' rk-low' : ''
                const v = n(view.season![k.key])
                return (
                  <div key={k.rk} className={`rep-rank${cls}`}>
                    <span className="rk">{rk == null ? '–' : L.ord(rk)}</span>
                    <span className="small">{statLabel(k.key, lang, k.label)}</span>
                    <span className="small muted">{dec(v)}{k.m.unit ?? ''}</span>
                  </div>
                )
              })}
            </div>
          )}
          <p className="small muted">{L.rankNote}</p>
          <NoteBox value={note('team')} onChange={(v) => setNote('team', v)} placeholder={L.teamNotesPh} />

          {/* Jogos e jogadores: no ecrã e no PDF, mas fora da imagem partilhada */}
          <div className="no-export">
          <h3 className="section-title">{L.games}</h3>
          <div className="table-wrap">
            <table className="data rep-players">
              <thead>
                <tr>{L.gamesHead.map((h, i) => <th key={h} className={i >= 2 ? 'num' : ''}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {[...view.games].reverse().map((g) => (
                  <tr key={String(g.game_id)}>
                    <td>{String(g.round ?? '')}</td><td>{view.oppName(g.game_id)}</td>
                    <td className="num">{String(g.pts)}–{String(g.opp_pts)}</td>
                    <td className="num">{dec(n(g.poss))}</td><td className="num">{dec(n(g.ortg))}</td><td className="num">{dec(n(g.drtg))}</td>
                    <td className="num">{dec(n(g.efg_pct))}</td><td className="num">{dec(n(g.fg3_pct))}</td><td className="num">{dec(n(g.tov_pct))}</td><td className="num">{dec(n(g.orb_pct))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="section-title">{L.players} ({view.players.length})</h3>
          <div className="legend small">
            <span className="legend-item"><span className="swatch s2" /> {L.legendThreat}</span>
            <span className="legend-item"><span className="swatch s1" /> {L.legendWeak}</span>
            <span className="legend-item"><span className="swatch neutral" /> {L.legendInfo}</span>
          </div>
          <div className="scout-players">
            {view.players.map((p) => (
              <div key={p.id} className="scout-card">
                <div className="scout-head">
                  <b>{p.number && <span className="muted">#{p.number} </span>}{p.name}</b>
                  <span className="small muted">{L.card(p.s.games, p.s.starts, Math.round(p.s.min))}</span>
                </div>
                <div className="scout-stats">
                  <span><b>{dec(p.s.pts)}</b> {L.pts}</span>
                  <span><b>{dec(p.s.trb)}</b> {L.reb} ({dec(p.s.orb)} {L.off})</span>
                  <span><b>{dec(p.s.ast)}</b> {L.ast}</span>
                  <span><b>{dec(p.s.tov)}</b> {L.tov}</span>
                  <span><b>{dec(p.s.stl)}</b> {L.stl}</span>
                </div>
                <div className="scout-stats small">
                  <span>2P {p.s.fg2m}/{p.s.fg2a} ({pct(p.s.fg2m, p.s.fg2a) ?? '–'}%)</span>
                  <span>3P {p.s.fg3m}/{p.s.fg3a} ({pct(p.s.fg3m, p.s.fg3a) ?? '–'}%)</span>
                  <span>{L.ft} {p.s.ftm}/{p.s.fta} ({pct(p.s.ftm, p.s.fta) ?? '–'}%)</span>
                  <span>TS {p.s.ts == null ? '–' : Math.round(p.s.ts)}%</span>
                  <span>USG {p.s.usg == null ? '–' : Math.round(p.s.usg)}%</span>
                  {p.last3 && <span className="muted">{L.last3}: {dec(p.last3.pts)} {L.pts} · {Math.round(p.last3.min)} min</span>}
                </div>
                {p.tags.length > 0 && (
                  <ul className="scout-tags">
                    {p.tags.map((t, i) => (
                      <li key={i} className={`tag-${t.tone}`}>{t.tone === 'threat' ? '⚠️' : t.tone === 'weak' ? '🎯' : '•'} {t.text}</li>
                    ))}
                  </ul>
                )}
                <NoteBox value={note(p.id)} onChange={(v) => setNote(p.id, v)} placeholder={L.playerNotesPh} />
                <div className="scout-links small no-export no-print">
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(`"${p.name}" site:eurobasket.com`)}`} target="_blank" rel="noreferrer">Eurobasket</a>
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(`"${p.name}" site:basketball.realgm.com`)}`} target="_blank" rel="noreferrer">RealGM</a>
                </div>
              </div>
            ))}
          </div>
          <p className="small muted">{L.footer}</p>
          </div>
          <p className="small muted rep-foot">{L.source}</p>
        </div>
      )}
    </div>
  )
}

// Notas: escreves no Cockpit (guardadas só neste dispositivo); na imagem/PDF aparece o texto, sem a caixa
function NoteBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <>
      <textarea className="scout-note no-export no-print" rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {value.trim() && <p className="scout-note-print">📝 {value}</p>}
    </>
  )
}
