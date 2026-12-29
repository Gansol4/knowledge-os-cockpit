import { supabase } from './supabase'
import * as G from './gps'

// Relatório de carga para partilhar (dia ou semana): curto, só dados de GPS/carga — nunca saúde, psicologia ou scouting.
// Compara cada atleta com ele próprio (mesmo dia do microciclo, semanas anteriores) e mostra só o que sai do habitual.

export type ReportLine = { id: string; text: string; on: boolean; weight: number }
export type StripDay = { label: string; tag: string; color: G.SessionColor | null }
export type Report = {
  kind: 'day' | 'week'
  title: string
  subtitle: string
  headline: string
  tone: 'up' | 'down' | 'normal'
  facts: string
  strip?: StripDay[]
  section: string
  lines: ReportLine[]
  empty: string
  closing: string
  footnote: string
}

export type GameEvent = { day: string; opponent: string }

const fmtDm = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit' })
export const dm = (d: string) => fmtDm.format(new Date(d + 'T12:00:00'))
const wd = (d: string) => ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(d + 'T12:00:00').getDay()]
const addDays = (day: string, n: number) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000)
const median = (a: number[]) => {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const pct = (r: number) => `${r >= 1 ? '+' : '−'}${Math.abs(Math.round((r - 1) * 100))}%`
const first = (name: string) => name

// "POVOA" → "Povoa"; nomes já com minúsculas ficam como estão
const title = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : s)

