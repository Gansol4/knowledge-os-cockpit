import { useEffect, useMemo, useRef, useState } from 'react'
import { shareElementAsImage } from '../lib/exportImage'
import UsVsThem from '../components/UsVsThem'
import { duels } from '../lib/duels'
import {
  RANKS, fmt, n, loadTeams, loadNextLeagueGames, loadScoutData, type Team, type NextGame, type Row,
} from '../lib/stats'

type Scout = Awaited<ReturnType<typeof loadScoutData>>
const fmtDay = new Intl.DateTimeFormat('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit' })
const fmtTime = new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })
const pct = (m: number, a: number) => (a ? Math.round((100 * m) / a) : null)
const dec = (x: number | null, d = 1) => (x == null ? '–' : x.toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d }))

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
type Sum = ReturnType<typeof summary>
type Tag = { text: string; tone: 'threat' | 'weak' | 'info' }

// Pontos de atenção (regras simples e explícitas; só com amostra suficiente)
function tags(s: Sum, last3: Sum | null): Tag[] {
  const out: Tag[] = []
  const p3 = pct(s.fg3m, s.fg3a), pft = pct(s.ftm, s.fta), p2 = pct(s.fg2m, s.fg2a)
  if (p3 != null && ((s.fg3a_g >= 3 && p3 >= 35) || (s.fg3a >= 15 && p3 >= 38))) out.push({ text: `Atirador: ${dec(s.fg3a_g)} triplos/jogo a ${p3}%`, tone: 'threat' })
  else if (s.fg3a_g >= 3 && p3 != null && p3 < 30) out.push({ text: `Lança muito de 3 com pouca eficácia (${s.fg3m}/${s.fg3a}, ${p3}%)`, tone: 'weak' })
  else if (s.fg3a_g >= 4 && p3 != null) out.push({ text: `Volume de triplos: ${dec(s.fg3a_g)}/jogo a ${p3}%`, tone: 'info' })
  else if (s.min >= 15 && s.fg3a < 0.5 * s.games) out.push({ text: 'Quase não lança de 3', tone: 'weak' })
  else if (s.fg3a >= 10 && p3 != null && p3 < 25) out.push({ text: `Pouca ameaça de 3 (${s.fg3m}/${s.fg3a})`, tone: 'weak' })
  if (s.fta >= 10 && pft != null && pft < 65) out.push({ text: `Lances livres fracos (${pft}%): a falta é opção`, tone: 'weak' })
  if (s.fta >= 10 && pft != null && pft >= 85) out.push({ text: `Lances livres seguros (${pft}%)`, tone: 'threat' })
  if (s.fta_g >= 4) out.push({ text: `Vai muito à linha (${dec(s.fta_g)} LL/jogo)`, tone: 'threat' })
  if (s.fg2a >= 15 && p2 != null && p2 >= 58) out.push({ text: `Finaliza bem perto do cesto (2P ${p2}%)`, tone: 'threat' })
  if (s.fg2a >= 15 && p2 != null && p2 < 42) out.push({ text: `Pouco eficaz de 2 (${p2}%)`, tone: 'weak' })
  if (s.ast >= 4) out.push({ text: `Organizador: ${dec(s.ast)} ast/jogo`, tone: 'threat' })
  if (s.tov >= 2.5 || (s.ast >= 2 && s.tov > s.ast)) out.push({ text: `Perde bolas (${dec(s.tov)}/jogo)`, tone: 'weak' })
  if (s.orb >= 2) out.push({ text: `Ressalto ofensivo (${dec(s.orb)}/jogo)`, tone: 'threat' })
  if (s.usg != null && s.usg >= 25 && s.min >= 15) out.push({ text: `Muito uso da bola (USG ${Math.round(s.usg)}%)`, tone: 'info' })
  if (s.ts != null && s.pts >= 8 && s.ts >= 60) out.push({ text: `Muito eficiente (TS ${Math.round(s.ts)}%)`, tone: 'threat' })
  if (s.ts != null && s.fga_g >= 6 && s.ts < 48) out.push({ text: `Pouco eficiente (TS ${Math.round(s.ts)}%)`, tone: 'weak' })
  if (s.stl >= 1.5) out.push({ text: `Rouba bolas (${dec(s.stl)}/jogo)`, tone: 'threat' })
  if (s.blk >= 1) out.push({ text: `Desarma (${dec(s.blk)}/jogo)`, tone: 'threat' })
  if (s.pf >= 3.5) out.push({ text: `Faz muitas faltas (${dec(s.pf)}/jogo)`, tone: 'weak' })
  if (s.fd >= 4) out.push({ text: `Provoca faltas (${dec(s.fd)}/jogo)`, tone: 'threat' })
  if (last3 && s.games >= 6) {
    const d = last3.pts - s.pts
    if (d >= 5) out.push({ text: `Em forma: ${dec(last3.pts)} pts nos últimos 3 (época ${dec(s.pts)})`, tone: 'threat' })
    if (d <= -5) out.push({ text: `Em baixo: ${dec(last3.pts)} pts nos últimos 3 (época ${dec(s.pts)})`, tone: 'info' })
    const dm = last3.min - s.min
    if (Math.abs(dm) >= 6) out.push({ text: `Minutos ${dm > 0 ? 'a subir' : 'a descer'}: ${Math.round(last3.min)} nos últimos 3 (época ${Math.round(s.min)})`, tone: 'info' })
  }
  return out
}

