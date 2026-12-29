// Carga externa (GPS Kinexon) de um atleta: sessões (tabela gps_sessions, migration 045), semanas, rácio de carga
// e queixas de saúde do mesmo atleta para pôr no tempo.
import { supabase } from './supabase'

export type GpsSession = {
  id: string
  started_at: string
  session_date: string
  kind: 'training' | 'game'
  md: string | null
  activity: string
  opponent: string | null
  minutes: number | null
  distance: number | null
  dist_per_min: number | null
  hsr: number | null
  vhsr: number | null
  jumps: number | null
  sprints: number | null
  acc_hi: number | null
  decelerations: number | null
  aal: number | null
  max_speed: number | null
  sprints_hi: number | null // só no print diário (limiar mais alto)
  decels_hi: number | null // só no print diário (limiar mais alto)
  source: 'xlsx' | 'print'
  intensity_pct: number | null // % da intensidade do atleta em jogo (migrations 046 e 054)
  color: SessionColor | null
  // face ao mesmo dia do microciclo (migration 067): % do MD típico do atleta (own) ou da equipa (team)
  md_vol_pct?: number | null
  md_int_pct?: number | null
  md_ref?: 'own' | 'team' | null
  md_ref_n?: number | null
}

export type SessionColor = 'red' | 'orange' | 'yellow' | 'green' | 'moderate' | 'game'
// As cores do treino (quadrantes volume × intensidade, sempre face ao próprio atleta na época)
export const COLORS: Record<SessionColor, { label: string; short: string; desc: string }> = {
  red: { label: 'Vermelho', short: 'V', desc: 'volume alto · intensidade alta' },
  orange: { label: 'Laranja', short: 'L', desc: 'volume baixo/moderado · intensidade alta' },
  yellow: { label: 'Amarelo', short: 'A', desc: 'volume alto · intensidade baixa/moderada' },
  green: { label: 'Verde (recuperação)', short: 'R', desc: 'volume e intensidade baixos' },
  moderate: { label: 'Moderado', short: 'M', desc: 'volume e intensidade moderados' },
  game: { label: 'Jogo', short: 'J', desc: 'jogo' },
}

// Sessões sem GPS (migration 051): estimadas (jogos e treinos fora) ou em falta (sem base para estimar)
export type Estimate = {
  person_id: string
  session_date: string
  kind: 'training' | 'game'
  away: boolean
  label: string
  status: 'estimated' | 'missing'
  minutes: number | null
  aal: number | null
  jumps: number | null
  hsr: number | null
  distance: number | null
  basis: string
}

export type GpsAlert = { person_id: string; person_name: string; ref_date: string; level: 'red' | 'yellow'; rule: string; message: string; health: string | null }

export type HealthMark = { id: string; title: string; day: string; status: string }

export type Week = {
  start: string // segunda-feira (AAAA-MM-DD)
  sessions: GpsSession[]
  games: number
  aal: number
  jumps: number
  distance: number
  hsr: number
  ratioAal: number | null // carga da semana ÷ média das 4 semanas anteriores com dados
  ratioJumps: number | null
  marks: HealthMark[]
  estimated: number // sessões estimadas incluídas nos totais
  missing: number // sessões sem dados nem estimativa
}

const COLS_046 = ', intensity_pct, color'
const COLS_067 = ', md_vol_pct, md_int_pct, md_ref, md_ref_n'
const COLS = 'id, started_at, session_date, kind, md, activity, opponent, minutes, distance, dist_per_min, hsr, vhsr, jumps, sprints, acc_hi, decelerations, aal, max_speed, sprints_hi, decels_hi, source'

// null quando a tabela ainda não existe (migration por correr) ou não há dados
export async function loadGps(personId: string): Promise<GpsSession[] | null> {
  const rows = await selectSessions((q) => q.eq('person_id', personId))
  return rows
}

export type TeamSession = GpsSession & { person_id: string; person_name: string }

