import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { ITEM_SELECT, loadRefs } from '../lib/queries'
import * as A from '../lib/actions'
import type { InboxItem, Refs } from '../lib/types'
import InboxCard from './InboxCard'

// Um registo dentro do briefing: o título abre o item ali mesmo, o ícone arquiva-o num clique (com "Anular").
// O mesmo registo pode aparecer em várias secções, por isso o que foi arquivado é partilhado pelo briefing todo.
type Ctx = {
  archived: Record<string, string> // id → estado anterior
  setArchived: (id: string, previous: string | null) => void
  open: string | null // "secção:id" aberto
  setOpen: (key: string | null) => void
  refresh: () => void
}
export const BriefingItems = createContext<Ctx | null>(null)

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function BriefingItem(props: { id?: string; section: string; title: string; before?: ReactNode; after?: ReactNode; className?: string; hint?: string }) {
  const ctx = useContext(BriefingItems)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { id, title, before, after, className = 'small', hint } = props
  if (!ctx || !id) return <div className={className}>{before}{title}{after}</div>

  const key = `${props.section}:${id}`
  const previous = ctx.archived[id]
  const isOpen = ctx.open === key
  const toggle = () => ctx.setOpen(isOpen ? null : key)

  async function act(fn: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(msg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={className}>
      <div className="b-item">
        <div className={`b-item-text ${previous ? 'b-archived' : ''}`}>
          {before}
          {/* span e não button: um button não parte as linhas a meio do texto */}
          <span role="button" tabIndex={0} className="b-item-link" aria-expanded={isOpen} title={hint ?? 'Abrir o item'}
            onClick={toggle} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() } }}>
            {title}
          </span>
          {after}
        </div>
        {previous ? (
          <button type="button" className="b-undo" disabled={busy}
            onClick={() => act(async () => { await A.updateItem(id, { status: previous }); ctx.setArchived(id, null) })}>
            Arquivado · Anular
          </button>
        ) : (
          <button type="button" className="b-archive" disabled={busy} title="Arquivar" aria-label={`Arquivar: ${title}`}
            onClick={() => act(async () => { const was = await A.archiveItem(id); ctx.setArchived(id, was); if (isOpen) ctx.setOpen(null) })}>
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 4h18v4H3zM5 8v12h14V8M10 12h4" />
            </svg>
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {isOpen && <OpenItem id={id} onClose={(changed) => { ctx.setOpen(null); if (changed) ctx.refresh() }} />}
    </div>
  )
}

function OpenItem({ id, onClose }: { id: string; onClose: (changed: boolean) => void }) {
  const [item, setItem] = useState<InboxItem | null>(null)
  const [refs, setRefs] = useState<Refs | null>(null)
  const [changed, setChanged] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    const { data, error } = await supabase.from('items').select(ITEM_SELECT + ', reviews ( result, notes, review_date )').eq('id', id).single()
    if (error) setError(error.message)
    else setItem(data as unknown as InboxItem)
  }
  useEffect(() => {
    load()
    loadRefs().then(setRefs).catch((e) => setError(msg(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  return (
    <div className="b-open">
      <button type="button" className="ghost small collapse" onClick={() => onClose(changed)}>▲ Fechar</button>
      {error && <p className="error">{error}</p>}
      {!error && (!item || !refs) && <p className="muted small">A abrir…</p>}
      {item && refs && <InboxCard item={item} refs={refs} mode="item" onChanged={() => { setChanged(true); load() }} />}
    </div>
  )
}
