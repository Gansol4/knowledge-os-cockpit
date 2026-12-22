import { useEffect, useMemo, useRef, useState } from 'react'
import { shareElementAsImage, shareOrDownload } from '../lib/exportImage'
import UsVsThem from '../components/UsVsThem'
import { duels, rankOf } from '../lib/duels'
import {
  RANKS, n, loadTeams, loadNextGames, loadScoutData, loadPlayerPhoto, compOf, roundLabel, topCut, lowCut, LIGA, FEC, type Team, type NextGame, type Row,
} from '../lib/stats'
import { T, statLabel, duelText, playerTags, playerPlan, playerForm, tagIcon, fmtHeight, natLabel, estPosition, type Lang, type Plan } from '../lib/scoutText'
import { loadNotes, saveFields, addLines, type NoteData, type Notes, type TextField } from '../lib/scoutNotes'
import type { Change } from '../lib/scoutPptxImport'
import { supabase } from '../lib/supabase'

type Scout = Awaited<ReturnType<typeof loadScoutData>>
const pct = (m: number, a: number) => (a ? Math.round((100 * m) / a) : null)
const LANG_KEY = 'scout:lang'
// No perfil, assistências e perdas aparecem por jogo (como os roubos); a posição na liga é calculada sobre esse valor
const PER_GAME: Record<string, string> = { tov_pct: 'tov', ast_pct: 'ast', opp_tov_pct: 'opp_tov' }

// PowerPoint: linhas por coluna (perfil, como defender, como atacar) e comparação de linhas parecidas
type Col = 'profile' | 'defend' | 'attack'
const COLS: Col[] = ['profile', 'defend', 'attack']
const DECK_LINES = 6
// Frases de recurso do sistema (quando os números não dizem nada): não entram se já tens linhas tuas
const FILLER = /^(video review required|rever em v[ií]deo|role player|jogador de rota[cç][aã]o|bench depth|banco —|controlled closeouts|closeouts controlados|make him dribble|obrig[aá]-lo a driblar)/i
const ownLinesOf = (text: string | undefined) => (text ?? '').split('\n').map((x) => x.replace(/^[•\-*]\s*/, '').trim()).filter(Boolean)
const foldText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
function similar(a: string, b: string) {
  const A = foldText(a), B = foldText(b)
  if (!A || !B) return false
  if (A.includes(B) || B.includes(A)) return true
  const wa = new Set(A.split(' ').filter((w) => w.length > 2)), wb = B.split(' ').filter((w) => w.length > 2)
  return wb.filter((w) => wa.has(w)).length / Math.max(1, Math.min(wa.size, wb.length)) >= 0.6
}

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