// Todas as sessões de todos os atletas (separador Carga externa)
export async function loadAllGps(): Promise<TeamSession[] | null> {
  // só atletas ativos (quem saiu da equipa fica com o histórico no perfil, mas sai da equipa e do formulário)
  return (await selectSessions((q) => q.eq('people.active', true), ', person_id, people!inner ( name, active )')) as TeamSession[] | null
}

// Com as colunas da 046 se já existirem; senão sem elas (a migration pode ainda não ter corrido)
async function selectSessions(filter: (q: any) => any, extra = ''): Promise<GpsSession[] | null> {
  for (const cols of [COLS + COLS_046 + COLS_067 + extra, COLS + COLS_046 + extra, COLS + extra]) {
    const { data, error } = await filter(supabase.from('gps_sessions').select(cols)).order('started_at')
    if (error) continue
    return (data ?? []).map((s: any) => {
      const o = { ...s, person_name: s.people?.name }
      delete o.people
      for (const k of ['minutes', 'distance', 'dist_per_min', 'hsr', 'vhsr', 'aal', 'max_speed', 'intensity_pct', 'md_vol_pct', 'md_int_pct']) o[k] = o[k] == null ? null : Number(o[k])
      o.color = o.color ?? null
      return o as GpsSession
    })
  }
  return null
}

// Alertas (regras na migration 046); [] se a migration ainda não correu
export async function loadAlerts(personId?: string): Promise<GpsAlert[]> {
  const { data, error } = await supabase.rpc('gps_alerts', personId ? { p_person: personId } : {})
  if (error) return []
  return ((data ?? []) as GpsAlert[]).sort((a, b) => Number(b.level === 'red') - Number(a.level === 'red'))
}

// Estimativas das sessões sem GPS; [] se a migration 051 ainda não correu
export async function loadEstimates(personId?: string): Promise<Estimate[]> {
  const { data, error } = await supabase.rpc('gps_estimates', personId ? { p_person: personId } : {})
  if (error) return []
  return ((data ?? []) as any[]).map((e) => {
    const o = { ...e }
    for (const k of ['minutes', 'aal', 'jumps', 'hsr', 'distance']) o[k] = o[k] == null ? null : Number(o[k])
    return o as Estimate
  })
}

// Minutos escritos à mão (jogos europeus…); 0 = não jogou; null = volta à estimativa automática
export async function saveMinutes(e: Pick<Estimate, 'person_id' | 'session_date' | 'kind'>, minutes: number | null): Promise<string | null> {
  const key = { person_id: e.person_id, session_date: e.session_date, kind: e.kind }
  const { error } =
    minutes == null
      ? await supabase.from('gps_minutes').delete().match(key)
      : await supabase.from('gps_minutes').upsert({ ...key, minutes }, { onConflict: 'person_id,session_date,kind' })
  return error?.message ?? null
}

// Treino sem GPS (migration 063): minutos e cor para cada atleta; quem não treinou fica com 0. A estimativa de carga usa o
// treino típico dessa cor do atleta (ou da equipa). remove = apaga o que foi indicado para esse dia.
export async function saveNoGpsTraining(day: string, minutes: number, color: SessionColor, note: string, present: string[], absent: string[]): Promise<string | null> {
  const rows = [
    ...present.map((person_id) => ({ person_id, session_date: day, kind: 'training', minutes, color, note: note || null })),
    ...absent.map((person_id) => ({ person_id, session_date: day, kind: 'training', minutes: 0, color, note: note || null })),
  ]
  const { error } = await supabase.from('gps_minutes').upsert(rows, { onConflict: 'person_id,session_date,kind' })
  return error ? (/color/.test(error.message) ? 'Falta correr a migração 063 no Supabase.' : error.message) : null
}
export async function removeNoGpsTraining(day: string): Promise<string | null> {
  const { error } = await supabase.from('gps_minutes').delete().eq('session_date', day).eq('kind', 'training').not('color', 'is', null)
  return error?.message ?? null
}

