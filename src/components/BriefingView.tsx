import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtDate, fmtEvent } from '../lib/format'
import BriefingItem, { BriefingItems } from './BriefingItem'
import { ITEM_STATUSES, ITEM_TYPES, PERSON_TYPES, TREND_LABELS } from '../lib/types'

type Participant = {
  id: string
  name: string
  type: string
  via: 'direct' | 'group'
  position: string | null
  restrictions: string | null
  health_recent: number
  plan_today?: string | null
  plan_flags?: {
    concerns: string[]
    exercises: {
      exercise: string; block: string | null; sets: string | null; reps: string | null; impact: string | null
      contraction?: string[]; validated: boolean; why: string[]; level?: 'green' | 'yellow' | 'red'
    }[]
  } | null
  alerts?: string[]
  open_cases?: { id?: string; title: string; days_open: number; updates: number; last_update: { at: string; trend: string; text: string } | null }[]
  recent: { id: string; title: string; type: string; category: string | null; status: string; created_at: string; due_at?: string | null }[]
}

type Briefing = {
  event: { id: string; title: string; type: string; start_at: string; end_at: string | null; all_day: boolean; location: string | null; status: string }
  groups: string[]
  gym?: { session: string; slot: number | null; gd: string | null; confirmed: boolean } | null
  participants: Participant[]
  items: { id: string; title: string; type: string; status: string; due_at: string | null; link: 'direct' | 'scope'; description: string | null }[]
  goals: { id: string; title: string; status: string }[]
  group_items?: { id: string; title: string; type: string; status: string; group: string; due_at: string | null; created_at: string }[]
  // conhecimento de eventos anteriores do mesmo cariz (migration 052)
  knowledge?: { id: string; title: string; description: string | null; learned_at: string; learned_in: string | null; same_opponent: boolean }[]
  gps_alerts?: { athlete: string; level: string; alert: string; health: string | null; date: string }[]
  pending_validation: number
}

const GYM_LABEL: Record<string, string> = { strength: 'STR', resilience: 'RES', 'speed-strength': 'Speed STR' }
// Avisos do plano: cor + emoji + texto (nunca só a cor)
const LEVEL: Record<string, string> = { red: '🔴 impacto alto', yellow: '🟡 impacto médio', green: '🟢 impacto baixo' }