// Jogos da agenda (não cancelados) num intervalo; o adversário sai do título ("J13: x Porto (C)", "Jogo: x Sporting CP (F)")
export async function loadGames(from: string, to: string): Promise<GameEvent[]> {
  const { data } = await supabase.from('events').select('title, start_at, status').eq('event_type', 'Game').neq('status', 'Cancelled')
    .gte('start_at', from + 'T00:00:00Z').lte('start_at', to + 'T23:59:59Z').order('start_at')
  return ((data ?? []) as { title: string; start_at: string }[]).map((e) => {
    const t = e.title.replace(/^\s*(J\s*\d+|Jogo( FIBA Europe Cup)?|FEC)\s*:\s*/i, '').replace(/\s*\((C|F)\)\s*$/i, '')
    const opp = t.split(/\s+(?:x|vs\.?)\s+/i).map((x) => x.trim()).filter((x) => x && !/benfica/i.test(x))[0] ?? t.replace(/^x\s+/i, '')
    return { day: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon' }).format(new Date(e.start_at)), opponent: title(opp.replace(/^x\s+/i, '')) }
  })
}

// ---------- Dia ----------

export function dayReport(all: G.TeamSession[], day: string, games: GameEvent[]): Report {
  const today = all.filter((s) => s.session_date === day)
  const isGame = today.some((s) => s.kind === 'game')
  const next = games.find((g) => g.day > day)
  const md = today.find((s) => s.md)?.md ?? null
  const mins = median(today.map((s) => s.minutes ?? 0).filter((m) => m > 0))
  const subtitle = next && daysBetween(day, next.day) <= 7 ? `Próximo jogo: ${wd(next.day)} ${dm(next.day)} vs ${next.opponent}` : ''
  const lines: ReportLine[] = []
  let headline = ''
  let tone: Report['tone'] = 'normal'

  if (isGame) {
    const g = today.filter((s) => s.kind === 'game')
    const opp = games.find((x) => x.day === day)?.opponent ?? g[0].opponent ?? g[0].activity.replace(/\s*\(resumo da equipa\)/, '')
    // carga de jogo de cada atleta face aos outros jogos dele (mais de 15 min)
    const rs: number[] = []
    for (const s of g) {
      const prev = all.filter((x) => x.person_id === s.person_id && x.kind === 'game' && x.id !== s.id && (x.minutes ?? 0) > 15 && x.aal)
      if (prev.length < 3 || !s.aal) continue
      const r = s.aal / (prev.reduce((t, x) => t + (x.aal ?? 0), 0) / prev.length)
      rs.push(r)
      if (r >= 1.2) lines.push({ id: s.id, text: `${first(s.person_name)}: carga ${pct(r)} face a um jogo normal dele (${G.fmtNum(s.minutes)} min)`, on: true, weight: r })
    }
    const r = median(rs)
    tone = r && r >= 1.1 ? 'up' : r && r <= 0.9 ? 'down' : 'normal'
    headline = r == null ? `Jogo vs ${opp}` : tone === 'up' ? `Jogo mais exigente do que o habitual: carga ${pct(r)}` : tone === 'down' ? `Jogo menos exigente do que o habitual: carga ${pct(r)}` : 'Jogo com a carga habitual'
    const hours = [...g].sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0)).slice(0, 3)
    return finish({
      kind: 'day', title: `SL Benfica · Jogo ${dm(day)} vs ${opp}`, subtitle, headline, tone,
      facts: `${g.length} atletas com GPS · mais minutos: ${hours.map((s) => `${first(s.person_name)} ${G.fmtNum(s.minutes)}′`).join(', ')}`,
      section: 'Fora do habitual', lines, empty: 'Ninguém fora do habitual.',
      closing: closingAfter(day, games, tone, true),
      footnote: 'Carga = Accumulated Acceleration Load (Kinexon), face à média dos jogos de cada atleta com mais de 15 minutos.',
    })
  }

  const tr = today.filter((s) => s.kind === 'training')
  const vols = tr.map((s) => s.md_vol_pct).filter((v): v is number => v != null)
  const ints = tr.map((s) => s.md_int_pct).filter((v): v is number => v != null)
  const mv = median(vols), mi = median(ints)
  if (md && mv != null && mi != null) {
    const up = mv >= 110 || mi >= 110, down = mv <= 90 || mi <= 90
    tone = up && !down ? 'up' : down && !up ? 'down' : 'normal'
    const nums = `volume ${pct(mv / 100)}, intensidade ${pct(mi / 100)}`
    headline = tone === 'up' ? `Mais pesado do que um ${md} normal: ${nums}` : tone === 'down' ? `Mais leve do que um ${md} normal: ${nums}` : `Dentro de um ${md} normal (${nums})`
  } else {
    const red = tr.filter((s) => s.color === 'red').length
    headline = `Treino ${md ?? ''} · ${red ? `${red} atleta${red > 1 ? 's' : ''} com treino vermelho` : 'sem treinos vermelhos'}`.replace('  ', ' ')
  }
  for (const s of tr) {
    const v = s.md_vol_pct, i = s.md_int_pct
    if (v == null || i == null || !s.md) continue
    const hi = [v >= 115 && `volume ${G.fmtNum(v)}%`, i >= 115 && `intensidade ${G.fmtNum(i)}%`].filter(Boolean)
    const lo = [v <= 80 && `volume ${G.fmtNum(v)}%`, i <= 80 && `intensidade ${G.fmtNum(i)}%`].filter(Boolean)
    const short = s.md_ref === 'own' && (s.md_ref_n ?? 0) < 6 // poucos treinos de referência: menos peso e dito no texto
    const ref = s.md_ref === 'own' ? `do ${s.md} habitual dele${short ? ` (só ${s.md_ref_n} treinos de referência)` : ''}` : `do ${s.md} habitual da equipa`
    if (hi.length) lines.push({ id: s.id + 'h', text: `${first(s.person_name)}: ${hi.join(', ')} ${ref}`, on: true, weight: (Math.max(v, i) / 100) * (short ? 0.8 : 1) })
    else if (lo.length) lines.push({ id: s.id + 'l', text: `${first(s.person_name)}: ${lo.join(', ')} ${ref} (abaixo)`, on: false, weight: 0.5 + (100 - Math.min(v, i)) / 200 })
  }
  // 3 ou mais treinos vermelhos nos últimos 7 dias
  for (const s of tr.filter((x) => x.color === 'red')) {
    const n = all.filter((x) => x.person_id === s.person_id && x.color === 'red' && daysBetween(x.session_date, day) >= 0 && daysBetween(x.session_date, day) < 7).length
    if (n >= 3) lines.push({ id: s.id + 'r', text: `${first(s.person_name)}: ${n}.º treino vermelho em 7 dias`, on: true, weight: 1 + n / 10 })
  }
  const colors = (['red', 'orange', 'yellow', 'moderate', 'green'] as G.SessionColor[]).map((c) => [c, tr.filter((s) => s.color === c).length] as const).filter(([, n]) => n)
  return finish({
    kind: 'day', title: `SL Benfica · Treino ${dm(day)}${md ? ` · ${md}` : ''}`, subtitle, headline, tone,
    facts: `${tr.length} atletas · ${mins ? `${G.fmtNum(mins)} min` : ''}${colors.length ? ` · ${colors.map(([c, n]) => `${n} ${n === 1 || c === 'orange' ? SING[c] : SING[c] + 's'}`).join(', ')}` : ''}`,
    section: 'Fora do habitual', lines, empty: 'Ninguém fora do habitual.',
    closing: closingAfter(day, games, tone, false),
    footnote: md ? `Comparação com os outros ${md} de cada atleta nesta época (ou da equipa, quando tem poucos). Volume = distância e carga; intensidade = o mesmo por minuto.` : 'Cores: volume × intensidade, face aos treinos do próprio atleta na época.',
  })
}