type Load = { session_date: string; kind: 'training' | 'game'; aal: number | null; jumps: number | null }
const estimated = (e: Estimate[]) => e.filter((x) => x.status === 'estimated')

// Últimos 7 dias até ao dia d vs média dos 4 blocos de 7 dias anteriores com 2 ou mais sessões (igual aos alertas)
export function rolling(measured: GpsSession[], d: string, est: Estimate[] = []) {
  const sessions: Load[] = [...measured, ...estimated(est)]
  const diff = (x: string) => Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(x + 'T12:00:00Z')) / 86_400_000)
  const acute = sessions.filter((s) => diff(s.session_date) >= 0 && diff(s.session_date) < 7)
  // sessões em falta por bloco: com 2 ou mais, o bloco não serve (nem para o rácio atual, nem para a média)
  const miss = new Map<number, number>()
  for (const e of est) {
    const n = diff(e.session_date)
    if (e.status === 'missing' && n >= 0) miss.set(Math.floor(n / 7), (miss.get(Math.floor(n / 7)) ?? 0) + 1)
  }
  const incomplete = (miss.get(0) ?? 0) >= 2
  const blocks = new Map<number, Load[]>()
  for (const s of sessions) {
    const k = Math.floor(diff(s.session_date) / 7)
    if (k >= 1 && k <= 4) blocks.set(k, [...(blocks.get(k) ?? []), s])
  }
  const b = [...blocks.entries()].filter(([k, x]) => x.length >= 2 && (miss.get(k) ?? 0) < 2).map(([, x]) => x) // menos de 2 sessões = falta de dados, não conta
  const chron = b.length >= 2 ? b.reduce((t, x) => t + sum(x, 'aal'), 0) / b.length : null
  const chronJ = b.length >= 2 ? b.reduce((t, x) => t + sum(x, 'jumps'), 0) / b.length : null
  const aal = sum(acute, 'aal')
  const jumps = sum(acute, 'jumps')
  return {
    sessions: acute,
    aal,
    jumps,
    games: acute.filter((s) => s.kind === 'game').length,
    ratio: chron && !incomplete ? aal / chron : null,
    ratioJumps: chronJ && !incomplete ? jumps / chronJ : null,
    incomplete,
    missing: miss.get(0) ?? 0,
    estimated: estimated(est).filter((e) => diff(e.session_date) >= 0 && diff(e.session_date) < 7).length,
  }
}

// Queixas/saúde do atleta (categoria Saúde, ou título com queixa/dor/lesão)
export async function loadHealthMarks(personId: string): Promise<HealthMark[]> {
  const { data } = await supabase
    .from('item_people')
    .select('items ( id, title, category, status, created_at, classification_status )')
    .eq('person_id', personId)
  return ((data ?? []) as any[])
    .map((x) => x.items)
    .filter((i) => i && i.classification_status !== 'Ignored' && (i.category === 'Saúde' || /queix|\bdor\b|dores|les[aã]o|lesion/i.test(i.title)))
    .filter((i) => !/^(controlar|falar|confirmar)\b/i.test(i.title)) // tarefas sobre a carga não são queixas
    .map((i) => ({ id: i.id, title: i.title, status: i.status, day: lisbonDay(i.created_at) }))
    .sort((a, b) => a.day.localeCompare(b.day))
}

const lisbonDay = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon' }).format(new Date(iso))

