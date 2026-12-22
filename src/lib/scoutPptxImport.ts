// Lê de volta um PowerPoint de scouting (gerado por scoutPptx.ts e editado no PowerPoint) e calcula o que muda
// nas fichas: as 3 colunas de cada jogador (Profile / How to defend / How to attack), a faixa vermelha (mensagem-chave)
// e a mensagem-chave da equipa (slide "us vs them"). O resto (estatística, fotos) é ignorado.
// Reconhece as caixas pelo nome (kos:*, nos PowerPoints novos) ou, nos antigos, pela posição no slide.
import type { NoteData } from './scoutNotes'

export type Field = 'profile' | 'defend' | 'attack' | 'key'
export const FIELDS: Field[] = ['profile', 'defend', 'attack', 'key']

type Shape = { name: string; x: number; y: number; paras: string[] }
export type DeckSlide =
  | { kind: 'player'; title: string; number: string; name: string; id: string | null; cols: Partial<Record<Field, string[]>> }
  | { kind: 'team'; key: string[] | null }
export type Deck = { cover: string; slides: DeckSlide[] }

const EMU = 914400
const P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main'

function shapesOf(xml: string): Shape[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const out: Shape[] = []
  for (const sp of Array.from(doc.getElementsByTagNameNS(P_NS, 'sp'))) {
    const body = sp.getElementsByTagNameNS(P_NS, 'txBody')[0]
    if (!body) continue
    const off = sp.getElementsByTagNameNS(A_NS, 'off')[0]
    const name = sp.getElementsByTagNameNS(P_NS, 'cNvPr')[0]?.getAttribute('name') ?? ''
    const paras = Array.from(body.getElementsByTagNameNS(A_NS, 'p'))
      .map((p) => Array.from(p.getElementsByTagNameNS(A_NS, 't')).map((t) => t.textContent ?? '').join('').trim())
    out.push({ name, x: Number(off?.getAttribute('x') ?? 0) / EMU, y: Number(off?.getAttribute('y') ?? 0) / EMU, paras })
  }
  return out
}

const near = (v: number, target: number, tol = 0.3) => Math.abs(v - target) <= tol
const hasText = (s: Shape) => s.paras.some((p) => p.trim())
// As linhas de forma (em alta / em baixo / de engate) são calculadas na hora: não voltam para as notas ao importar
export const FORM_LINE = /^(EM ALTA|EM BAIXO|HOT|COLD):|^(DE ENGATE|STREAKY) —/i
const clean = (paras: string[]) => paras.map((t) => t.replace(/^[•\-*]\s*/, '').trim()).filter((t) => t && !FORM_LINE.test(t))

export async function readScoutPptx(file: Blob): Promise<Deck> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file)
  const names = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))
  // Ordem real dos slides (se tiverem sido reordenados) não interessa: cada slide identifica-se sozinho
  let cover = ''
  const slides: DeckSlide[] = []
  for (const f of names) {
    const shapes = shapesOf(await zip.file(f)!.async('string'))
    const byName = (n: string) => shapes.find((s) => s.name === n)
    // Slide "us vs them": faixa vermelha em baixo
    const isTeamSlide = !!byName('kos:teamkey') || shapes.some((s) => /\bVS\b/i.test(s.paras.join(' ')) && near(s.y, 0.3, 0.2))
    const tk = !isTeamSlide ? undefined : byName('kos:teamkey') ?? shapes.find((s) => hasText(s) && near(s.y, 6.12, 0.3)) ?? null
    if (tk !== undefined) {
      slides.push({ kind: 'team', key: tk ? [tk.paras.join(' ').trim()].filter(Boolean) : null })
      continue
    }
    // Slide de jogador: título grande (#7 NOME) e as 3 colunas
    const title = byName('kos:player') ?? shapes.find((s) => near(s.x, 0.6) && near(s.y, 0.85, 0.2) && /\S/.test(s.paras.join('')))
    const colShapes = (['profile', 'defend', 'attack'] as const).map((k, i) =>
      byName(`kos:${k}`) ?? shapes.filter((s) => !s.name.startsWith('kos:') && hasText(s) && near(s.y, 4.92, 0.35) && s.x > 3.9).sort((a, b) => a.x - b.x)[i])
    if (title && colShapes.every(Boolean)) {
      const t = title.paras.join(' ').trim()
      const m = t.match(/^#?(\d+)\s+(.+)$/)
      const keyShape = byName('kos:key') ?? shapes.find((s) => !s.name.startsWith('kos:') && hasText(s) && near(s.y, 6.52, 0.3) && s.x > 3.9)
      const cols: Partial<Record<Field, string[]>> = {}
      colShapes.forEach((s, i) => { cols[(['profile', 'defend', 'attack'] as const)[i]] = clean(s!.paras) })
      // faixa vermelha sem caixa de texto = sem mensagem (não mexe); caixa vazia = apagada
      if (keyShape) cols.key = [keyShape.paras.join(' ').trim()].filter(Boolean)
      slides.push({ kind: 'player', title: t, number: m?.[1] ?? '', name: (m?.[2] ?? t).trim(),
        id: title.name.startsWith('kos:player:') ? title.name.slice('kos:player:'.length) : null, cols })
      continue
    }
    if (!cover) cover = shapes.find((s) => near(s.y, 2.65, 0.3))?.paras.join(' ').trim() ?? ''
  }
  return { cover, slides }
}