const SING: Record<G.SessionColor, string> = { red: 'vermelho', orange: 'laranja', yellow: 'amarelo', moderate: 'moderado', green: 'verde', game: 'jogo' }

function closingAfter(day: string, games: GameEvent[], tone: Report['tone'], wasGame: boolean): string {
  const tomorrow = addDays(day, 1)
  const next = games.find((g) => g.day >= tomorrow)
  if (!next) return ''
  const n = daysBetween(tomorrow, next.day)
  if (n === 0) return `Amanhã é jogo (vs ${next.opponent}).`
  if (n > 5) return ''
  const mdT = `MD-${n}`
  if (wasGame) return `Amanhã: recuperação; próximo jogo a ${dm(next.day)}.`
  if (n === 1) return tone === 'up' ? `Amanhã (MD-1): sessão curta e leve, para compensar a carga de hoje.` : `Amanhã (MD-1): sessão curta e leve, para chegar fresco ao jogo.`
  if (tone === 'up') return `Amanhã (${mdT}): atenção ao volume, hoje ficou acima do habitual.`
  if (tone === 'down') return `Amanhã (${mdT}): seguir o plano; hoje ficou abaixo do habitual.`
  return `Amanhã (${mdT}): seguir o plano.`
}

// ---------- Semana (segunda a domingo) ----------

