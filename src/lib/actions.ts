// Todas as escritas na base de dados feitas pelo Cockpit.
import { supabase } from './supabase'
import type { InboxItem, Mention, Refs } from './types'

async function run<T>(p: PromiseLike<{ error: { message: string } | null; data?: T }>): Promise<T | undefined> {
  const { error, data } = await p
  if (error) throw new Error(error.message)
  return data
}

const now = () => new Date().toISOString()

// ---------- Item ----------

export function confirmItem(id: string) {
  return run(supabase.from('items').update({ classification_status: 'Classified', updated_at: now() }).eq('id', id))
}

export function ignoreItem(id: string) {
  return run(
    supabase
      .from('items')
      .update({ classification_status: 'Ignored', status: 'Archived', updated_at: now() })
      .eq('id', id),
  )
}

export function updateItem(
  id: string,
  fields: Partial<Pick<InboxItem, 'title' | 'item_type' | 'domain' | 'due_at' | 'next_review_at' | 'status'>>,
) {
  // Uma data de revisão escolhida por ti deixa de ser recalculada automaticamente
  const extra = 'next_review_at' in fields ? { review_rule: 'manual' } : {}
  return run(supabase.from('items').update({ ...fields, ...extra, updated_at: now() }).eq('id', id))
}

// Arquiva e devolve o estado anterior, para se poder anular
export async function archiveItem(id: string): Promise<string> {
  const { data, error } = await supabase.from('items').select('status').eq('id', id).single()
  if (error) throw new Error(error.message)
  await updateItem(id, { status: 'Archived' })
  return data.status !== 'Archived' ? data.status : 'Open'
}

// Data de revisão automática: fecho do dia do último evento ligado, ou domingo (ver migração 015)
export function recomputeReview(itemId: string) {
  return run(supabase.rpc('recompute_item_review', { p_item_id: itemId }))
}

// Volta a deixar o sistema decidir a data de revisão (pelos eventos ou domingo)
export async function autoReview(itemId: string) {
  await run(supabase.from('items').update({ review_rule: 'weekly' }).eq('id', itemId))
  await recomputeReview(itemId)
}

// ---------- Ligações ----------

type LinkKind = 'person' | 'group' | 'tag' | 'event'

const LINK: Record<LinkKind, { table: string; col: string; extra?: Record<string, string> }> = {
  person: { table: 'item_people', col: 'person_id' },
  group: { table: 'item_groups', col: 'group_id' },
  tag: { table: 'item_tags', col: 'tag_id' },
  event: { table: 'event_items', col: 'event_id', extra: { link_source: 'user' } },
}

export async function addLink(kind: LinkKind, itemId: string, entityId: string) {
  const { table, col, extra } = LINK[kind]
  await run(
    supabase
      .from(table)
      .upsert({ item_id: itemId, [col]: entityId, ...extra }, { onConflict: `item_id,${col}`, ignoreDuplicates: true }),
  )
  if (kind === 'event') await recomputeReview(itemId) // revisão acompanha os eventos
}

export async function removeLink(kind: LinkKind, itemId: string, entityId: string) {
  const { table, col } = LINK[kind]
  await run(supabase.from(table).delete().eq('item_id', itemId).eq(col, entityId))
  if (kind === 'event') await recomputeReview(itemId)
}

export async function addNewTag(itemId: string, name: string) {
  const clean = name.trim()
  if (!clean) return
  const { data: existing } = await supabase.from('tags').select('id').ilike('name', clean).maybeSingle()
  let tagId = existing?.id as string | undefined
  if (!tagId) {
    const created = await run(supabase.from('tags').insert({ name: clean, created_by: 'user' }).select('id').single())
    tagId = (created as { id: string } | undefined)?.id
  }
  if (tagId) await addLink('tag', itemId, tagId)
}

// ---------- Âmbito ("em todos os treinos até…") ----------

