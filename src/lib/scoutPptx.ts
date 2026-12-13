// PowerPoint de scouting no formato dos relatórios do Luis (ex: Prievidza): capa, "us vs them" e um slide por jogador.
// Gerado no browser com pptxgenjs (carregado só quando se carrega no botão). Tudo editável depois no PowerPoint.
import type PptxGenJS from 'pptxgenjs'
import { n, type Row, type Comp } from './stats'
import { PPT, T, type Lang, type Plan } from './scoutText'
import type { NoteData } from './scoutNotes'

const RED = 'C8102E', NAVY = '15192C', NAVY2 = '17243B', GREY = '687487', GREY2 = '626975', LIGHT = 'F1F3F5', WHITE = 'FFFFFF'
const FONT = 'Arial'

export type PptPlayer = {
  id?: string // para voltar a ler o PowerPoint editado (scoutPptxImport.ts)
  number: string; name: string; plan: Plan; data: NoteData
  photo?: { data: string; w: number; h: number } | null // fotografia da FPB (data URL)
  s: { games: number; min: number; pts: number; ast: number; orb: number; trb: number; tov: number; stl: number; blk: number
       fg2m: number; fg2a: number; fg3m: number; fg3a: number; ftm: number; fta: number }
}
export type PptInput = {
  lang: Lang
  comp: Comp // Liga Betclic ou FIBA Europe Cup
  us: { name: string; short: string; row: Row | null; record: string }
  them: { name: string; short: string; row: Row | null; record: string; games: number }
  subtitle: string // ex: "LIGA BETCLIC 2026/27 • R10 • SAT 12/12"
  teamKey: string
  playersOnly?: boolean // só os slides de jogador (para juntar a um PowerPoint que já tens)
  players: PptPlayer[]
}

type B = 'high' | 'low' | 'none'
const TABLES: { title: 'efficiency' | 'shooting' | 'possession'; rows: [string, string, B, boolean?][] }[] = [
  { title: 'efficiency', rows: [['PTS', 'pts', 'high'], ['OPP PTS', 'opp_pts', 'low'], ['PACE', 'pace', 'none'], ['ORTG', 'ortg', 'high'], ['DRTG', 'drtg', 'low'], ['NET RTG', 'netrtg', 'high', true]] },
  { title: 'shooting', rows: [['2PT%', 'fg2_pct', 'high'], ['3PT%', 'fg3_pct', 'high'], ['3PA', 'fg3a', 'none'], ['FT%', 'ft_pct', 'high'], ['eFG%', 'efg_pct', 'high'], ['TS%', 'ts_pct', 'high']] },
  { title: 'possession', rows: [['OREB%', 'orb_pct', 'high'], ['DREB%', 'drb_pct', 'high'], ['AST', 'ast', 'high'], ['TO', 'tov', 'low'], ['STL', 'stl', 'high'], ['BLK', 'blk', 'high']] },
]

// Tamanho de letra para caber numa linha da faixa vermelha (o PowerPoint só encolhe texto ao editar)
const bandSize = (text: string, max: number, width: number) => Math.max(10, Math.min(max, Math.floor((width * 72) / (text.length * 0.68))))

const lines = (text: string | undefined, fallback: string[]) => {
  const own = (text ?? '').split('\n').map((x) => x.replace(/^[•\-*]\s*/, '').trim()).filter(Boolean)
  return own.length ? own : fallback
}

