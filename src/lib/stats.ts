import { supabase } from './supabase'

// Estatística de jogo (FPB e FIBA → league-stats → views da migration 037). As competições nunca se misturam.
// Desvio de um jogo = z-score contra os OUTROS jogos da época (o próprio jogo não entra na média).
// Limiar do Luis: "1 em cada 5 jogos" → |z| ≥ 1,28.
export const Z_LIMIT = 1.28

export type Better = 'high' | 'low' | 'none' // o que é "melhor" para nós (none = só informativo, ex: ritmo)
// minDiff: diferença mínima para contar como destaque (evita '3 assistências vs média 1' em números pequenos)
export type Metric = { key: string; label: string; better: Better; unit?: '%' | ''; digits?: number; hint?: string; minDiff?: number }

export const TEAM_METRICS: Metric[] = [
  { key: 'pts', label: 'Pontos marcados', better: 'high', digits: 0 },
  { key: 'opp_pts', label: 'Pontos sofridos', better: 'low', digits: 0 },
  { key: 'netrtg', label: 'Net rating', better: 'high', hint: 'pontos marcados − sofridos por 100 posses' },
  { key: 'ortg', label: 'Ataque (ORtg)', better: 'high', hint: 'pontos marcados por 100 posses' },
  { key: 'drtg', label: 'Defesa (DRtg)', better: 'low', hint: 'pontos sofridos por 100 posses' },
  { key: 'poss', label: 'Ritmo (posses)', better: 'none' },
  { key: 'efg_pct', label: 'eFG%', better: 'high', unit: '%', hint: 'lançamento de campo, triplo vale 1,5' },
  { key: 'ts_pct', label: 'TS%', better: 'high', unit: '%', hint: 'eficiência incluindo lances livres' },
  { key: 'fg2_pct', label: '2 pts %', better: 'high', unit: '%' },
  { key: 'fg3_pct', label: '3 pts %', better: 'high', unit: '%' },
  { key: 'fg3a_rate', label: 'Taxa de triplos', better: 'none', unit: '%', hint: '% dos lançamentos que são triplos' },
  { key: 'ft_pct', label: 'Lances livres %', better: 'high', unit: '%' },
  { key: 'ft_rate', label: 'Idas à linha (FT rate)', better: 'high', unit: '%', hint: 'LL tentados / lançamentos de campo' },
  { key: 'tov_pct', label: 'Perdas (TOV%)', better: 'low', unit: '%', hint: 'perdas por 100 posses' },
  { key: 'orb_pct', label: 'Ressalto ofensivo %', better: 'high', unit: '%' },
  { key: 'drb_pct', label: 'Ressalto defensivo %', better: 'high', unit: '%' },
  { key: 'ast_pct', label: 'Assistências %', better: 'high', unit: '%', hint: '% dos cestos assistidos' },
  { key: 'ast_tov', label: 'Assist./perdas', better: 'high', digits: 2 },
  { key: 'stl_pct', label: 'Roubos %', better: 'high', unit: '%', hint: 'roubos por 100 posses' },
  { key: 'opp_efg_pct', label: 'eFG% adversário', better: 'low', unit: '%' },
  { key: 'opp_tov_pct', label: 'Perdas forçadas %', better: 'high', unit: '%' },
  { key: 'opp_ft_rate', label: 'FT rate adversário', better: 'low', unit: '%' },
]

export const PLAYER_METRICS: Metric[] = [
  { key: 'minutes', label: 'Min', better: 'none', digits: 0, minDiff: 5 },
  { key: 'pts', label: 'Pts', better: 'high', digits: 0, minDiff: 5 },
  { key: 'trb', label: 'Res', better: 'high', digits: 0, minDiff: 3 },
  { key: 'ast', label: 'Ast', better: 'high', digits: 0, minDiff: 3 },
  { key: 'tov', label: 'Perd', better: 'low', digits: 0, minDiff: 2 },
  { key: 'ts_pct', label: 'TS%', better: 'high', digits: 0, minDiff: 10 },
  { key: 'usg_pct', label: 'USG%', better: 'none', digits: 0 },
  { key: 'plus_minus', label: '+/−', better: 'high', digits: 0, minDiff: 8 },
  { key: 'val', label: 'Val', better: 'high', digits: 0, minDiff: 6 },
]