// Scouting do adversário: equipa (perfil e posição na liga, últimos jogos, Benfica vs adversário) e ficha de cada jogador.
// O relatório (ecrã, imagem, PDF e resumo) sai em inglês ou português; os botões ficam em português.
export default function Scouting() {
  const [teams, setTeams] = useState<Team[]>([])
  const [next, setNext] = useState<NextGame[]>([])
  // Equipa e competição (uma equipa pode jogar as duas: Sporting na Liga e na Europe Cup)
  const [pick, setPick] = useState<{ teamId: string; comp: number }>({ teamId: '', comp: LIGA })
  const { teamId, comp } = pick
  const C = compOf(comp)
  const [loaded, setLoaded] = useState<{ teamId: string; comp: number; data: Scout } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [notesOf, setNotesOf] = useState<{ teamId: string; notes: Notes; shared: boolean } | null>(null)
  const timers = useRef<Record<string, number>>({})
  const patches = useRef<Record<string, Partial<Record<keyof NoteData, unknown>>>>({}) // campos por gravar, por assunto
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem(LANG_KEY) === 'pt' ? 'pt' : 'en'))
  const ref = useRef<HTMLDivElement>(null)
  const pptIn = useRef<HTMLInputElement>(null)
  const [imp, setImp] = useState<{ teamId: string; file: string; changes: Change[]; notes: string[] } | null>(null)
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
        const ng = await loadNextGames(ts)
        setNext(ng)
        setPick(ng[0] ? { teamId: ng[0].teamId, comp: ng[0].comp } : { teamId: ts.find((t) => !t.is_own && t.comps.includes(LIGA))?.id ?? '', comp: LIGA })
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })()
  }, [])

  useEffect(() => {
    if (!teamId) return
    let stale = false // mudaste de equipa antes de acabar de carregar
    loadScoutData(teamId, comp)
      .then(async (data) => {
        const nt = await loadNotes(teamId, ['team', ...data.current])
        if (stale) return
        setNotesOf({ teamId, ...nt })
        setLoaded({ teamId, comp, data })
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
    return () => { stale = true }
  }, [teamId, comp])

  // Ao voltar ao Cockpit (ex: depois de mandar notas "Scout:" pelo WhatsApp), relê as notas
  useEffect(() => {
    if (!teamId) return
    const reload = () => {
      if (document.visibilityState !== 'visible' || Object.keys(patches.current).length) return
      const subjects = loaded?.teamId === teamId ? ['team', ...loaded.data.current] : ['team']
      loadNotes(teamId, subjects).then((nt) => setNotesOf({ teamId, ...nt })).catch(() => {})
    }
    document.addEventListener('visibilitychange', reload)
    window.addEventListener('focus', reload)
    return () => {
      document.removeEventListener('visibilitychange', reload)
      window.removeEventListener('focus', reload)
    }
  }, [teamId, loaded])

  const team = teams.find((t) => t.id === teamId)
  const data = loaded?.teamId === teamId && loaded.comp === comp ? loaded.data : null
  const game = next.find((g) => g.teamId === teamId && g.comp === comp) ?? null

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
        const bio = data.bio.get(id)
        // Altura e nacionalidade da FPB e posição estimada: usadas quando o campo está vazio
        const auto = { pos: estPosition(s, bio?.height_cm), height: fmtHeight(bio?.height_cm), nat: natLabel(bio?.nationality, lang) }
        // Em alta / em baixo / de engate: primeiro nas notas (entram no resumo do WhatsApp e no perfil do PowerPoint)
        const form = playerForm(rs.map((r) => ({
          pts: n(r.pts) ?? 0, fg3m: n(r.fg3m) ?? 0, fg3a: n(r.fg3a) ?? 0, fga: (n(r.fg2a) ?? 0) + (n(r.fg3a) ?? 0), fta: n(r.fta) ?? 0,
          min: n(r.minutes) ?? 0, opp: oppName(r.game_id).replace(/^@/, ''), date: String(r.game_date ?? ''),
        })), lang)
        const plan = playerPlan(s, lang)
        plan.profile = [...form.profile, ...plan.profile]
        return { id, name: String(rs[0].name), number: String(rs[rs.length - 1].number ?? ''), s, last3, tags: [...form.tags, ...playerTags(s, last3, lang)], plan, formProfile: form.profile, auto,
          photoUrl: bio?.photo_url ?? null, photoPath: bio?.photo_path ?? null }
      })
      .sort((a, b) => b.s.min - a.s.min)
    const profile = RANKS.map((k) => {
      const key = PER_GAME[k.key]
      if (!key) return { ...k, rank: n(season?.[k.rk]) }
      return { ...k, key, m: { ...k.m, key, unit: undefined }, rank: rankOf(data.season, team.id, { key, better: k.m.better }) }
    })
    const strengths = profile.filter((k) => k.m.better !== 'none' && (k.rank ?? 999) <= topCut(data.season.length))
    const weaknesses = profile.filter((k) => k.m.better !== 'none' && (k.rank ?? 0) >= lowCut(data.season.length))
    // Jogos desta época entre as duas equipas
    const own = teams.find((t) => t.is_own) ?? null
    const h2h = own ? data.games.filter((g) => g.home_team_id === own.id || g.away_team_id === own.id).map((g) =>
      `${roundLabel(g, lang === 'en' ? 'R' : 'J')} ${g.home.short_name || g.home.name} ${g.home_pts}–${g.away_pts} ${g.away.short_name || g.away.name}`) : []
    return { season, games, oppName, players, profile, strengths, weaknesses, teamsCount: data.season.length, own, h2h }
  }, [data, team, teams, lang])

  // Notas da equipa ("team") e de cada jogador (base de dados; sem a migration 039, só neste dispositivo)
  const notes = notesOf?.teamId === teamId ? notesOf.notes : {}
  const field = (who: string, k: TextField) => notes[who]?.[k] ?? ''
  const note = (who: string) => field(who, 'note')

  // Altera campos de uma ficha (null = apagar) e grava ~0,7 s depois só esses campos
  function patchNote(who: string, patch: Partial<Record<keyof NoteData, unknown>>, now = false) {
    if (!team || !notesOf || notesOf.teamId !== team.id) return
    const d = { ...notesOf.notes[who] } as Record<string, unknown>
    for (const [k, v] of Object.entries(patch)) {
      if (v == null) delete d[k]
      else d[k] = v
    }
    setNotesOf({ ...notesOf, notes: { ...notesOf.notes, [who]: d as NoteData } })
    patches.current[who] = { ...patches.current[who], ...patch }
    const tid = team.id, shared = notesOf.shared
    clearTimeout(timers.current[who])
    timers.current[who] = window.setTimeout(() => {
      const p = patches.current[who]
      delete patches.current[who]
      saveFields(tid, who, p, shared).catch((e) => setMsg(`Não consegui guardar a nota: ${e instanceof Error ? e.message : e}`))
    }, now ? 0 : 700)
  }
  const setField = (who: string, k: TextField, v: string) => patchNote(who, { [k]: v })

  // Sugestões do sistema (notas "Scout:" do WhatsApp): aceitar junta-as aos campos; descartar apaga-as
  function acceptSugg(who: string) {
    const d = notes[who], sg = d?.sugg
    if (!sg) return
    patchNote(who, {
      profile: addLines(d.profile, sg.profile), defend: addLines(d.defend, sg.defend), attack: addLines(d.attack, sg.attack),
      ...(sg.key?.trim() && !d.key?.trim() ? { key: sg.key.trim() } : {}), sugg: null,
    }, true)
  }
  const discardSugg = (who: string) => patchNote(who, { sugg: null }, true)
  // Equipa: as sugestões (ex: de um relatório em PDF/PowerPoint) vão para as notas da equipa, como no WhatsApp
  function acceptTeamSugg() {
    const d = notes.team, sg = d?.sugg
    if (!sg) return
    const lines = [...sg.profile, ...sg.defend.map((x) => `Defend: ${x}`), ...sg.attack.map((x) => `Attack: ${x}`)]
    patchNote('team', { note: addLines(d.note, lines), ...(sg.key?.trim() && !d.key?.trim() ? { key: sg.key.trim() } : {}), sugg: null }, true)
  }
  const setNote = (who: string, v: string) => setField(who, 'note', v)

  // Mensagem-chave da equipa por omissão: vantagens de cada lado (ataque/defesa)
  function teamKeySuggestion() {
    if (!view?.own || !team || !data) return ''
    const rows = duels(data.season, view.own.id, team.id).filter((g) => g.title !== 'Geral').flatMap((g) => g.rows)
    const side = (e: string) => [...new Set(rows.filter((r) => r.edge === e).map((r) => duelText(r.label, lang)))].slice(0, 3)
    return [side('us').length ? `${L.ourEdge}: ${side('us').join(', ')}` : '', side('them').length ? `${L.theirEdge}: ${side('them').join(', ')}` : '']
      .filter(Boolean).join(' · ')
  }

  // Jogadores do PowerPoint e o que aparece em cada um:
  // o que escreveste > sugestões do WhatsApp por aceitar > sugestões automáticas; altura/nacionalidade da FPB
  // Entra quem joga (2+ jogos, 8+ min) e quem tem notas tuas na ficha
  function deckPlayers(onlyId?: string) {
    if (!view) return []
    const hasNotes = (id: string) => ['profile', 'defend', 'attack', 'key'].some((k) => (notes[id]?.[k as TextField] ?? '').trim())
    const players = onlyId ? view.players.filter((p) => p.id === onlyId)
      : view.players.filter((p) => (p.s.games >= 2 && p.s.min >= 8) || hasNotes(p.id)).slice(0, 12)
    return (players.length ? players : view.players.slice(0, 8)).map((p) => {
      const d = notes[p.id] ?? {}, sg = d.sugg
      const plan = { ...p.plan, profile: sg?.profile.length ? sg.profile : p.plan.profile, defend: sg?.defend.length ? sg.defend : p.plan.defend, attack: sg?.attack.length ? sg.attack : p.plan.attack }
      // Cada coluna junta as duas fontes: em alta / em baixo / de engate no topo, depois as tuas linhas, depois as do sistema
      // que não repetem nenhuma tua. Cabem 6 por coluna; se as tuas forem muitas, ficam pelo menos 2 do sistema.
      const own: Record<Col, string[]> = { profile: ownLinesOf(d.profile), defend: ownLinesOf(d.defend), attack: ownLinesOf(d.attack) }
      const cols = Object.fromEntries(COLS.map((k) => {
        const form = k === 'profile' ? p.formProfile : []
        const auto = plan[k].filter((a) => !form.includes(a) && !own[k].some((o) => similar(o, a)) && !(own[k].length && FILLER.test(a)))
        const room = DECK_LINES - form.length
        const nOwn = Math.min(own[k].length, Math.max(room - auto.length, room - 2))
        return [k, { lines: [...form, ...own[k].slice(0, nOwn), ...auto].slice(0, DECK_LINES), own: own[k].slice(0, nOwn) }]
      })) as Record<Col, { lines: string[]; own: string[] }>
      const merged = { ...d, profile: cols.profile.lines.join('\n'), defend: cols.defend.lines.join('\n'), attack: cols.attack.lines.join('\n'), pos: d.pos || p.auto.pos, height: d.height || p.auto.height, nat: d.nat || p.auto.nat, key: d.key || sg?.key || '' }
      return { id: p.id, number: p.number, name: p.name, s: p.s, plan, data: merged, shownOwn: { profile: cols.profile.own, defend: cols.defend.own, attack: cols.attack.own }, photoPath: p.photoPath }
    })
  }

  // PowerPoint editado → o que muda nas fichas (mostrado antes de gravar)
  async function importPptx(file: File) {
    if (!view || !team || !data) return
    setBusy(true)
    setMsg('A ler o PowerPoint…')
    setImp(null)
    try {
      const I = await import('../lib/scoutPptxImport')
      const deck = await I.readScoutPptx(file)
      const out: string[] = []
      if (deck.cover && !I.fold(deck.cover).includes(I.fold(team.name)) && !I.fold(team.name).includes(I.fold(deck.cover))) {
        out.push(`⚠️ A capa diz «${deck.cover}», mas estás na página de ${team.name}. Confirma que é o PowerPoint certo.`)
      }
      const shownBy = new Map(deckPlayers().map((p) => [p.id, p]))
      // nomes próprios para as linhas novas: jogadores deles, os nossos (pessoas do plantel) e as equipas
      const { data: ours } = await supabase.from('people').select('name, aliases').eq('person_type', 'Athlete').eq('active', true)
      const names = [...view.players.map((p) => p.name), ...teams.map((t) => t.name),
        ...((ours ?? []) as { name: string; aliases: string[] | null }[]).flatMap((p) => [p.name, ...(p.aliases ?? [])])]
      const changes: Change[] = []
      let seen = 0
      for (const sl of deck.slides) {
        if (sl.kind === 'team') {
          if (!sl.key) continue
          const d = notes.team ?? {}
          const shown = field('team', 'key') || d.sugg?.key || teamKeySuggestion()
          const c = I.diffSubject('team', team.name, d, { key: sl.key }, { key: [shown].filter(Boolean) }, [], L.locale, names)
          if (c) changes.push(c)
          continue
        }
        seen++
        const p = (sl.id && view.players.find((x) => x.id === sl.id))
          || view.players.find((x) => x.number && x.number === sl.number && I.fold(x.name).split(' ').some((w) => w.length > 2 && I.fold(sl.name).includes(w)))
          || view.players.find((x) => I.fold(x.name) === I.fold(sl.name))
        if (!p) {
          out.push(`❓ Não encontrei no plantel do ${team.short_name || team.name}: «${sl.title}» (ficou de fora)`)
          continue
        }
        const d = notes[p.id] ?? {}
        const dp = shownBy.get(p.id)
        const plan = dp?.plan ?? p.plan
        const own = (k: Col) => I.ownLines(d[k])
        // O PowerPoint junta as tuas linhas com as do sistema: ao importar, só contam as tuas (as do sistema continuam automáticas)
        const auto = new Set([...COLS.flatMap((k) => plan[k]), ...(['en', 'pt'] as const).flatMap((lg) => { const pl = playerPlan(p.s, lg); return [...pl.profile, ...pl.defend, ...pl.attack] })].map(I.fold))
        const shownOwn = (k: Col) => dp?.shownOwn[k] ?? own(k)
        const userCols: Partial<Record<Col | 'key', string[]>> = { key: sl.cols.key }
        for (const k of COLS) {
          const got = sl.cols[k]
          if (!got) continue
          const mine = got.filter((x) => !auto.has(I.fold(x)))
          // tuas linhas que não couberam no slide: ficam
          const hidden = own(k).filter((x) => !shownOwn(k).some((s) => I.fold(s) === I.fold(x)))
          userCols[k] = mine.map(I.fold).join('|') === shownOwn(k).map(I.fold).join('|') ? own(k) : [...mine, ...hidden]
        }
        const pick = (k: Col) => (dp ? ownLinesOf(dp.data[k]) : own(k).length ? own(k) : plan[k])
        const def = pick('defend'), att = pick('attack')
        const autoKey = (d.key?.trim() || d.sugg?.key?.trim() || [def[0], att[0] && !att[0].match(/video|vídeo/i) ? att[0] : null].filter(Boolean).join(' — '))
        const shown = { profile: own('profile'), defend: own('defend'), attack: own('attack'), key: [autoKey].filter(Boolean) }
        const cands = (['en', 'pt'] as const).flatMap((lg) => { const pl = playerPlan(p.s, lg); return [...pl.profile, ...pl.defend, ...pl.attack] })
          .concat(d.sugg ? [...d.sugg.profile, ...d.sugg.defend, ...d.sugg.attack, d.sugg.key] : [])
        const label = `${p.number ? `#${p.number} ` : ''}${p.name}`
        const c = I.diffSubject(p.id, label, d, userCols, shown, cands, L.locale, names)
        if (c) changes.push(c)
      }
      if (!seen) out.push('Não encontrei slides de jogador neste ficheiro. É um PowerPoint de scouting gerado aqui?')
      setImp({ teamId: team.id, file: file.name, changes, notes: out })
      setMsg(changes.length ? null : seen ? 'O PowerPoint não tem alterações face às fichas.' : null)
    } catch (e) {
      setMsg(`Não consegui ler o PowerPoint: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
      if (pptIn.current) pptIn.current.value = ''
    }
  }

  async function applyImport() {
    if (!imp || !team || !data || !notesOf || imp.teamId !== team.id) return
    setBusy(true)
    try {
      for (const c of imp.changes) await saveFields(team.id, c.who, c.patch, notesOf.shared)
      const nt = await loadNotes(team.id, ['team', ...data.current])
      setNotesOf({ teamId: team.id, ...nt })
      setMsg(`✓ Fichas atualizadas a partir do PowerPoint (${imp.changes.length}).`)
      setImp(null)
    } catch (e) {
      setMsg(`Não consegui gravar: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
    }
  }

  async function exportPptx(onlyId?: string) {
    if (!view || !team) return
    setBusy(true)
    setMsg('A gerar o PowerPoint…')
    try {
      const { buildScoutPptx } = await import('../lib/scoutPptx')
      const own = view.own
      const ownRow = own ? data?.season.find((r) => r.team_id === own.id) ?? null : null
      const rec = (r: Row | null) => (r ? `${n(r.wins) ?? 0}–${(n(r.games) ?? 0) - (n(r.wins) ?? 0)}` : '')
      const up = (x: string) => x.toLocaleUpperCase(L.locale)
      const subtitle = [`${C.name.toUpperCase()} ${String(view.season?.season ?? '')}`.trim(),
        game?.round ? `${rd}${game.round}` : '', game ? up(fmtDay.format(new Date(game.start_at))) : '',
        game && game.home != null ? up(game.home ? L.home : L.away) : ''].filter(Boolean).join('  •  ')
      const blob = await buildScoutPptx({
        lang, comp: C,
        us: { name: own?.name ?? 'SL Benfica', short: own?.short_name || 'SLB', row: ownRow, record: rec(ownRow) },
        them: { name: team.name, short: team.short_name || team.name.slice(0, 3), row: view.season, record: rec(view.season), games: view.games.length },
        subtitle, teamKey: field('team', 'key') || notes.team?.sugg?.key || teamKeySuggestion(),
        playersOnly: !!onlyId,
        players: await Promise.all(deckPlayers(onlyId).map(async (p) => ({ ...p, photo: await loadPlayerPhoto(p.photoPath) }))),
      })
      const one = onlyId ? view.players.find((p) => p.id === onlyId) : null
      const r = await shareOrDownload(blob, `Scouting_${team.short_name || team.name}${one ? `_${one.number ? `${one.number}_` : ''}${one.name.replace(/\s+/g, '_')}` : ''}_${lang.toUpperCase()}.pptx`, `Scouting ${team.name}`,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation')
      setMsg(r)
    } catch (e) {
      setMsg(`Não consegui gerar o PowerPoint: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
    }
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
      `🔎 *Scouting ${team.name}*${game ? ` · ${game.round ? `${rd}${game.round}` : C.name} ${fmtDay.format(new Date(game.start_at))}` : ''}`,
      s ? `${wl(s)} · ${L.attack} ${rk('rk_ortg')} · ${L.defence} ${rk('rk_drtg')} · ${L.pace} ${rk('rk_pace')} (${L.of} ${view.teamsCount})` : '',
      view.strengths.length ? `*${L.strengths}:* ${view.strengths.map((k) => `${statLabel(k.key, lang, k.label)} (${L.ord(k.rank ?? 0)})`).join(', ')}` : '',
      view.weaknesses.length ? `*${L.weaknesses}:* ${view.weaknesses.map((k) => `${statLabel(k.key, lang, k.label)} (${L.ord(k.rank ?? 0)})`).join(', ')}` : '',
      ...usVsThemLines(),
      note('team') ? `\n${note('team')}` : '',
      '',
      ...view.players.slice(0, 9).flatMap((p) => [
        `*${p.number ? '#' + p.number + ' ' : ''}${p.name}* — ${Math.round(p.s.min)} min, ${dec(p.s.pts)} ${L.pts}, ${dec(p.s.trb)} ${L.reb}, ${dec(p.s.ast)} ${L.ast} · 3P ${p.s.fg3m}/${p.s.fg3a} · ${L.ft} ${pct(p.s.ftm, p.s.fta) ?? '–'}%`,
        ...p.tags.slice(0, 3).map((t) => `  ${tagIcon(t)} ${t.text}`),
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
        <select value={`${teamId}|${comp}`} onChange={(e) => { const [id, c] = e.target.value.split('|'); setPick({ teamId: id, comp: Number(c) }) }} aria-label="Adversário">
          {next.length > 0 && (
            <optgroup label="Próximos jogos (agenda)">
              {next.map((g) => (
                <option key={g.title + g.start_at} value={`${g.teamId}|${g.comp}`}>
                  {g.round ? `J${g.round}` : compOf(g.comp).short} · {fmtDayPt.format(new Date(g.start_at))} · {teams.find((t) => t.id === g.teamId)?.name}{g.home == null ? '' : g.home ? ' (casa)' : ' (fora)'}
                </option>
              ))}
            </optgroup>
          )}
          {[LIGA, FEC].map((c) => {
            const list = teams.filter((t) => !t.is_own && t.comps.includes(c))
            return list.length > 0 && (
              <optgroup key={c} label={compOf(c).name}>
                {list.map((t) => <option key={t.id} value={`${t.id}|${c}`}>{t.name}</option>)}
              </optgroup>
            )
          })}
        </select>
        <div className="seg seg-small" role="group" aria-label="Língua do relatório">
          <button className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')} title="Relatório em inglês">EN</button>
          <button className={lang === 'pt' ? 'active' : ''} onClick={() => setLang('pt')} title="Relatório em português">PT</button>
        </div>
        <button className="primary" disabled={busy || !view} onClick={share}>{busy ? 'A gerar…' : 'Partilhar imagem'}</button>
        <button disabled={!view} onClick={copyText}>Copiar resumo</button>
        <button disabled={busy || !view} onClick={() => exportPptx()}>PowerPoint</button>
        <button disabled={busy || !view} onClick={() => pptIn.current?.click()} title="Atualiza as fichas com o que editaste no PowerPoint">Carregar PowerPoint</button>
        <input ref={pptIn} type="file" hidden accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importPptx(f) }} />
        <button className="ghost" onClick={() => window.print()}>PDF</button>
      </div>
      {msg && <p className="small muted no-print">{msg}</p>}
      {imp && imp.teamId === teamId && (
        <div className="card ppt-import no-print">
          <h3 className="section-title">PowerPoint «{imp.file}»: {imp.changes.length ? `${imp.changes.length} ${imp.changes.length === 1 ? 'ficha muda' : 'fichas mudam'}` : 'sem alterações'}</h3>
          {imp.notes.map((x) => <p key={x} className="small">{x}</p>)}
          {imp.changes.map((c) => (
            <div key={c.who} className="ppt-change">
              <strong>{c.label}</strong>
              {c.diff.map((d) => (
                <div key={d.field} className="small">
                  <span className="muted">{({ profile: 'Profile', defend: 'How to defend', attack: 'How to attack', key: 'Mensagem-chave' } as Record<string, string>)[d.field] ?? d.field}</span>
                  {d.removed.map((x) => <div key={'r' + x} className="ppt-del">− {x}</div>)}
                  {d.added.map((x) => <div key={'a' + x} className="ppt-add">+ {x}</div>)}
                </div>
              ))}
            </div>
          ))}
          <div className="row">
            {imp.changes.length > 0 && <button className="primary" disabled={busy} onClick={applyImport}>Gravar alterações</button>}
            <button className="ghost" onClick={() => setImp(null)}>{imp.changes.length ? 'Cancelar' : 'Fechar'}</button>
          </div>
        </div>
      )}
      {notesOf && notesOf.teamId === teamId && !notesOf.shared && (
        <p className="small muted no-print">As notas estão a ser guardadas só neste dispositivo — corre a migration 039 no Supabase para ficarem iguais no PC e no telemóvel.</p>
      )}
      {!view || !team ? <p className="muted">A carregar…</p> : (
        <div className="report card" ref={ref} lang={lang}>
          <div className="rep-head">
            <div className="small muted">
              Scouting · {C.name}{game ? ` · ${game.round ? `${rd}${game.round} · ` : ''}${fmtDay.format(new Date(game.start_at))} ${fmtTime.format(new Date(game.start_at))}${game.home == null ? '' : game.home ? ` · ${L.home}` : ` · ${L.away}`}` : ''}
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

          <h3 className="section-title">{L.profile(C)}</h3>
          {view.season && (
            <div className="rep-ranks">
              {view.profile.map((k) => {
                const rk = k.rank
                const cls = k.m.better === 'none' ? '' : rk != null && rk <= topCut(view.teamsCount) ? ' rk-top' : rk != null && rk >= lowCut(view.teamsCount) ? ' rk-low' : ''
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
          <p className="small muted">{L.rankNote(topCut(view.teamsCount), lowCut(view.teamsCount))}</p>
          {notes.team?.sugg && notes.team.sugg.profile.length + notes.team.sugg.defend.length + notes.team.sugg.attack.length > 0 && (
            <div className="scout-sugg no-export no-print">
              <div className="small"><b>💡 Sugestões para a equipa</b>{notes.team.sugg.from ? <> — a partir de <i>"{notes.team.sugg.from}"</i></> : null}</div>
              <ul className="small">
                {notes.team.sugg.profile.map((x) => <li key={'p' + x}>{x}</li>)}
                {notes.team.sugg.defend.map((x) => <li key={'d' + x}>Defend: {x}</li>)}
                {notes.team.sugg.attack.map((x) => <li key={'a' + x}>Attack: {x}</li>)}
              </ul>
              <div className="row">
                <button type="button" className="primary small-btn" onClick={acceptTeamSugg}>Aceitar nas notas</button>
                <button type="button" className="ghost small-btn" onClick={() => discardSugg('team')}>Descartar</button>
              </div>
            </div>
          )}
          <NoteBox value={note('team')} onChange={(v) => setNote('team', v)} placeholder={L.teamNotesPh} />
          <details className="scout-ppt no-export no-print">
            <summary>PowerPoint · mensagem-chave da equipa (faixa vermelha do "us vs them")</summary>
            <SuggestField value={field('team', 'key')} suggestion={notes.team?.sugg?.key || teamKeySuggestion()} onChange={(v) => setField('team', 'key', v)} single />
          </details>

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
                    <td>{roundLabel(g, '')}</td><td>{view.oppName(g.game_id)}</td>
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
                  <b className="scout-name">
                    <PlayerPhoto url={p.photoUrl} path={p.photoPath} />
                    <span>{p.number && <span className="muted">#{p.number} </span>}{p.name}</span>
                  </b>
                  <span className="small muted">{L.card(p.s.games, p.s.starts, Math.round(p.s.min))}</span>
                  <button className="ghost small no-print" disabled={busy} onClick={() => exportPptx(p.id)} title="PowerPoint só com o slide deste jogador, para juntar ao relatório">Slide</button>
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
                      <li key={i} className={`tag-${t.tone}`}>{tagIcon(t)} {t.text}</li>
                    ))}
                  </ul>
                )}
                <NoteBox value={note(p.id)} onChange={(v) => setNote(p.id, v)} placeholder={L.playerNotesPh} />
                <PptFields plan={p.plan} auto={p.auto} data={notes[p.id] ?? {}} get={(k) => field(p.id, k)} set={(k, v) => setField(p.id, k, v)}
                  onAccept={() => acceptSugg(p.id)} onDiscard={() => discardSugg(p.id)} />
                <div className="scout-links small no-export no-print">
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(`"${p.name}" site:eurobasket.com`)}`} target="_blank" rel="noreferrer">Eurobasket</a>
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(`"${p.name}" site:basketball.realgm.com`)}`} target="_blank" rel="noreferrer">RealGM</a>
                </div>
              </div>
            ))}
          </div>
          <p className="small muted">{L.footer(C)}</p>
          </div>
          <p className="small muted rep-foot">{L.source(C)}</p>
        </div>
      )}
    </div>
  )
}

// Fotografia na ficha: a da FPB (link) ou, se não houver, a cópia guardada (ex: vinda de um relatório de scouting)
function PlayerPhoto({ url, path }: { url: string | null; path: string | null }) {
  const [src, setSrc] = useState<string | null>(url)
  useEffect(() => {
    if (url || !path) { setSrc(url); return }
    let live = true
    supabase.storage.from('player-photos').createSignedUrl(path, 3600).then(({ data }) => { if (live) setSrc(data?.signedUrl ?? null) })
    return () => { live = false }
  }, [url, path])
  return src ? <img className="scout-photo" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null
}

// Campos do slide do jogador no PowerPoint. Vazio = vai a sugestão automática (o texto cinzento); "Editar sugestão" copia-a para o campo.
function PptFields({ plan, auto, data, get, set, onAccept, onDiscard }: {
  plan: Plan; auto: { pos: string; height: string; nat: string }; data: NoteData
  get: (k: TextField) => string; set: (k: TextField, v: string) => void; onAccept: () => void; onDiscard: () => void
}) {
  const filled = (['pos', 'height', 'nat', 'profile', 'defend', 'attack', 'key'] as const).filter((k) => get(k).trim()).length
  const sg = data.sugg
  const fmtAt = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')
  return (
    <details className="scout-ppt no-export no-print" open={!!sg || undefined}>
      <summary>PowerPoint · perfil, como defender, como atacar{filled ? ` (${filled} campos teus)` : ''}{sg ? ' · 💡 sugestões por aceitar' : ''}</summary>
      {sg && (
        <div className="scout-sugg">
          <div className="small"><b>💡 Sugestões do sistema</b>{sg.from ? <> — a partir de <i>"{sg.from}"</i></> : null}</div>
          {sg.conflict && <div className="small">⚠️ {sg.conflict}</div>}
          <ul className="small">
            {sg.profile.map((x) => <li key={'p' + x}>Profile: {x}</li>)}
            {sg.defend.map((x) => <li key={'d' + x}>Defend: {x}</li>)}
            {sg.attack.map((x) => <li key={'a' + x}>Attack: {x}</li>)}
            {sg.key?.trim() && <li>Key: {sg.key}</li>}
          </ul>
          <div className="row">
            <button type="button" className="primary small-btn" onClick={onAccept}>Aceitar</button>
            <button type="button" className="ghost small-btn" onClick={onDiscard}>Descartar</button>
          </div>
        </div>
      )}
      <div className="ppt-meta">
        <input value={get('pos')} onChange={(e) => set('pos', e.target.value)} placeholder={`Posição: ${auto.pos} (estimativa)`} title="A FPB não publica a posição: a sugestão é estimada pelos números e pela altura" />
        <input value={get('height')} onChange={(e) => set('height', e.target.value)} placeholder={auto.height || "Altura (ex: 1.91 m / 6'3\")"} title="Altura da FPB (vazio = usa esta)" />
        <input value={get('nat')} onChange={(e) => set('nat', e.target.value)} placeholder={auto.nat || 'Nacionalidade'} title="Nacionalidade da FPB (vazio = usa esta)" />
      </div>
      <label className="small">Player profile</label>
      <SuggestField value={get('profile')} suggestion={plan.profile.join('\n')} onChange={(v) => set('profile', v)} />
      <label className="small">How to defend</label>
      <SuggestField value={get('defend')} suggestion={plan.defend.join('\n')} onChange={(v) => set('defend', v)} />
      <label className="small">How to attack</label>
      <SuggestField value={get('attack')} suggestion={plan.attack.join('\n')} onChange={(v) => set('attack', v)} />
      <label className="small">Mensagem-chave (faixa vermelha)</label>
      <SuggestField value={get('key')} suggestion={plan.key} onChange={(v) => set('key', v)} single />
      <p className="small muted">Um ponto por linha. Campo vazio = vai a sugestão (texto cinzento). Estatística-chave no slide: {plan.keyStat.value} {plan.keyStat.label}.</p>
      {!!data.wa?.length && (
        <div className="small muted scout-wa">
          📱 Pelo WhatsApp:
          <ul>{data.wa.slice().reverse().map((w) => <li key={w.at}>{fmtAt(w.at)} — "{w.said}"</li>)}</ul>
        </div>
      )}
    </details>
  )
}

function SuggestField({ value, suggestion, onChange, single }: { value: string; suggestion: string; onChange: (v: string) => void; single?: boolean }) {
  return (
    <div className="suggest-field">
      {single
        ? <input value={value} placeholder={suggestion} onChange={(e) => onChange(e.target.value)} />
        : <textarea rows={Math.max(2, suggestion.split('\n').length)} value={value} placeholder={suggestion} onChange={(e) => onChange(e.target.value)} />}
      {!value.trim() && suggestion && <button type="button" className="ghost small-btn" onClick={() => onChange(suggestion)}>Editar sugestão</button>}
    </div>
  )
}

// Notas: escreves no Cockpit (guardadas na base de dados); na imagem/PDF aparece o texto, sem a caixa
function NoteBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <>
      <textarea className="scout-note no-export no-print" rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {value.trim() && <p className="scout-note-print">📝 {value}</p>}
    </>
  )
}