// Briefing de Evento (nota 25): o que preciso de saber para este evento?
export default function BriefingView({ eventId }: { eventId: string }) {
  const [data, setData] = useState<Briefing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [archived, setArchivedMap] = useState<Record<string, string>>({})
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    let { data, error } = await supabase.rpc('event_briefing_full', { p_event_id: eventId })
    if (error) ({ data, error } = await supabase.rpc('event_briefing_data', { p_event_id: eventId })) // sem a migration 052
    setError(error ? error.message : null)
    if (!error) setData(data as Briefing)
  }, [eventId])

  useEffect(() => {
    load()
  }, [load])

  function setArchived(id: string, previous: string | null) {
    setArchivedMap((m) => {
      const n = { ...m }
      if (previous) n[id] = previous
      else delete n[id]
      return n
    })
  }

  if (error) return <p className="error">{error}</p>
  if (!data) return <p className="muted small">A preparar o briefing…</p>

  const alerts = data.participants.filter(
    (p) => p.restrictions || p.health_recent >= 2 || (p.alerts?.length ?? 0) > 0 || (p.open_cases?.length ?? 0) > 0,
  )
  const withNews = data.participants.filter((p) => p.recent.length > 0)
  const quiet = data.participants.filter((p) => p.recent.length === 0)

  return (
    <BriefingItems.Provider value={{ archived, setArchived, open, setOpen, refresh: load }}>
    <article className="card briefing">
      <header>
        <h3>📋 {data.event.title}</h3>
        <p className="muted small">
          {fmtEvent(data.event)}
          {data.event.location ? ` · 📍 ${data.event.location}` : ''}
          {data.groups.length ? ` · ${data.groups.join(', ')}` : ''}
          {data.event.status === 'Cancelled' ? ' · CANCELADO' : ''}
        </p>
      </header>

      {data.gym && (
        <section className="b-section">
          <h4>
            🏋️ Ginásio: {GYM_LABEL[data.gym.session] ?? data.gym.session}
            {data.gym.slot ? ` ${data.gym.slot === 1 ? '①' : '②'}` : ''}
            {data.gym.gd ? ` · ${data.gym.gd}` : ''}
            {!data.gym.confirmed && <span className="muted small"> · proposta por confirmar</span>}
          </h4>
          {data.participants.filter((p) => p.plan_today).length === 0 ? (
            <p className="muted small">Sem planos em vigor desta sessão para quem participa.</p>
          ) : (
            <div className="chips">
              {data.participants.filter((p) => p.plan_today).map((p) => (
                <span key={p.id} className="chip">{p.name} → {p.plan_today!.replace(/ - .+$/, '')}</span>
              ))}
            </div>
          )}
          {data.participants.filter((p) => p.plan_flags?.exercises?.length).map((p) => (
            <div key={`f${p.id}`} className="mention small">
              <b>⚠️ {p.name}</b> ({p.plan_flags!.concerns.join(', ')}) — no {p.plan_today!.replace(/ - .+$/, '')}:
              {p.plan_flags!.exercises.map((e, i) => (
                <div key={i} className={`flag flag-${e.level ?? 'yellow'}`}>
                  <span className="flag-tag">{LEVEL[e.level ?? 'yellow']}</span>
                  <span>
                    {e.exercise}{e.sets || e.reps ? ` (${[e.sets, e.reps].filter(Boolean).join(' × ')})` : ''} — {e.why.join('; ')}
                    {e.contraction?.length ? ` · ${e.contraction.join('/')}` : ''}
                    {!e.validated && <span className="muted"> · por validar</span>}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {alerts.length > 0 && (
        <section className="b-section alert">
          <h4>⚠️ Alertas</h4>
          {alerts.map((p) => (
            <div key={p.id} className="small">
              <b>{p.name}</b>
              {p.restrictions ? ` — restrições: ${p.restrictions}` : ''}
              {p.health_recent >= 2 ? ` — ${p.health_recent} registos de saúde nos últimos 10 dias` : ''}
              {(p.alerts ?? []).map((a, i) => <div key={`a${i}`}>🔴 {a}</div>)}
              {(p.open_cases ?? []).map((c, i) => (
                <BriefingItem key={`c${i}`} id={c.id} section={`case-${p.id}`} title={c.title} before="🩺 " after={
                  <>
                    {' '}· aberto há {c.days_open} {c.days_open === 1 ? 'dia' : 'dias'}
                    {c.last_update ? ` · ${TREND_LABELS[c.last_update.trend] ?? c.last_update.trend} (${fmtDate(c.last_update.at)}): ${c.last_update.text}` : ''}
                  </>
                } />
              ))}
            </div>
          ))}
        </section>
      )}

      {(data.gps_alerts?.length ?? 0) > 0 && (
        <section className="b-section">
          <h4>📡 Carga externa (GPS)</h4>
          {data.gps_alerts!.map((a, i) => (
            <div key={i} className="small">
              {a.level === 'red' ? '🔴' : '🟡'} <b>{a.athlete}</b>: {a.alert}{a.health ? ` · ⚕️ ${a.health}` : ''}
            </div>
          ))}
        </section>
      )}

      {data.goals.length > 0 && (
        <section className="b-section">
          <h4>🎯 Objetivos ativos</h4>
          {data.goals.map((g) => <BriefingItem key={g.id} id={g.id} section="goal" title={g.title} before="• " />)}
        </section>
      )}

      <section className="b-section">
        <h4>📝 Pontos para este evento</h4>
        {data.items.length === 0 && <div className="muted small">Nada ligado a este evento.</div>}
        {data.items.map((i) => (
          <BriefingItem key={i.id} id={i.id} section="event" title={i.title}
            before={<><span className={`badge type-${i.type}`}>{ITEM_TYPES[i.type] ?? i.type}</span>{' '}</>}
            after={
              <span className="muted">
                {i.link === 'scope' ? ' · regra' : ''}
                {i.status !== 'Open' ? ` · ${ITEM_STATUSES[i.status] ?? i.status}` : ''}
                {i.due_at ? ` · prazo ${fmtDate(i.due_at)}` : ''}
              </span>
            } />
        ))}
      </section>

      {(data.knowledge?.length ?? 0) > 0 && (
        <section className="b-section">
          <h4>💡 Do que já aprendeste em eventos como este</h4>
          {data.knowledge!.map((k) => (
            <BriefingItem key={k.id} id={k.id} section="knowledge" title={k.title} hint={k.description ?? undefined} before="• "
              after={<span className="muted"> · {k.learned_in ? `${k.learned_in}, ` : ''}{fmtDate(k.learned_at)}{k.same_opponent ? ' · mesmo adversário' : ''}</span>} />
          ))}
        </section>
      )}

      {(data.group_items?.length ?? 0) > 0 && (
        <section className="b-section">
          <h4>👥 Em aberto no grupo, 14 dias ({[...new Set(data.group_items!.map((i) => i.group))].join(', ')})</h4>
          {data.group_items!.map((i) => (
            <BriefingItem key={i.id} id={i.id} section="group" title={i.title}
              before={<><span className={`badge type-${i.type}`}>{ITEM_TYPES[i.type] ?? i.type}</span>{' '}</>}
              after={<span className="muted">{i.due_at ? ` · prazo ${fmtDate(i.due_at)}` : ` · ${fmtDate(i.created_at)}`}</span>} />
          ))}
        </section>
      )}

      <section className="b-section">
        <h4>👥 Quem participa ({data.participants.length}) · em aberto (14 dias)</h4>
        {data.participants.length === 0 && (
          <div className="muted small">Sem participantes registados. Diz no WhatsApp, por exemplo, "o Luke vem ao treino".</div>
        )}
        {withNews.map((p) => (
          <div key={p.id} className="b-person">
            <div className="small">
              <b>{p.name}</b> <span className="muted">{PERSON_TYPES[p.type] ?? p.type}{p.position ? ` · ${p.position}` : ''}</span>
            </div>
            {p.recent.map((r) => (
              <BriefingItem key={r.id} id={r.id} section={`person-${p.id}`} className="small muted" title={r.title} before="• "
                after={<> ({r.due_at ? `prazo ${fmtDate(r.due_at)}` : fmtDate(r.created_at)})</>} />
            ))}
          </div>
        ))}
        {quiet.length > 0 && (
          <div className="small muted" style={{ marginTop: 6 }}>
            Sem registos em aberto nos últimos 14 dias: {quiet.map((p) => p.name).join(', ')}
          </div>
        )}
      </section>

      {data.pending_validation > 0 && (
        <p className="small muted">Tens {data.pending_validation} {data.pending_validation === 1 ? 'item' : 'itens'} por validar na Inbox.</p>
      )}
    </article>
    </BriefingItems.Provider>
  )
}