// ---------- O que muda ----------

export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Texto escrito em maiúsculas no PowerPoint → frase normal ("POST HIM UP" → "Post him up")
// names: nomes próprios (jogadores das duas equipas) que voltam a ter maiúscula ("LOCATE OLEK" → "Locate Olek")
export function sentence(s: string, locale: string, names: string[] = []): string {
  if (s !== s.toLocaleUpperCase(locale)) return s // já tem minúsculas: fica como escreveste
  const proper = new Set(names.flatMap((n) => n.split(/\s+/)).filter((w) => w.length > 2).map(fold))
  const low = s.toLocaleLowerCase(locale)
    .replace(/[\p{L}]+/gu, (w) => (proper.has(fold(w)) ? w.charAt(0).toLocaleUpperCase(locale) + w.slice(1) : w))
  return low.charAt(0).toLocaleUpperCase(locale) + low.slice(1)
}

export const ownLines = (text: string | undefined) =>
  (text ?? '').split('\n').map((x) => x.replace(/^[•\-*]\s*/, '').trim()).filter(Boolean)

export type Change = {
  who: string // 'team' ou id do jogador
  label: string
  patch: Partial<Record<keyof NoteData, unknown>>
  diff: { field: Field; removed: string[]; added: string[] }[]
}

// shown: o que o PowerPoint mostrava em cada campo quando foi gerado (o teu texto, sugestões ou automático)
// candidates: textos conhecidos (para recuperar maiúsculas/minúsculas originais das linhas que não mudaste)
export function diffSubject(who: string, label: string, d: NoteData, deck: Partial<Record<Field, string[]>>,
  shown: Partial<Record<Field, string[]>>, candidates: string[], locale: string, names: string[] = []): Change | null {
  const known = new Map<string, string>()
  for (const c of [...candidates, ...FIELDS.flatMap((f) => [...ownLines(d[f] as string | undefined), ...(shown[f] ?? [])])]) {
    if (c && !known.has(fold(c))) known.set(fold(c), c)
  }
  const patch: Change['patch'] = {}
  const diff: Change['diff'] = []
  for (const f of FIELDS) {
    const got = deck[f]
    if (!got) continue
    const before = f === 'key' ? [(d.key ?? '').trim()].filter(Boolean) : ownLines(d[f] as string | undefined)
    const visible = shown[f] ?? before
    // Nada mudou face ao que o PowerPoint mostrava: não mexe (não transforma sugestões automáticas em texto teu)
    if (got.map(fold).join('|') === visible.map(fold).join('|')) continue
    const lines = got.map((l) => known.get(fold(l)) ?? sentence(l, locale, names))
    // Pontos teus além dos 5 que cabem no slide: ficam
    const kept = f !== 'key' && before.length > 5 && visible.map(fold).join('|') === before.slice(0, 5).map(fold).join('|') ? before.slice(5) : []
    const next = [...lines, ...kept]
    if (next.map(fold).join('|') === before.map(fold).join('|')) continue
    patch[f] = next.length ? next.join('\n') : null
    diff.push({
      field: f,
      removed: before.filter((b) => !next.some((x) => fold(x) === fold(b))),
      added: next.filter((x) => !before.some((b) => fold(b) === fold(x))),
    })
  }
  if (!diff.length) return null
  // Sugestões do WhatsApp que já ficaram todas na ficha: deixam de estar "por aceitar"
  if (d.sugg) {
    const after = new Set(FIELDS.flatMap((f) => (f in patch ? ownLines((patch[f] as string | null) ?? '') : ownLines(d[f] as string | undefined)).map(fold)))
    const pending = [...d.sugg.profile, ...d.sugg.defend, ...d.sugg.attack].map(fold)
    if (pending.length && pending.every((p) => after.has(p))) patch.sugg = null
  }
  return { who, label, patch, diff }
}