// Competições importadas. Na Liga mostra-se a jornada; a FIBA Europe Cup não tem jornada, por isso mostra-se a data.
export const LIGA = 11440
export const FEC = 209129
export type Comp = { id: number; name: string; short: string; inComp: string; inCompEn: string; source: string }
const COMPS: Record<number, Comp> = {
  [LIGA]: { id: LIGA, name: 'Liga Betclic', short: 'Liga', inComp: 'na liga', inCompEn: 'in the league', source: 'FPB' },
  [FEC]: { id: FEC, name: 'FIBA Europe Cup', short: 'Europe Cup', inComp: 'na Europe Cup', inCompEn: 'in the Europe Cup', source: 'FIBA' },
}
export const compOf = (id: unknown): Comp => COMPS[Number(id)] ?? COMPS[LIGA]
const dayMonth = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '?')
// "J10" na Liga, "07/10" na Europe Cup
export const roundLabel = (g: Row | GameInfo, prefix = 'J') =>
  Number(g.competition) === FEC ? dayMonth(String(g.game_date ?? '') || null) : `${prefix}${g.round ?? '?'}`
// Pontos fortes / fracos: melhor e pior quarto das equipas (top 3 e 10.º–12.º numa liga de 12)
export const topCut = (teams: number) => Math.max(1, Math.round(teams / 4))
export const lowCut = (teams: number) => teams - topCut(teams) + 1

// Linhas das views (os números podem vir como number ou string)
export type Row = Record<string, unknown>
export const n = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}

export type Dev = { value: number | null; mean: number | null; z: number | null; games: number }

// z do jogo contra os outros jogos (pelo menos 3, desvio-padrão > 0)
export function deviation(current: number | null, others: (number | null)[]): Dev {
  const xs = others.filter((x): x is number => x != null)
  if (current == null || xs.length < 3) return { value: current, mean: xs.length ? avg(xs) : null, z: null, games: xs.length }
  const m = avg(xs)
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
  return { value: current, mean: m, z: sd > 0 ? (current - m) / sd : null, games: xs.length }
}
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

// z orientado: positivo = melhor para nós (para "none" mantém o sinal original)
// Desvio que conta: |z| ≥ 1,28 e, se houver, diferença mínima em relação à média
export const isFlag = (d: Dev, m: Metric) =>
  d.z != null && Math.abs(d.z) >= Z_LIMIT && (m.minDiff == null || d.mean == null || Math.abs((d.value ?? 0) - d.mean) >= m.minDiff)

export const goodZ = (z: number, better: Better) => (better === 'low' ? -z : z)

// Tendência (mesmas regras da mensagem do WhatsApp, em league-stats): média dos últimos 3 jogos a ≥ 1 desvio-padrão
// dos jogos anteriores, com os 3 do mesmo lado. Precisa de ≥ 6 jogos. A série vem por data, o último é o jogo do relatório.
export const TREND_PLAYER_KEYS = ['minutes', 'pts', 'ts_pct', 'tov']
export type Trend = { z: number; last: number; before: number }
export function trendOf(series: (number | null)[], m: Metric): Trend | null {
  const xs = series.filter((x): x is number => x != null)
  if (xs.length < 6) return null
  const last3 = xs.slice(-3), prior = xs.slice(0, -3)
  const before = avg(prior), last = avg(last3)
  const sd = Math.sqrt(prior.reduce((a, x) => a + (x - before) ** 2, 0) / (prior.length - 1))
  if (!(sd > 0)) return null
  const z = (last - before) / sd
  if (Math.abs(z) < 1 || !last3.every((x) => Math.sign(x - before) === Math.sign(z))) return null
  if (m.minDiff != null && Math.abs(last - before) < m.minDiff) return null
  return { z, last, before }
}

export function fmt(v: number | null, m: Metric, locale = 'pt-PT') {
  if (v == null) return '–'
  const d = m.digits ?? 1
  const r = Number(v.toFixed(d)) || 0 // sem '-0'
  return r.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d }) + (m.unit ?? '')
}

export type GameInfo = {
  id: string; fpb_id: number; competition: number; season: string; round: number | null; game_date: string | null; venue: string | null; periods: { p: string; home: number; away: number }[]
  home_pts: number; away_pts: number; home: { id: string; name: string; short_name: string | null }; away: { id: string; name: string; short_name: string | null }
}