export async function addScope(
  itemId: string,
  scope: { event_type: string | null; group_id: string | null; valid_until: string | null },
) {
  await run(supabase.from('item_scopes').insert({ item_id: itemId, ...scope, source: 'user' }))
  await recomputeReview(itemId) // regra para vários eventos → revisão semanal
}

export async function removeScope(scopeId: string, itemId: string) {
  await run(supabase.from('item_scopes').delete().eq('id', scopeId))
  await recomputeReview(itemId)
}

// ---------- Revisões ----------

export type ReviewResult = 'Maintain' | 'Update' | 'Complete' | 'Archive' | 'ReviewLater'

// Regista a decisão no histórico (tabela reviews) e atualiza o estado atual do item.
// rule: de onde vem a próxima data (weekly = domingo, manual = dia escolhido)
export async function recordReview(
  itemId: string,
  result: ReviewResult,
  notes: string,
  nextReviewAt: string | null,
  rule: 'weekly' | 'manual' | 'event' | 'case' | 'daily' = 'manual',
) {
  const closing = result === 'Complete' || result === 'Archive'
  const next = closing ? null : nextReviewAt

  await run(
    supabase.from('reviews').insert({
      item_id: itemId,
      review_type: 'Custom',
      review_date: now(),
      result,
      notes: notes.trim() || null,
      next_review_at: next,
    }),
  )

  const fields: Record<string, unknown> = { next_review_at: next, review_rule: rule, carry_overs: 0, updated_at: now() }
  if (result === 'Complete') fields.status = 'Completed'
  if (result === 'Archive') fields.status = 'Archived'
  await run(supabase.from('items').update(fields).eq('id', itemId))

  // Item fechado: as regras de âmbito deixam de se aplicar a partir de agora
  if (closing) {
    const t = now()
    await run(
      supabase.from('item_scopes').update({ valid_until: t }).eq('item_id', itemId).or(`valid_until.is.null,valid_until.gt.${t}`),
    )
  }
}

// Na revisão: associar o item a próximo(s) evento(s) → passa a ser revisto no dia do último deles
export async function reviewToEvents(itemId: string, eventIds: string[], eventLabels: string[], notes: string) {
  await run(
    supabase.from('event_items').upsert(
      eventIds.map((event_id) => ({ item_id: itemId, event_id, link_source: 'user' })),
      { onConflict: 'event_id,item_id', ignoreDuplicates: true },
    ),
  )
  await run(
    supabase.from('reviews').insert({
      item_id: itemId,
      review_type: 'Custom',
      review_date: now(),
      result: 'Update',
      notes: [notes.trim(), `Associado a: ${eventLabels.join(', ')}`].filter(Boolean).join(' — '),
    }),
  )
  await run(supabase.from('items').update({ review_rule: 'event', carry_overs: 0, updated_at: now() }).eq('id', itemId))
  await recomputeReview(itemId)
}

// ---------- Menções por resolver ----------

// Ligar a uma entidade existente; para pessoas e grupos, guarda o texto como alias
// para a IA reconhecer da próxima vez.
export async function resolveMention(m: Mention, itemId: string, entityId: string, refs: Refs) {
  await addLink(m.entity_kind, itemId, entityId)

  if (m.entity_kind !== 'event') {
    const list = m.entity_kind === 'person' ? refs.people : refs.groups
    const entity = list.find((e) => e.id === entityId)
    const text = m.mention_text.trim()
    const already = entity && (entity.name.toLowerCase() === text.toLowerCase() ||
      entity.aliases.some((a) => a.toLowerCase() === text.toLowerCase()))
    if (entity && !already) {
      await run(
        supabase
          .from(m.entity_kind === 'person' ? 'people' : 'groups')
          .update({ aliases: [...entity.aliases, text] })
          .eq('id', entityId),
      )
    }
  }

  await run(
    supabase.from('item_mentions').update({ status: 'resolved', resolved_entity_id: entityId }).eq('id', m.id),
  )
  // A alcunha nova pode resolver outros registos pendentes; e este fica validado se já não faltar nada
  if (m.entity_kind === 'person') await resolvePersonMentions(entityId)
  await refreshValidation(itemId)
}

