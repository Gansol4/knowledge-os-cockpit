export type Ref = { id: string; name: string }
export type PersonRef = Ref & { person_type: string; aliases: string[] }
export type GroupRef = Ref & { aliases: string[] }
export type EventRef = { id: string; title: string; start_at: string; all_day: boolean }

export type Mention = {
  id: string
  entity_kind: 'person' | 'group' | 'event'
  mention_text: string
  suggested_entity_id: string | null
  status: 'pending' | 'resolved' | 'ignored'
}

export type InboxItem = {
  id: string
  title: string
  description: string | null
  item_type: string
  status: string
  classification_status: string
  category: string | null
  domain?: string | null
  priority: string | null
  source: string
  due_at: string | null
  occurred_at: string | null
  next_review_at: string | null
  review_rule?: string
  carry_overs?: number
  created_at: string
  ai_interpretation: { confidence?: string; confidence_reason?: string } | null
  item_people: { people: Ref | null }[]
  item_groups: { groups: Ref | null }[]
  item_tags: { tags: Ref | null }[]
  event_items: { events: { id: string; title: string; start_at: string } | null }[]
  item_mentions: Mention[]
  item_scopes: Scope[]
  reviews?: ReviewEntry[]
  item_updates?: ItemUpdate[]
  monitor?: Monitor | null
}

// Em que briefings da equipa entra o registo (items.domain)
export const DOMAINS: Record<string, string> = { court: 'Campo', gym: 'Ginásio', general: 'Ambos', other: 'Outros' }

export const ITEM_STATUSES: Record<string, string> = {
  Open: 'Aberto',
  InProgress: 'Em curso',
  Completed: 'Concluído',
  Archived: 'Arquivado',
}

export type Scope = {
  id: string
  event_type: string | null
  group_id: string | null
  valid_until: string | null
  groups: Ref | null
}

export type ReviewEntry = { result: string; notes: string | null; review_date: string }

export type ReviewItem = InboxItem & { reviews: ReviewEntry[] }

export const EVENT_TYPES: Record<string, string> = {
  Any: 'Todos os eventos',
  Training: 'Treinos',
  Game: 'Jogos',
  Meeting: 'Reuniões',
  Class: 'Aulas',
  Review: 'Revisões',
  Travel: 'Viagens',
  Personal: 'Pessoais',
  Other: 'Outros',
}

export const REVIEW_RESULTS: Record<string, string> = {
  Maintain: 'Manter',
  Update: 'Atualizado',
  Complete: 'Concluído',
  Archive: 'Arquivado',
  ReviewLater: 'Rever mais tarde',
}

export type Refs = {
  people: PersonRef[]
  groups: GroupRef[]
  tags: Ref[]
  contexts: Ref[]
  events: EventRef[]
}

export const ITEM_TYPES: Record<string, string> = {
  Observation: 'Observação',
  Task: 'Tarefa',
  Goal: 'Objetivo',
  Conversation: 'Conversa',
  Decision: 'Decisão',
  Idea: 'Ideia',
  Learning: 'Aprendizagem',
  Reference: 'Referência',
}

export const PERSON_TYPES: Record<string, string> = {
  Athlete: 'Atleta',
  Staff: 'Staff',
  Student: 'Aluno',
  Family: 'Família',
  Contact: 'Contacto',
}

export const KIND_LABEL: Record<Mention['entity_kind'], string> = {
  person: 'Pessoa',
  group: 'Grupo',
  event: 'Evento',
}

// Atualizações de um caso em acompanhamento ("continua com dor", "melhorou", "já passou")
export type ItemUpdate = { id: string; created_at: string; content: string; trend: string }

// Monitorização (migration 042): reflexões de X em X dias até `until` (último dia, incluído), síntese no fim
export type Monitor = {
  started: string; until: string; days: number; every: number; question: string | null
  phase: 'active' | 'synthesis' | 'done' | 'stopped'; last: string | null
  synthesis?: { text: string; action: string; at: string } | null
}

export const TREND_LABELS: Record<string, string> = {
  same: '➖ mantém-se',
  better: '📈 melhorou',
  worse: '📉 piorou',
  resolved: '✅ resolvido',
  info: '📝 informação',
  reflection: '💭 reflexão',
  synthesis: '🧩 síntese',
}