export function mondayOf(day: string): string {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

const addDays = (day: string, n: number) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const sum = <T,>(a: T[], k: keyof T) => a.reduce((s, x) => s + (Number(x[k]) || 0), 0)

// Semanas seguidas (segunda a domingo) do primeiro dado até à semana da última sessão; semanas sem dados ficam vazias
export function buildWeeks(sessions: GpsSession[], marks: HealthMark[], est: Estimate[] = []): Week[] {
  if (!sessions.length) return []
  const first = mondayOf(sessions[0].session_date)
  const last = mondayOf(sessions[sessions.length - 1].session_date)
  const weeks: Week[] = []
  for (let w = first; w <= last; w = addDays(w, 7)) {
    const ss = sessions.filter((s) => mondayOf(s.session_date) === w)
    const inWeek = est.filter((e) => mondayOf(e.session_date) === w)
    const es = estimated(inWeek)
    weeks.push({
      start: w,
      sessions: ss,
      games: ss.filter((s) => s.kind === 'game').length + es.filter((e) => e.kind === 'game').length,
      aal: Math.round(sum(ss, 'aal') + sum(es, 'aal')),
      jumps: sum(ss, 'jumps') + sum(es, 'jumps'),
      distance: sum(ss, 'distance') + sum(es, 'distance'),
      hsr: sum(ss, 'hsr') + sum(es, 'hsr'),
      estimated: es.length,
      missing: inWeek.length - es.length,
      ratioAal: null,
      ratioJumps: null,
      marks: marks.filter((m) => mondayOf(m.day) === w),
    })
  }
  // Rácio: semana ÷ média das 4 semanas anteriores com 2 ou mais sessões (menos = falta de registo, não descanso)
  const count = (w: Week) => w.sessions.length + w.estimated
  weeks.forEach((wk, i) => {
    if (!count(wk) || wk.missing >= 2) return
    const prev = weeks.slice(0, i).filter((x) => count(x) >= 2 && x.missing < 2).slice(-4)
    if (prev.length < 2) return
    const ca = prev.reduce((s, x) => s + x.aal, 0) / prev.length
    const cj = prev.reduce((s, x) => s + x.jumps, 0) / prev.length
    wk.ratioAal = ca ? wk.aal / ca : null
    wk.ratioJumps = cj ? wk.jumps / cj : null
  })
  return weeks
}

export type RatioLevel = { cls: string; label: string }
export function ratioLevel(r: number | null, incomplete = false): RatioLevel {
  if (incomplete) return { cls: 'neutral', label: 'Dados incompletos' }
  if (r == null) return { cls: 'neutral', label: 'Sem base' }
  if (r < 0.8) return { cls: 'low', label: 'Abaixo do habitual' }
  if (r <= 1.3) return { cls: 'ok', label: 'Normal' }
  if (r <= 1.5) return { cls: 'high', label: 'Subida brusca' }
  return { cls: 'very-high', label: 'Subida muito brusca' }
}

// Métricas para as tabelas (todas as que existem na exportação)
export const METRICS: { key: keyof GpsSession; label: string; dec?: number }[] = [
  { key: 'minutes', label: 'Minutos' },
  { key: 'distance', label: 'Distância (m)' },
  { key: 'dist_per_min', label: 'm/min' },
  { key: 'hsr', label: '> 18 km/h (m)' },
  { key: 'vhsr', label: '> 21 km/h (m)' },
  { key: 'jumps', label: 'Saltos' },
  { key: 'sprints', label: 'Sprints' },
  { key: 'acc_hi', label: 'Acelerações > 3 m/s²' },
  { key: 'decelerations', label: 'Travagens' },
  { key: 'aal', label: 'Carga (AAL)' },
  { key: 'max_speed', label: 'Velocidade máx. (km/h)', dec: 1 },
  { key: 'sprints_hi', label: 'Sprints intensos (print)' },
  { key: 'decels_hi', label: 'Travagens intensas (print)' },
]

export function avg(a: GpsSession[], k: keyof GpsSession): number | null {
  const v = a.map((x) => x[k]).filter((x): x is number => typeof x === 'number')
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null
}

// Ordem dos dias de jogo: MD-5 … MD-1, MD (treino no dia do jogo), MD+1, MD+2, sem etiqueta
export function mdOrder(md: string | null): number {
  if (!md) return 99
  if (md === 'MD') return 0
  const n = Number(md.slice(2))
  return n < 0 ? n : 10 + n
}

export const fmtNum = (v: number | null, dec = 0) =>
  v == null ? '–' : v.toLocaleString('pt-PT', { minimumFractionDigits: dec, maximumFractionDigits: dec })
