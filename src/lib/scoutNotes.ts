import { supabase } from './supabase'

// Notas de scouting (migration 039, tabela scout_notes): uma linha por adversário e assunto ('team' ou id do jogador).
// Se a tabela ainda não existir, as notas ficam só neste dispositivo (localStorage), como antes.
export type NoteData = {
  note?: string // nota livre (aparece na imagem e no PDF)
  profile?: string; defend?: string; attack?: string; key?: string // PowerPoint: uma linha por ponto
  pos?: string; height?: string; nat?: string
}
export type Notes = Record<string, NoteData>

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
    if (Object.values(d).some((v) => v?.trim())) {
      notes[s] = d
      await saveNote(teamId, s, d, true)
    }
  }
  return { notes, shared: true }
}

export async function saveNote(teamId: string, subject: string, data: NoteData, shared: boolean) {
  localStorage.setItem(lsDataKey(teamId, subject), JSON.stringify(data))
  if (!shared) return
  const { error } = await supabase.from('scout_notes')
    .upsert({ team_id: teamId, subject, data, updated_at: new Date().toISOString() }, { onConflict: 'team_id,subject' })
  if (error) throw error
}