export async function loadOwnTeam() {
  const { data, error } = await supabase.from('stat_teams').select('id, name').eq('is_own', true).limit(1).maybeSingle()
  if (error) throw error
  return data as { id: string; name: string } | null
}

export async function loadReportData(teamId: string) {
  const [g, t, p, s, pl] = await Promise.all([
    supabase.from('stat_games')
      .select('id, fpb_id, competition, season, round, game_date, venue, periods, home_pts, away_pts, home:home_team_id(id, name, short_name), away:away_team_id(id, name, short_name)')
      .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`).order('game_date', { ascending: false }),
    supabase.from('stat_team_game_adv').select('*').eq('team_id', teamId),
    supabase.from('stat_player_game_adv').select('*').eq('team_id', teamId),
    supabase.from('stat_team_season').select('*'),
    supabase.from('stat_players').select('id, name, person:person_id(name)').eq('team_id', teamId),
  ])
  const err = g.error ?? t.error ?? p.error ?? s.error ?? pl.error
  if (err) throw err
  // Nome no sistema (ex: "Geno") quando o jogador está ligado a um atleta
  const nick = new Map<string, string>()
  for (const x of (pl.data ?? []) as unknown as { id: string; name: string; person: { name: string } | null }[]) {
    if (x.person?.name) nick.set(x.id, x.person.name)
  }
  return {
    games: (g.data ?? []) as unknown as GameInfo[],
    teamRows: (t.data ?? []) as Row[],
    playerRows: (p.data ?? []) as Row[],
    season: (s.data ?? []) as Row[],
    nick,
  }
}

// Posição na liga (época): coluna rk_* da view stat_team_season
export const RANKS: { rk: string; key: string; label: string; m: Metric }[] = [
  { rk: 'rk_netrtg', key: 'netrtg', label: 'Net rating', m: { key: 'netrtg', label: '', better: 'high' } },
  { rk: 'rk_ortg', key: 'ortg', label: 'Ataque', m: { key: 'ortg', label: '', better: 'high' } },
  { rk: 'rk_drtg', key: 'drtg', label: 'Defesa', m: { key: 'drtg', label: '', better: 'low' } },
  { rk: 'rk_pace', key: 'pace', label: 'Ritmo', m: { key: 'pace', label: '', better: 'none' } },
  { rk: 'rk_efg', key: 'efg_pct', label: 'eFG%', m: { key: 'efg_pct', label: '', better: 'high', unit: '%' } },
  { rk: 'rk_tov', key: 'tov_pct', label: 'Perdas', m: { key: 'tov_pct', label: '', better: 'low', unit: '%' } },
  { rk: 'rk_orb', key: 'orb_pct', label: 'Res. ofensivo', m: { key: 'orb_pct', label: '', better: 'high', unit: '%' } },
  { rk: 'rk_drb', key: 'drb_pct', label: 'Res. defensivo', m: { key: 'drb_pct', label: '', better: 'high', unit: '%' } },
  { rk: 'rk_ftr', key: 'ft_rate', label: 'Idas à linha', m: { key: 'ft_rate', label: '', better: 'high', unit: '%' } },
  { rk: 'rk_fg3', key: 'fg3_pct', label: '3 pts %', m: { key: 'fg3_pct', label: '', better: 'high', unit: '%' } },
  { rk: 'rk_ast', key: 'ast_pct', label: 'Assistências %', m: { key: 'ast_pct', label: '', better: 'high', unit: '%' } },
  { rk: 'rk_opp_efg', key: 'opp_efg_pct', label: 'eFG% adversário', m: { key: 'opp_efg_pct', label: '', better: 'low', unit: '%' } },
  { rk: 'rk_opp_tov', key: 'opp_tov_pct', label: 'Perdas forçadas', m: { key: 'opp_tov_pct', label: '', better: 'high', unit: '%' } },
]

// ---------- Scouting do adversário ----------
// comps: competições em que a equipa tem jogos importados
export type Team = { id: string; name: string; short_name: string | null; is_own: boolean; comps: number[] }
export type NextGame = { teamId: string; comp: number; title: string; start_at: string; home: boolean | null; round: number | null }

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ')

// Que equipa é o adversário de um evento da agenda (ex: "J10: x VITORIA (C)", "J12: x SCP (F)")
export function teamFromTitle(title: string, teams: Team[]): Team | null {
  const after = plain(title.split(/\bx\b/i).slice(1).join(' ') || title)
  const words = after.split(/\s+/).filter((w) => w.length >= 3 && !['casa', 'fora'].includes(w))
  // A equipa com mais palavras em comum (ex: "LANDAU LIONS" não é "Lions de Geneve")
  const score = (t: Team) => words.filter((w) =>
    (t.short_name && plain(t.short_name).trim() === w) ||
    plain(t.name).split(/\s+/).some((tw) => tw.length >= 4 && (tw.startsWith(w) || w.startsWith(tw))),
  ).length
  const best = teams.filter((t) => !t.is_own).map((t) => ({ t, s: score(t) })).sort((a, b) => b.s - a.s)[0]
  return best?.s ? best.t : null
}

// Próximos jogos na agenda (Liga: "J<n>: …"; Europe Cup: "FEC: …"), com o adversário reconhecido
export async function loadNextGames(teams: Team[]): Promise<NextGame[]> {
  const { data, error } = await supabase.from('events').select('title, start_at, status')
    .eq('event_type', 'Game').neq('status', 'Cancelled').gte('start_at', new Date(Date.now() - 6 * 3_600_000).toISOString())
    .order('start_at').limit(20)
  if (error) throw error
  // Jornada de um jogo da Liga que mudou de data: o evento novo pode vir sem "J<n>:" (ex: "Jogo: x Sporting CP (F)");
  // a jornada vem do evento cancelado com o mesmo adversário
  const { data: old } = await supabase.from('events').select('title').eq('event_type', 'Game').eq('status', 'Cancelled')
    .gte('start_at', new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(40)
  return (data ?? []).flatMap((e) => {
    const clean = e.title.replace(/\b(FEC|FIBA|Europe|Cup|Jogo)\b/gi, ' ')
    const fec = /\bFEC\b|\bFIBA\b|europe cup/i.test(e.title)
    // Sem "J<n>:" nem Europe Cup: se o adversário é uma equipa da Liga, é jogo da Liga
    const comp = /^\s*J\s*\d+/i.test(e.title) ? LIGA : fec ? FEC : teamFromTitle(clean, teams.filter((x) => x.comps.includes(LIGA))) ? LIGA : null
    if (!comp) return []
    const t = teamFromTitle(clean, teams.filter((x) => x.comps.includes(comp)))
    if (!t) return []
    const side = e.title.match(/\((C|F)\)\s*$/i)?.[1]?.toUpperCase()
    let round = comp === LIGA ? Number(e.title.match(/J\s*(\d+)/i)?.[1]) || null : null
    if (comp === LIGA && !round) {
      const was = (old ?? []).find((o) => /^\s*J\s*\d+/i.test(o.title) && teamFromTitle(o.title, teams.filter((x) => x.comps.includes(LIGA)))?.id === t.id)
      round = was ? Number(was.title.match(/J\s*(\d+)/i)?.[1]) || null : null
    }
    return [{ teamId: t.id, comp, title: e.title, start_at: e.start_at, home: side ? side === 'C' : null, round }]
  })
}

export async function loadTeams(): Promise<Team[]> {
  const [t, s] = await Promise.all([
    supabase.from('stat_teams').select('id, name, short_name, is_own').order('name'),
    supabase.from('stat_team_season').select('team_id, competition'),
  ])
  const err = t.error ?? s.error
  if (err) throw err
  const comps = new Map<string, number[]>()
  for (const r of (s.data ?? []) as { team_id: string; competition: number }[]) comps.set(r.team_id, [...new Set([...(comps.get(r.team_id) ?? []), r.competition])])
  return ((t.data ?? []) as Omit<Team, 'comps'>[]).map((x) => ({ ...x, comps: comps.get(x.id) ?? [] }))
}

export const SEASON_EXTRA_COLS = 'team_id, opponent_id, season, competition, tov, blk, fg2m, fg2a, fg3a'

// Fotografia do jogador para o PowerPoint: a cópia no Storage (migration 041), em data URL com o tamanho original.
// (A FPB não deixa o browser descarregar a imagem diretamente.) null se não houver ou falhar.
export async function loadPlayerPhoto(path: string | null): Promise<{ data: string; w: number; h: number } | null> {
  if (!path) return null
  try {
    const { data: blob, error } = await supabase.storage.from('player-photos').download(path)
    if (error || !blob) return null
    const bmp = await createImageBitmap(blob)
    const size = { w: bmp.width, h: bmp.height }
    bmp.close()
    const data = await new Promise<string>((ok, fail) => {
      const r = new FileReader()
      r.onload = () => ok(String(r.result))
      r.onerror = () => fail(r.error)
      r.readAsDataURL(blob)
    })
    return { data, ...size }
  } catch {
    return null
  }
}

export async function loadScoutData(teamId: string, competition: number) {
  const [g, t, p, s, pl, all] = await Promise.all([
    supabase.from('stat_games').select('id, competition, round, game_date, home_team_id, away_team_id, home_pts, away_pts, home:home_team_id(name, short_name), away:away_team_id(name, short_name)')
      .eq('competition', competition).or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`).order('game_date'),
    supabase.from('stat_team_game_adv').select('*').eq('team_id', teamId).eq('competition', competition),
    supabase.from('stat_player_game_adv').select('*').eq('team_id', teamId).eq('competition', competition),
    supabase.from('stat_team_season').select('*').eq('competition', competition),
    // altura e nacionalidade (migration 040) e fotografia (041); sem elas, só id e nome
    supabase.from('stat_players').select('id, name, team_id, height_cm, nationality, photo_url, photo_path').eq('team_id', teamId)
      .then((r) => (r.error ? supabase.from('stat_players').select('id, name, team_id, height_cm, nationality').eq('team_id', teamId) : r))
      .then((r) => (r.error ? supabase.from('stat_players').select('id, name, team_id').eq('team_id', teamId) : r)),
    supabase.from('stat_team_game_adv').select(SEASON_EXTRA_COLS).eq('competition', competition),
  ])
  const err = g.error ?? t.error ?? p.error ?? s.error ?? pl.error ?? all.error
  if (err) throw err
  // O que a view da época não tem: perdas forçadas por jogo (= perdas dos adversários), desarmes e triplos tentados
  // por jogo e 2 pts % (pelos totais) — usados no "us vs them" e no PowerPoint
  type Acc = { games: number; tov: number; blk: number; fg2m: number; fg2a: number; fg3a: number }
  const acc = new Map<string, Acc>()
  const add = (k: string, f: (a: Acc) => void) => {
    const a = acc.get(k) ?? { games: 0, tov: 0, blk: 0, fg2m: 0, fg2a: 0, fg3a: 0 }
    f(a)
    acc.set(k, a)
  }
  for (const r of (all.data ?? []) as Row[]) {
    add(`opp|${r.opponent_id}|${r.season}|${r.competition}`, (a) => { a.games++; a.tov += n(r.tov) ?? 0 })
    add(`own|${r.team_id}|${r.season}|${r.competition}`, (a) => {
      a.games++; a.blk += n(r.blk) ?? 0; a.fg2m += n(r.fg2m) ?? 0; a.fg2a += n(r.fg2a) ?? 0; a.fg3a += n(r.fg3a) ?? 0
    })
  }
  const season = ((s.data ?? []) as Row[]).map((r) => {
    const k = `${r.team_id}|${r.season}|${r.competition}`
    const o = acc.get(`opp|${k}`), m = acc.get(`own|${k}`)
    return {
      ...r,
      opp_tov: o?.games ? o.tov / o.games : null,
      blk: m?.games ? m.blk / m.games : null,
      fg3a: m?.games ? m.fg3a / m.games : null,
      fg2_pct: m?.fg2a ? (100 * m.fg2m) / m.fg2a : null,
    } as Row
  })
  return {
    games: (g.data ?? []) as unknown as (Row & { home: { name: string; short_name: string | null }; away: { name: string; short_name: string | null } })[],
    teamRows: (t.data ?? []) as Row[],
    playerRows: (p.data ?? []) as Row[],
    season,
    current: new Set(((pl.data ?? []) as { id: string }[]).map((x) => x.id)), // jogadores cuja equipa atual é esta
    bio: new Map(((pl.data ?? []) as { id: string; height_cm?: number | null; nationality?: string | null; photo_url?: string | null; photo_path?: string | null }[])
      .map((x) => [x.id, { height_cm: x.height_cm ?? null, nationality: x.nationality ?? null, photo_url: x.photo_url ?? null, photo_path: x.photo_path ?? null }])),
  }
}