export async function buildScoutPptx(inp: PptInput): Promise<Blob> {
  const { default: Pptx } = await import('pptxgenjs')
  const pres = new Pptx()
  pres.layout = 'LAYOUT_WIDE' // 13,33 × 7,5 polegadas, como o original
  pres.title = `Scouting ${inp.them.name}`
  const P = PPT[inp.lang], L = T(inp.lang)
  const num = (v: number | null, d = 1, sign = false) =>
    v == null ? '—' : (sign && v > 0 ? '+' : '') + v.toLocaleString(L.locale, { minimumFractionDigits: d, maximumFractionDigits: d })
  const up = (x: string) => x.toLocaleUpperCase(L.locale)
  const txt = (slide: PptxGenJS.Slide, text: string | PptxGenJS.TextProps[], o: PptxGenJS.TextPropsOptions) =>
    slide.addText(text, { fontFace: FONT, margin: 0, isTextBox: true, valign: 'middle', ...o })
  const box = (slide: PptxGenJS.Slide, x: number, y: number, w: number, h: number, fill: string) =>
    slide.addShape(pres.ShapeType.rect, { x, y, w, h, fill: { color: fill }, line: { color: fill, width: 0 } })

  // ---- 1. Capa ----
  if (!inp.playersOnly) {
    const s = pres.addSlide()
    box(s, 0, 0, 13.333, 0.12, RED)
    txt(s, P.cover, { x: 0.8, y: 2.1, w: 11.7, h: 0.5, fontSize: 20, bold: true, color: RED, charSpacing: 2 })
    txt(s, up(inp.them.name), { x: 0.8, y: 2.65, w: 11.7, h: 1.1, fontSize: 54, bold: true, color: NAVY })
    txt(s, inp.subtitle, { x: 0.8, y: 3.8, w: 11.7, h: 0.4, fontSize: 16, bold: true, color: GREY2 })
    txt(s, `${up(inp.us.name)}  vs  ${up(inp.them.name)}`, { x: 0.8, y: 4.4, w: 11.7, h: 0.4, fontSize: 16, bold: true, color: GREY })
    box(s, 0.8, 6.3, 11.73, 0.6, RED)
    txt(s, `${up(inp.them.name)}  ${inp.them.record}`, { x: 1.0, y: 6.3, w: 11.4, h: 0.6, fontSize: 16, bold: true, color: WHITE })
  }

  // ---- 2. Us vs them ----
  if (!inp.playersOnly) {
    const s = pres.addSlide()
    box(s, 0, 0, 13.333, 0.12, RED)
    txt(s, P.usVsThem, { x: 0.45, y: 0.3, w: 12.4, h: 0.55, fontSize: 30, bold: true, color: NAVY })
    txt(s, `${inp.subtitle}  •  ${P.sample(inp.them.games)}`, { x: 0.45, y: 0.85, w: 12.4, h: 0.3, fontSize: 12, bold: true, color: GREY2 })
    const team = (x: number, name: string, rec: string, color: string) => {
      box(s, x, 1.22, 6.08, 0.82, LIGHT)
      txt(s, up(name), { x: x + 0.2, y: 1.22, w: 4.4, h: 0.82, fontSize: 24, bold: true, color })
      txt(s, rec, { x: x + 4.4, y: 1.22, w: 1.45, h: 0.82, fontSize: 24, bold: true, color, align: 'right' })
    }
    team(0.4, inp.us.name, inp.us.record, RED)
    team(6.85, inp.them.name, inp.them.record, NAVY)
    TABLES.forEach((tb, ti) => {
      const x = 0.4 + ti * 4.22, w = 4.08
      box(s, x, 2.25, w, 0.43, NAVY)
      txt(s, P[tb.title], { x, y: 2.25, w, h: 0.43, fontSize: 15, bold: true, color: WHITE, align: 'center' })
      txt(s, up(inp.us.short), { x, y: 2.75, w: 1.25, h: 0.3, fontSize: 11, bold: true, color: RED, align: 'center' })
      txt(s, up(inp.them.short), { x: x + w - 1.25, y: 2.75, w: 1.25, h: 0.3, fontSize: 11, bold: true, color: NAVY, align: 'center' })
      tb.rows.forEach(([label, key, better, sign], i) => {
        const y = 3.12 + i * 0.46
        if (i % 2 === 0) box(s, x, y, w, 0.43, LIGHT)
        const a = n(inp.us.row?.[key]), b = n(inp.them.row?.[key])
        const usBetter = a != null && b != null && better !== 'none' && (better === 'high' ? a > b : a < b)
        const themBetter = a != null && b != null && better !== 'none' && (better === 'high' ? b > a : b < a)
        txt(s, num(a, 1, sign), { x, y, w: 1.25, h: 0.43, fontSize: 18, bold: usBetter, color: RED, align: 'center' })
        txt(s, label, { x: x + 1.25, y, w: w - 2.5, h: 0.43, fontSize: 12, bold: true, color: NAVY, align: 'center' })
        txt(s, num(b, 1, sign), { x: x + w - 1.25, y, w: 1.25, h: 0.43, fontSize: 18, bold: themBetter, color: NAVY, align: 'center' })
      })
    })
    box(s, 0.4, 6.12, 12.52, 0.68, RED)
    const tk = up(inp.teamKey.trim())
    if (tk) txt(s, tk, { objectName: 'kos:teamkey', x: 0.6, y: 6.12, w: 12.12, h: 0.68, fontSize: bandSize(tk, 16, 12.12), bold: true, color: WHITE, align: 'center' })
  }

  // ---- 3. Um slide por jogador ----
  for (const p of inp.players) {
    const s = pres.addSlide()
    const d = p.data, pl = p.plan
    box(s, 0.15, 0.15, 13.03, 0.12, RED)
    txt(s, `${up(inp.them.name)} | ${P.playerScouting}`, { x: 0.6, y: 0.45, w: 12, h: 0.35, fontSize: 16, bold: true, color: RED })
    txt(s, up(`${p.number ? `#${p.number} ` : ''}${p.name}`), { objectName: p.id ? `kos:player:${p.id}` : 'kos:player', x: 0.6, y: 0.85, w: 12.2, h: 0.55, fontSize: 34, bold: true, color: NAVY2, fit: 'shrink' })
    const meta = [d.pos && up(d.pos), d.height, d.nat && up(d.nat)].map((x) => x?.trim()).filter(Boolean)
    txt(s, meta.length ? meta.join(' | ') : '—', { x: 0.6, y: 1.45, w: 12, h: 0.35, fontSize: 18, bold: true, color: GREY })

    // Coluna da esquerda: espaço para a foto + estatística-chave
    box(s, 0.57, 2.0, 3.3, 4.96, LIGHT)
    if (p.photo) {
      // cabe em 3,1 × 2,95 pol., centrada e encostada à base do espaço da foto
      const k = Math.min(3.1 / p.photo.w, 2.95 / p.photo.h), w = p.photo.w * k, h = p.photo.h * k
      s.addImage({ data: p.photo.data.replace(/^data:/, ''), x: 0.57 + (3.3 - w) / 2, y: 5.05 - h, w, h, altText: p.name })
    } else {
      txt(s, P.photo, { x: 0.57, y: 2.2, w: 3.3, h: 2.8, fontSize: 12, bold: true, color: 'B8BFC9', align: 'center' })
    }
    txt(s, pl.keyStat.value, { x: 0.57, y: 5.1, w: 3.3, h: 0.75, fontSize: 46, bold: true, color: RED, align: 'center' })
    txt(s, pl.keyStat.sub ? `${pl.keyStat.label}  ·  ${pl.keyStat.sub}` : pl.keyStat.label, { x: 0.57, y: 5.95, w: 3.3, h: 0.35, fontSize: 16, bold: true, color: NAVY, align: 'center' })
    txt(s, P.keyStat, { x: 0.57, y: 6.35, w: 3.3, h: 0.3, fontSize: 11, bold: true, color: GREY, align: 'center' })

    // Estatística
    const X = 4.08, W = 8.67
    box(s, X, 2.0, W, 0.44, NAVY2)
    txt(s, P.stats(p.s.games, inp.comp), { x: X + 0.2, y: 2.0, w: W - 0.4, h: 0.44, fontSize: 16, bold: true, color: WHITE })
    const cells: [string, number | null][] = [['MIN', p.s.min], ['PTS', p.s.pts], ['AST', p.s.ast], ['OREB', p.s.orb], ['REB', p.s.trb], ['TO', p.s.tov], ['STL', p.s.stl], ['BLK', p.s.blk]]
    const cw = (W - 7 * 0.07) / 8
    cells.forEach(([label, v], i) => {
      const x = X + i * (cw + 0.07)
      box(s, x, 2.56, cw, 0.75, LIGHT)
      txt(s, label, { x, y: 2.6, w: cw, h: 0.25, fontSize: 10, bold: true, color: GREY, align: 'center' })
      txt(s, num(v), { x, y: 2.86, w: cw, h: 0.4, fontSize: 20, bold: true, color: NAVY2, align: 'center' })
    })
    const g = p.s.games || 1
    const shots: [string, number, number][] = [['2PT', p.s.fg2m, p.s.fg2a], ['3PT', p.s.fg3m, p.s.fg3a], ['FT', p.s.ftm, p.s.fta]]
    const sw = (W - 2 * 0.09) / 3
    shots.forEach(([label, m, a], i) => {
      const x = X + i * (sw + 0.09)
      box(s, x, 3.43, sw, 0.81, LIGHT)
      txt(s, label, { x: x + 0.15, y: 3.48, w: 0.9, h: 0.4, fontSize: 15, bold: true, color: NAVY2 })
      txt(s, a ? `${num((100 * m) / a)}%` : '—', { x: x + 0.9, y: 3.46, w: sw - 1.05, h: 0.42, fontSize: 22, bold: true, color: RED, align: 'right' })
      txt(s, `${num(m / g)} / ${num(a / g)}  ${P.madeAtt}`, { x: x + 0.15, y: 3.9, w: sw - 0.3, h: 0.28, fontSize: 10, bold: true, color: GREY })
    })
    const cols: [string, string, string[]][] = [
      [P.profile, NAVY2, lines(d.profile, pl.profile)],
      [P.defend, RED, lines(d.defend, pl.defend)],
      [P.attack, NAVY2, lines(d.attack, pl.attack)],
    ]
    const colNames = ['kos:profile', 'kos:defend', 'kos:attack']
    cols.forEach(([title, color, items], i) => {
      const x = X + i * (sw + 0.09)
      box(s, x, 4.45, sw, 0.39, color)
      txt(s, title, { x, y: 4.45, w: sw, h: 0.39, fontSize: 14, bold: true, color: WHITE, align: 'center' })
      box(s, x, 4.84, sw, 1.52, LIGHT)
      txt(s, items.slice(0, 5).map((t, j, arr) => ({ text: up(t), options: { bullet: { indent: 11 }, breakLine: j < arr.length - 1 } })),
        { objectName: colNames[i], x: x + 0.1, y: 4.92, w: sw - 0.2, h: 1.38, fontSize: 11, bold: true, color: NAVY2, valign: 'top', paraSpaceAfter: 4, fit: 'shrink' })
    })
    box(s, X, 6.52, W, 0.44, RED)
    // Mensagem-chave: a tua; senão, o 1.º ponto de "como defender" + o 1.º de "como atacar" (os teus ou os sugeridos)
    const def = lines(d.defend, pl.defend), att = lines(d.attack, pl.attack)
    const key = up(d.key?.trim() || [def[0], d.attack?.trim() || !pl.attack[0].match(/video|vídeo/i) ? att[0] : null].filter(Boolean).join(' — '))
    if (key) txt(s, key, { objectName: 'kos:key', x: X + 0.15, y: 6.52, w: W - 0.3, h: 0.44, fontSize: bandSize(key, 15, W - 0.3), bold: true, color: WHITE, align: 'center' })
    txt(s, P.source(inp.comp), { x: 0.6, y: 7.1, w: 12, h: 0.25, fontSize: 9, color: GREY })
  }

  return (await pres.write({ outputType: 'blob' })) as Blob
}
