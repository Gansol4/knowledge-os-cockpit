import { supabase } from './supabase'

// Notas de scouting (migration 039, tabela scout_notes): uma linha por adversário e assunto ('team' ou id do jogador).
// Também recebe as notas "Scout: …" do WhatsApp (process-message): entram nos campos como texto do treinador
// e as deduções do sistema ficam em "sugg" até serem aceites (no WhatsApp com "ok" ou aqui no Cockpit).
// Se a tabela ainda não existir, as notas ficam só neste dispositivo (localStorage), como antes.
export type ScoutLines = { profile: string[]; defend: string[]; attack: string[]; key: string }
export type NoteData = {
  note?: string // nota livre (aparece na imagem e no PDF)
  profile?: string; defend?: string; attack?: string; key?: string // PowerPoint: uma linha por ponto
  pos?: string; height?: string; nat?: string
  sugg?: ScoutLines & { at?: string; from?: string; conflict?: string | null } // sugestões do sistema por aceitar
  wa?: { at: string; said: string; mine: ScoutLines }[] // o que chegou pelo WhatsApp
}
export type Notes = Record<string, NoteData>
export type TextField = 'note' | 'profile' | 'defend' | 'attack' | 'key' | 'pos' | 'height' | 'nat'

const lsKey = (teamId: string, who: string) => `scout:${teamId}:${who}`
const lsDataKey = (teamId: string, who: string) => `scout:${teamId}:${who}:data`

function fromDevice(teamId: string, who: string): NoteData {
  try {
    const d = JSON.parse(localStorage.getItem(lsDataKey(teamId, who)) ?? '{}') as NoteData
    const note = localStorage.getItem(lsKey(teamId, who))
    return note && !d.note ? { ...d, note } : d
  } catch {
    return {}
  }
}

export async function loadNotes(teamId: string, subjects: string[]): Promise<{ notes: Notes; shared: boolean }> {
  const { data, error } = await supabase.from('scout_notes').select('subject, data').eq('team_id', teamId)
  const notes: Notes = {}
  if (error) {
    // tabela ainda não criada (039 por correr): só no dispositivo
    for (const s of subjects) notes[s] = fromDevice(teamId, s)
    return { notes, shared: false }
  }
  for (const r of (data ?? []) as { subject: string; data: NoteData }[]) notes[r.subject] = r.data ?? {}
  // Notas antigas (guardadas só no dispositivo) passam para a base de dados
  for (const s of subjects) {
    if (notes[s]) continue
    const d = fromDevice(teamId, s)
    const keys = (Object.keys(d) as (keyof NoteData)[]).filter((k) => typeof d[k] === 'string' && (d[k] as string).trim())
    if (keys.length) {
      notes[s] = d
      await saveFields(teamId, s, Object.fromEntries(keys.map((k) => [k, d[k]])), true)
    }
  }
  return { notes, shared: true }
}

// Grava só os campos alterados, por cima do que está na base de dados (para não apagar o que entretanto chegou
// pelo WhatsApp). null = apagar o campo.
export async function saveFields(teamId: string, subject: string, patch: Partial<Record<keyof NoteData, unknown>>, shared: boolean) {
  const local = { ...fromDevice(teamId, subject), ...patch }
  localStorage.setItem(lsDataKey(teamId, subject), JSON.stringify(local))
  if (!shared) return
  const { data: row, error: e1 } = await supabase.from('scout_notes').select('data').eq('team_id', teamId).eq('subject', subject).maybeSingle()
  if (e1) throw e1
  const data: Record<string, unknown> = { ...((row?.data as NoteData | undefined) ?? {}) }
  for (const [k, v] of Object.entries(patch)) {
    if (v == null) delete data[k]
    else data[k] = v
  }
  const { error } = await supabase.from('scout_notes')
    .upsert({ team_id: teamId, subject, data, updated_at: new Date().toISOString() }, { onConflict: 'team_id,subject' })
  if (error) throw error
}

// Junta linhas a um campo (uma linha por ponto), sem repetir
export function addLines(text: string | undefined, lines: string[]): string {
  const cur = (text ?? '').split('\n').map((x) => x.trim()).filter(Boolean)
  for (const l of lines.map((x) => x.trim()).filter(Boolean)) if (!cur.some((c) => c.toLowerCase() === l.toLowerCase())) cur.push(l)
  return cur.join('\n')
}