export function weekReport(all: G.TeamSession[], est: G.Estimate[], monday: string, games: GameEvent[]): Report {
  const sunday = addDays(monday, 6)
  const inWeek = all.filter((s) => s.session_date >= monday && s.session_date <= sunday)
  const people = [...new Set(inWeek.map((s) => s.person_id))]
  const weekGames = games.filter((g) => g.day >= monday && g.day <= sunday)
  const trainDays = new Set(inWeek.filter((s) => s.kind === 'training').map((s) => s.session_date)).size
  const gameDays = new Set([...inWeek.filter((s) => s.kind === 'game').map((s) => s.session_date), ...weekGames.map((g) => g.day)]).size
  const lines: ReportLine[] = []
  const vsTypical: number[] = [], vsPrev: number[] = []
  for (const pid of people) {
    const ss = all.filter((s) => s.person_id === pid)
    const name = ss[0].person_name
    const weeks = G.buildWeeks(ss, [], est.filter((e) => e.person_id === pid))
    const i = weeks.findIndex((w) => w.start === monday)
    if (i < 0) continue
    const w = weeks[i]
    if (w.ratioAal != null) vsTypical.push(w.ratioAal)
    const p = weeks[i - 1]
    if (p && p.aal > 0 && w.aal > 0 && p.sessions.length + p.estimated >= 2) vsPrev.push(w.aal / p.aal)
    if (w.ratioAal != null && w.ratioAal >= 1.3) lines.push({ id: pid + 'up', text: `${name}: carga ${pct(w.ratioAal)} face à semana típica dele (subida brusca)`, on: true, weight: w.ratioAal })
    else if (w.ratioAal != null && w.ratioAal <= 0.7) lines.push({ id: pid + 'dn', text: `${name}: carga ${pct(w.ratioAal)} face à semana típica dele`, on: false, weight: 1 - w.ratioAal })
    // a subir 3 semanas seguidas (cada uma 5% acima da anterior)
    const l3 = weeks.slice(Math.max(0, i - 3), i + 1)
    if (!(w.ratioAal != null && w.ratioAal >= 1.3) && l3.length === 4 && l3.every((x, k) => k === 0 || (l3[k - 1].aal > 0 && x.aal >= l3[k - 1].aal * 1.05)))
      lines.push({ id: pid + 'rise', text: `${name}: carga a subir há 3 semanas seguidas`, on: true, weight: 1.2 })
    const reds = w.sessions.filter((s) => s.color === 'red').length
    if (reds >= 3) lines.push({ id: pid + 'red', text: `${name}: ${reds} treinos vermelhos na semana`, on: true, weight: 1 + reds / 10 })
    if (w.missing >= 2) lines.push({ id: pid + 'miss', text: `${name}: ${w.missing} sessões sem dados (valores incompletos)`, on: false, weight: 0.3 })
  }
  const t = median(vsTypical), p = median(vsPrev)
  const tone: Report['tone'] = t && t >= 1.1 ? 'up' : t && t <= 0.9 ? 'down' : 'normal'
  const headline = t == null && p == null ? 'Carga da equipa: sem semanas anteriores para comparar'
    : `Carga da equipa: ${[t != null && `${pct(t)} face à semana típica`, p != null && `${pct(p)} face à anterior`].filter(Boolean).join(' · ')}`
  const strip: StripDay[] = Array.from({ length: 7 }, (_, k) => {
    const d = addDays(monday, k)
    const ss = inWeek.filter((s) => s.session_date === d)
    const g = ss.some((s) => s.kind === 'game') || weekGames.some((x) => x.day === d)
    const cs = ss.filter((s) => s.kind === 'training' && s.color).map((s) => s.color as G.SessionColor)
    const mode = cs.length ? [...new Set(cs)].sort((a, b) => cs.filter((c) => c === b).length - cs.filter((c) => c === a).length)[0] : null
    const noGps = est.some((e) => e.session_date === d && e.kind === 'training')
    return { label: wd(d), tag: g ? 'Jogo' : ss.find((s) => s.md)?.md ?? (ss.length || noGps ? 'Treino' : '—'), color: g ? 'game' : mode }
  })
  const nextMon = addDays(monday, 7)
  const ng = games.filter((g) => g.day >= nextMon && g.day <= addDays(nextMon, 6))
  const closing = ng.length >= 2 ? `Próxima semana: ${ng.length} jogos (${ng.map((g) => `${wd(g.day)} vs ${g.opponent}`).join(', ')}): menos volume nos treinos.`
    : ng.length === 1 ? `Próxima semana: 1 jogo (${wd(ng[0].day)} ${dm(ng[0].day)} vs ${ng[0].opponent}).`
    : 'Próxima semana: sem jogos marcados.'
  return finish({
    kind: 'week', title: `SL Benfica · Semana ${dm(monday)}–${dm(sunday)}`,
    subtitle: `${gameDays} jogo${gameDays === 1 ? '' : 's'} · ${trainDays} treino${trainDays === 1 ? '' : 's'} com GPS`,
    headline, tone, facts: `${people.length} atletas com dados`, strip,
    section: 'A vigiar', lines, empty: 'Ninguém fora do habitual.', closing,
    footnote: 'Semana típica = média das 4 semanas anteriores de cada atleta com 2 ou mais sessões. Inclui as sessões sem GPS estimadas.',
  })
}

// Ordena por peso; liga só as 3 mais fortes
function finish(r: Report): Report {
  const lines = [...r.lines].sort((a, b) => b.weight - a.weight)
  let n = 0
  for (const l of lines) l.on = l.on && n++ < 3
  return { ...r, lines }
}

// ---------- Saída ----------

export function reportText(r: Report, closing: string): string {
  const on = r.lines.filter((l) => l.on)
  return [
    `*${r.title}*`,
    r.subtitle,
    '',
    `*${r.headline}*`,
    r.facts,
    r.strip ? r.strip.map((d) => `${d.label} ${d.tag}`).join(' · ') : '',
    '',
    `${r.section}`,
    ...(on.length ? on.map((l) => `• ${l.text}`) : [r.empty]),
    closing ? `\n${closing}` : '',
  ].filter((x, i, a) => !(x === '' && (i === 0 || a[i - 1] === ''))).join('\n').trim()
}