// Registos pendentes que referiam esta pessoa → ligados e, se não faltar nada, validados
export async function resolvePersonMentions(personId: string): Promise<number> {
  const data = await run(supabase.rpc('resolve_person_mentions', { p_person_id: personId }))
  return Number(data ?? 0)
}

export function refreshValidation(itemId: string) {
  return run(supabase.rpc('refresh_item_validation', { p_item_id: itemId }))
}

export async function createPersonFromMention(
  m: Mention,
  itemId: string,
  person: { name: string; person_type: string; main_context_id: string; group_id?: string },
) {
  const text = m.mention_text.trim()
  const aliases = text.toLowerCase() !== person.name.trim().toLowerCase() ? [text] : []
  const created = await run(
    supabase
      .from('people')
      .insert({
        name: person.name.trim(),
        person_type: person.person_type,
        main_context_id: person.main_context_id,
        aliases,
      })
      .select('id')
      .single(),
  )
  const id = (created as { id: string } | undefined)?.id
  if (!id) throw new Error('Não foi possível criar a pessoa')
  if (person.group_id) await run(supabase.from('group_people').insert({ group_id: person.group_id, person_id: id }))
  await addLink('person', itemId, id)
  await run(supabase.from('item_mentions').update({ status: 'resolved', resolved_entity_id: id }).eq('id', m.id))
  await resolvePersonMentions(id)
  await refreshValidation(itemId)
}

export async function ignoreMention(m: Mention, itemId: string) {
  await run(supabase.from('item_mentions').update({ status: 'ignored' }).eq('id', m.id))
  await refreshValidation(itemId)
}

// Acrescenta uma atualização a um caso (o caso passa a ser revisto no fecho de cada dia)
export async function addUpdate(itemId: string, content: string, trend: string) {
  await run(supabase.from('item_updates').insert({ item_id: itemId, content, trend, source: 'Cockpit' }))
}

// Acompanhamento (como os casos de saúde): revisto no fecho de cada dia, com feedback mantém-se/melhorou/piorou
export async function startTracking(itemId: string) {
  await run(supabase.from('items').update({ review_rule: 'case', carry_overs: 0, updated_at: now() }).eq('id', itemId))
  await recomputeReview(itemId)
}

// Parar de acompanhar: volta à revisão de domingo (o histórico de atualizações fica)
export function stopTracking(itemId: string, nextSunday: string) {
  return run(supabase.from('items').update({ review_rule: 'manual', next_review_at: nextSunday, updated_at: now() }).eq('id', itemId))
}

// ---------- Monitorização (migration 042) ----------
// Reflexão qualitativa sobre um item durante um período: de `every` em `every` dias, durante `days` dias.
// A primeira reflexão é no próximo fecho do dia; no fim, o fecho do dia escreve a síntese e decides.

export function startMonitor(itemId: string, days: number, every: number, question: string) {
  return run(supabase.rpc('monitor_start', { p_item_id: itemId, p_days: days, p_every: every, p_question: question.trim() || null }))
}

// Reflexão (texto) ou "hoje não" (null): marca a próxima data; no último dia passa à síntese
export function monitorStep(itemId: string, note: string | null) {
  return run(supabase.rpc('monitor_step', { p_item_id: itemId, p_note: note?.trim() || null, p_source: 'Cockpit' }))
}

export type MonitorDecision = 'complete' | 'extend' | 'stop' | 'action'

// concluir · prolongar (dias) · parar (volta à revisão normal) · ação (tarefa nova; o item fica concluído)
export function monitorFinish(itemId: string, decision: MonitorDecision, days?: number, title?: string) {
  return run(supabase.rpc('monitor_finish', { p_item_id: itemId, p_decision: decision, p_days: days ?? null, p_title: title?.trim() || null }))
}