const noteKey = (teamId: string, who: string) => `scout:${teamId}:${who}`

// Scouting do adversário: equipa (perfil e posição na liga, últimos jogos) e ficha de cada jogador com pontos de atenção
export default function Scouting() {
  const [teams, setTeams] = useState<Team[]>([])
  const [next, setNext] = useState<NextGame[]>([])
  const [teamId, setTeamId] = useState('')
  const [loaded, setLoaded] = useState<{ teamId: string; data: Scout } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, string>>({}) // notas alteradas nesta visita (o resto vem do dispositivo)
  const ref = useRef<HTMLDivElement>(null)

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
        return { id, name: String(rs[0].name), number: String(rs[rs.length - 1].number ?? ''), s, last3, tags: tags(s, last3) }
      })
      .sort((a, b) => b.s.min - a.s.min)
    const strengths = RANKS.filter((k) => k.m.better !== 'none' && (n(season?.[k.rk]) ?? 99) <= 3)
    const weaknesses = RANKS.filter((k) => k.m.better !== 'none' && (n(season?.[k.rk]) ?? 0) >= 10)
    // Jogos desta época entre as duas equipas
    const own = teams.find((t) => t.is_own) ?? null
    const h2h = own ? data.games.filter((g) => g.home_team_id === own.id || g.away_team_id === own.id).map((g) =>
      `J${g.round ?? '?'} ${g.home.short_name || g.home.name} ${g.home_pts}–${g.away_pts} ${g.away.short_name || g.away.name}`) : []
    return { season, games, oppName, players, strengths, weaknesses, teamsCount: data.season.length, own, h2h }
  }, [data, team, teams])

  // Nota de equipa ("team") ou de um jogador: a desta visita ou a guardada no dispositivo
  const note = (who: string) => {
    if (!team) return ""
    const k = noteKey(team.id, who)
    return k in edits ? edits[k] : localStorage.getItem(k) ?? ""
  }

  function setNote(who: string, v: string) {
    if (team) setEdits((x) => ({ ...x, [noteKey(team.id, who)]: v }))
    if (team) localStorage.setItem(noteKey(team.id, who), v)
  }

  async function share() {
    if (!ref.current || !team) return
    setBusy(true)
    setMsg(null)
    try {
      setMsg(await shareElementAsImage(ref.current, `scouting-${team.short_name || team.name}.png`, `Scouting ${team.name}`))
    } catch (e) {
      setMsg(`Não consegui gerar a imagem: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
    }
  }

  // Linhas "Benfica vs adversário" do resumo: vantagens de cada lado (sem o bloco Geral)
  function usVsThemLines(): string[] {
    if (!view?.own || !team || !data) return []
    const rows = duels(data.season, view.own.id, team.id).flatMap((g) => g.rows.map((r) => ({ ...r, g: g.title })))
    const side = (e: string) => rows.filter((r) => r.edge === e && r.g !== 'Geral')
      .map((r) => `${r.label}${r.g.includes('nosso ataque') ? ' (ataque)' : r.g.includes('ataque deles') ? ' (defesa)' : ''}`)
    return [
      '', `*${view.own.name} vs ${team.name}*`,
      ...(view.h2h.length ? [`Confronto direto: ${view.h2h.join(' · ')}`] : []),
      ...(side('us').length ? [`◀ Vantagem nossa: ${side('us').join(', ')}`] : []),
      ...(side('them').length ? [`▶ Vantagem deles: ${side('them').join(', ')}`] : []),
    ]
  }

  async function copyText() {
    if (!view || !team) return
    const s = view.season
    const lines = [
      `🔎 *Scouting ${team.name}*${game ? ` · J${game.round ?? '?'} ${fmtDay.format(new Date(game.start_at))}` : ''}`,
      s ? `${n(s.wins)}V-${(n(s.games) ?? 0) - (n(s.wins) ?? 0)}D · ataque ${n(s.rk_ortg)}.º · defesa ${n(s.rk_drtg)}.º · ritmo ${n(s.rk_pace)}.º (de ${view.teamsCount})` : '',
      view.strengths.length ? `*Forças:* ${view.strengths.map((k) => `${k.label} (${n(s?.[k.rk])}.º)`).join(', ')}` : '',
      view.weaknesses.length ? `*Fraquezas:* ${view.weaknesses.map((k) => `${k.label} (${n(s?.[k.rk])}.º)`).join(', ')}` : '',
      ...usVsThemLines(),
      note("team") ? `\n${note("team")}` : '',
      '',
      ...view.players.slice(0, 9).flatMap((p) => [
        `*${p.number ? '#' + p.number + ' ' : ''}${p.name}* — ${Math.round(p.s.min)} min, ${dec(p.s.pts)} pts, ${dec(p.s.trb)} res, ${dec(p.s.ast)} ast · 3P ${p.s.fg3m}/${p.s.fg3a} · LL ${pct(p.s.ftm, p.s.fta) ?? '–'}%`,
        ...p.tags.slice(0, 3).map((t) => `  ${t.tone === 'threat' ? '⚠️' : t.tone === 'weak' ? '🎯' : '•'} ${t.text}`),
        ...(note(p.id) ? [`  📝 ${note(p.id)}`] : []),
      ]),
    ].filter((x, i, a) => x !== '' || a[i - 1] !== '')
    await navigator.clipboard.writeText(lines.join('\n'))
    setMsg('Resumo copiado — cola no WhatsApp.')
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
                  J{g.round ?? '?'} · {fmtDay.format(new Date(g.start_at))} · {teams.find((t) => t.id === g.teamId)?.name}{g.home == null ? '' : g.home ? ' (casa)' : ' (fora)'}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Todas as equipas">
            {teams.filter((t) => !t.is_own).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </optgroup>
        </select>
        <button className="primary" disabled={busy || !view} onClick={share}>{busy ? 'A gerar…' : 'Partilhar imagem'}</button>
        <button disabled={!view} onClick={copyText}>Copiar resumo</button>
        <button className="ghost" onClick={() => window.print()}>PDF</button>
      </div>
      {msg && <p className="small muted no-print">{msg}</p>}
      {!view || !team ? <p className="muted">A carregar…</p> : (
        <div className="report card" ref={ref}>
          <div className="rep-head">
            <div className="small muted">
              Scouting · Liga Betclic{game ? ` · J${game.round ?? '?'} · ${fmtDay.format(new Date(game.start_at))} ${fmtTime.format(new Date(game.start_at))}${game.home == null ? '' : game.home ? ' · em casa' : ' · fora'}` : ''}
            </div>
            <div className="rep-score"><b className="scout-name">{team.name}</b></div>
            {view.season && (
              <div className="small muted">
                {n(view.season.wins)}V–{(n(view.season.games) ?? 0) - (n(view.season.wins) ?? 0)}D · {dec(n(view.season.pts))} pts marcados · {dec(n(view.season.opp_pts))} sofridos
              </div>
            )}
            <div className="form-chips">
              {view.games.slice(-5).map((g) => {
                const w = (n(g.pts) ?? 0) > (n(g.opp_pts) ?? 0)
                return <span key={String(g.game_id)} className={`chip ${w ? 'win' : 'loss'}`} title={`${view.oppName(g.game_id)} ${g.pts}-${g.opp_pts}`}>{w ? 'V' : 'D'}</span>
              })}
              <span className="small muted">últimos 5</span>
            </div>
          </div>

          {view.own && data && (
            <>
              <h3 className="section-title">{view.own.name} vs {team.name}</h3>
              <UsVsThem season={data.season} us={view.own} them={team} h2h={view.h2h} />
            </>
          )}

          <h3 className="section-title">Perfil da equipa · posição na liga</h3>
          {view.season && (
            <div className="rep-ranks">
              {RANKS.map((k) => {
                const rk = n(view.season![k.rk])
                const cls = k.m.better === 'none' ? '' : rk != null && rk <= 3 ? ' rk-top' : rk != null && rk >= 10 ? ' rk-low' : ''
                return (
                  <div key={k.rk} className={`rep-rank${cls}`}>
                    <span className="rk">{rk}.º</span>
                    <span className="small">{k.label}</span>
                    <span className="small muted">{fmt(n(view.season![k.key]), k.m)}</span>
                  </div>
                )
              })}
            </div>
          )}
          <p className="small muted">Contorno azul = top 3 da liga (ponto forte) · laranja = 10.º ou pior (ponto fraco). 1.º = melhor; na defesa, perdas e eFG% adversário, menos é melhor.</p>
          <NoteBox value={note("team") ?? ''} onChange={(v) => setNote('team', v)} placeholder="Notas sobre a equipa (sistemas, ritmo, defesa…)" />

          <h3 className="section-title">Jogos</h3>
          <div className="table-wrap">
            <table className="data rep-players">
              <thead>
                <tr><th>J</th><th>Adv</th><th className="num">Res.</th><th className="num">Posses</th><th className="num">ORtg</th><th className="num">DRtg</th><th className="num">eFG%</th><th className="num">3P%</th><th className="num">Perd%</th><th className="num">RO%</th></tr>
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

          <h3 className="section-title">Jogadores ({view.players.length})</h3>
          <div className="legend small">
            <span className="legend-item"><span className="swatch s2" /> ⚠️ ameaça</span>
            <span className="legend-item"><span className="swatch s1" /> 🎯 ponto a explorar</span>
            <span className="legend-item"><span className="swatch neutral" /> • contexto</span>
          </div>
          <div className="scout-players">
            {view.players.map((p) => (
              <div key={p.id} className="scout-card">
                <div className="scout-head">
                  <b>{p.number && <span className="muted">#{p.number} </span>}{p.name}</b>
                  <span className="small muted">{p.s.games} jg · {p.s.starts} tit. · {Math.round(p.s.min)} min</span>
                </div>
                <div className="scout-stats">
                  <span><b>{dec(p.s.pts)}</b> pts</span>
                  <span><b>{dec(p.s.trb)}</b> res ({dec(p.s.orb)} of)</span>
                  <span><b>{dec(p.s.ast)}</b> ast</span>
                  <span><b>{dec(p.s.tov)}</b> perd</span>
                  <span><b>{dec(p.s.stl)}</b> rb</span>
                </div>
                <div className="scout-stats small">
                  <span>2P {p.s.fg2m}/{p.s.fg2a} ({pct(p.s.fg2m, p.s.fg2a) ?? '–'}%)</span>
                  <span>3P {p.s.fg3m}/{p.s.fg3a} ({pct(p.s.fg3m, p.s.fg3a) ?? '–'}%)</span>
                  <span>LL {p.s.ftm}/{p.s.fta} ({pct(p.s.ftm, p.s.fta) ?? '–'}%)</span>
                  <span>TS {p.s.ts == null ? '–' : Math.round(p.s.ts)}%</span>
                  <span>USG {p.s.usg == null ? '–' : Math.round(p.s.usg)}%</span>
                  {p.last3 && <span className="muted">últ. 3: {dec(p.last3.pts)} pts · {Math.round(p.last3.min)} min</span>}
                </div>
                {p.tags.length > 0 && (
                  <ul className="scout-tags">
                    {p.tags.map((t, i) => (
                      <li key={i} className={`tag-${t.tone}`}>{t.tone === 'threat' ? '⚠️' : t.tone === 'weak' ? '🎯' : '•'} {t.text}</li>
                    ))}
                  </ul>
                )}
                <NoteBox value={note(p.id) ?? ''} onChange={(v) => setNote(p.id, v)} placeholder="As tuas notas (vídeo, tendências, como defender)…" />
                <div className="scout-links small no-export no-print">
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(`"${p.name}" site:eurobasket.com`)}`} target="_blank" rel="noreferrer">Eurobasket</a>
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(`"${p.name}" site:basketball.realgm.com`)}`} target="_blank" rel="noreferrer">RealGM</a>
                </div>
              </div>
            ))}
          </div>
          <p className="small muted">Médias por jogo na Liga Betclic 2026/27 (fichas da FPB) · só jogadores no plantel atual · pontos de atenção gerados por regras a partir dos números.</p>
          <p className="small muted rep-foot">Fonte: FPB · Knowledge OS</p>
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