const CHIP: Record<G.SessionColor, string> = { red: '#c62828', orange: '#e8590c', yellow: '#e0a800', green: '#2e7d32', moderate: '#8a94a3', game: '#1c2430' }

// Cartão em PNG (1080 px de largura), desenhado à mão no canvas para não depender de bibliotecas
export async function reportPng(r: Report, closing: string): Promise<Blob> {
  const W = 1080, P = 64, inner = W - 2 * P
  const font = (w: number, s: number) => `${w} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
  const wrap = (ctx: CanvasRenderingContext2D, text: string, max: number) => {
    const out: string[] = []
    let line = ''
    for (const w of text.split(' ')) {
      const t = line ? `${line} ${w}` : w
      if (ctx.measureText(t).width > max && line) { out.push(line); line = w } else line = t
    }
    if (line) out.push(line)
    return out
  }
  const draw = (ctx: CanvasRenderingContext2D, paint: boolean) => {
    let y = P
    const text = (s: string, size: number, weight: number, color: string, x = P, max = inner, gap = 1.35) => {
      ctx.font = font(weight, size)
      for (const l of wrap(ctx, s, max)) {
        if (paint) { ctx.fillStyle = color; ctx.fillText(l, x, y + size) }
        y += size * gap
      }
    }
    if (paint) { ctx.fillStyle = '#c8102e'; ctx.fillRect(0, 0, W, 10) }
    text(r.title, 40, 700, '#1c2430')
    if (r.subtitle) text(r.subtitle, 28, 400, '#5b6573')
    y += 28
    const accent = r.tone === 'up' ? '#c62828' : r.tone === 'down' ? '#2c6fbb' : '#2e7d32'
    const top = y
    text(r.headline, 36, 700, '#1c2430', P + 28, inner - 28)
    if (paint) { ctx.fillStyle = accent; ctx.fillRect(P, top + 4, 8, y - top - 8) }
    if (r.facts) text(r.facts, 26, 400, '#5b6573', P + 28, inner - 28)
    if (r.strip) {
      y += 24
      const cw = inner / 7
      r.strip.forEach((d, k) => {
        const x = P + k * cw
        if (paint) {
          ctx.fillStyle = d.color ? CHIP[d.color] : '#e6e9ee'
          ctx.beginPath(); ctx.roundRect(x + 6, y, cw - 12, 56, 10); ctx.fill()
          ctx.fillStyle = d.color && d.color !== 'yellow' ? '#fff' : '#1c2430'
          ctx.font = font(700, 22); ctx.textAlign = 'center'
          ctx.fillText(d.tag, x + cw / 2, y + 36)
          ctx.fillStyle = '#5b6573'; ctx.font = font(400, 22)
          ctx.fillText(d.label, x + cw / 2, y + 88)
          ctx.textAlign = 'left'
        }
      })
      y += 104
    }
    y += 32
    text(r.section.toUpperCase(), 24, 700, '#5b6573')
    y += 6
    const on = r.lines.filter((l) => l.on)
    if (!on.length) text(r.empty, 30, 400, '#1c2430')
    for (const l of on) {
      const y0 = y
      text(l.text, 30, 400, '#1c2430', P + 30, inner - 30)
      if (paint) { ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(P + 8, y0 + 20, 6, 0, Math.PI * 2); ctx.fill() }
      y += 6
    }
    if (closing) {
      y += 28
      const top2 = y
      ctx.font = font(600, 30)
      const h = wrap(ctx, closing, inner - 48).length * 30 * 1.35 + 40
      if (paint) { ctx.fillStyle = '#f2f4f7'; ctx.beginPath(); ctx.roundRect(P, top2, inner, h, 14); ctx.fill() }
      y += 20
      text(closing, 30, 600, '#1c2430', P + 24, inner - 48)
      y = top2 + h
    }
    y += 32
    text(r.footnote, 20, 400, '#8a94a3')
    return y + P - 20
  }
  const probe = document.createElement('canvas').getContext('2d')!
  const H = Math.ceil(draw(probe, false))
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H)
  draw(ctx, true)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG'))), 'image/png'))
}
