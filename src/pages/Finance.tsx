import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import * as F from '../lib/finance'

// Finanças pessoais e familiares (só monitorização): o mês face ao orçamento, os movimentos e as categorias.
// Os movimentos entram sobretudo pelo WhatsApp; aqui corrigem-se ou acrescentam-se à mão.
type View = 'month' | 'txs' | 'cats'
const HIDE_KEY = 'fin-hide'
const KIND_PT: Record<F.Kind, string> = { expense: 'Despesa', income: 'Receita', saving: 'Poupança' }
const fmtDay = new Intl.DateTimeFormat('pt-PT', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit' })
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function Finance() {
  const thisMonth = F.monthOf(F.todayYmd())
  const [view, setView] = useState<View>('month')
  const [month, setMonth] = useState(thisMonth)
  const [scope, setScope] = useState<F.Scope | 'all'>('all')
  const [data, setData] = useState<{ month: string; d: F.Data } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<{ text: string; undoId?: string } | null>(null)
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === '1')
  const [catFilter, setCatFilter] = useState('')
  const wanted = useRef(month)

  const load = useCallback(async () => {
    wanted.current = month
    try {
      const d = await F.loadFinance(month)
      if (wanted.current !== month) return // entretanto mudou de mês
      setData({ month, d })
      setError(null)
    } catch (e) {
      if (wanted.current === month) setError(`Não consegui carregar as finanças: ${msg(e)}`)
    }
  }, [month])
  useEffect(() => { load() }, [load])

  const d = data?.month === month ? data.d : null
  const money = (c: number) => (hidden ? '••• €' : F.eur(c))

  function toggleHidden() {
    localStorage.setItem(HIDE_KEY, hidden ? '0' : '1')
    setHidden(!hidden)
  }
  function goMonth(m: string) {
    setMonth(m)
    setNote(null)
  }
  async function undo(id: string) {
    try {
      await F.setTxStatus(id, 'active')
      setNote({ text: 'Movimento recuperado.' })
      await load()
    } catch (e) { setError(msg(e)) }
  }

  return (
    <>
      <div className="row fin-bar-top">
        <div className="seg">
          <button className={view === 'month' ? 'active' : ''} onClick={() => setView('month')}>Mês</button>
          <button className={view === 'txs' ? 'active' : ''} onClick={() => { setCatFilter(''); setView('txs') }}>Movimentos</button>
          <button className={view === 'cats' ? 'active' : ''} onClick={() => setView('cats')}>Categorias</button>
        </div>
        <button className="ghost small" title="Ocultar ou mostrar os valores" aria-pressed={hidden} onClick={toggleHidden}>{hidden ? '👁️ Mostrar' : '🙈 Ocultar'}</button>
      </div>

      <div className="week-nav">
        <button aria-label="Mês anterior" onClick={() => goMonth(F.addMonths(month, -1))}>‹</button>
        <span className="week-label">{F.monthLabel(month)}</span>
        <button aria-label="Mês seguinte" disabled={month >= thisMonth} onClick={() => goMonth(F.addMonths(month, 1))}>›</button>
      </div>
      {view !== 'cats' && (
        <div className="seg" role="group" aria-label="Âmbito">
          {(['all', 'personal', 'family'] as const).map((s) => (
            <button key={s} className={scope === s ? 'active' : ''} aria-pressed={scope === s} onClick={() => setScope(s)}>
              {s === 'all' ? 'Tudo' : s === 'personal' ? 'Pessoal' : 'Família'}
            </button>
          ))}
        </div>
      )}

      {error && <p className="error" role="alert">{error} <button className="ghost small" onClick={load}>Tentar outra vez</button></p>}
      {note && (
        <p className="small" role="status">
          {note.text} {note.undoId && <button className="ghost small" onClick={() => undo(note.undoId!)}>Desfazer</button>}
        </p>
      )}
      {d?.truncated && <p className="error">Há mais de 1000 movimentos neste mês: os totais estão incompletos.</p>}
      {!d ? (!error && <p className="muted">A carregar…</p>) : view === 'month' ? (
        <Month d={d} month={month} scope={scope} money={money}
          onCategory={(id) => { setCatFilter(id); setView('txs') }} onBudgets={() => setView('cats')} />
      ) : view === 'txs' ? (
        <Movements key={month} d={d} month={month} scope={scope} money={money} hidden={hidden} catFilter={catFilter} setCatFilter={setCatFilter}
          onChanged={async (n) => { setNote(n); await load() }} />
      ) : (
        <Categories key={month} d={d} month={month} hidden={hidden} onChanged={async (text) => { setNote({ text }); await load() }} />
      )}
    </>
  )
}

// ---------- Mês ----------

function Month({ d, month, scope, money, onCategory, onBudgets }: {
  d: F.Data; month: string; scope: F.Scope | 'all'; money: (c: number) => string
  onCategory: (id: string) => void; onBudgets: () => void
}) {
  const s = useMemo(() => F.summarize(d, month, scope), [d, month, scope])
  const hasBudgets = s.budgetTotal > 0
  // Sem orçamento, a barra mostra o peso da categoria no gasto do mês
  return (
    <>
      <section className="tiles fin-tiles">
        <div className="tile"><span className="tile-label">Despesas</span><span className="tile-value">{money(s.expense)}</span></div>
        <div className="tile"><span className="tile-label">Receitas</span><span className="tile-value">{money(s.income)}</span></div>
        <div className="tile"><span className="tile-label">Poupança e investimentos</span><span className="tile-value">{money(s.saving)}</span></div>
        <div className="tile"><span className="tile-label">Saldo do mês</span><span className="tile-value">{money(s.balance)}</span></div>
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Despesas por categoria</h3>
          {scope !== 'personal' && <button className="ghost small" onClick={onBudgets}>{hasBudgets ? 'Orçamentos' : 'Definir orçamentos'}</button>}
        </div>
        {hasBudgets && (
          <p className="small muted">Categorias com orçamento: {money(s.budgetSpent)} de {money(s.budgetTotal)}</p>
        )}
        {scope === 'family' && hasBudgets && <p className="small muted">Orçamentos só da família: não contam o que é pessoal.</p>}
        {scope === 'personal' && <p className="small muted">Os orçamentos veem-se em "Tudo" (geral) e em "Família".</p>}
        {!s.rows.length && <p className="muted small">Sem despesas neste mês. Regista pelo WhatsApp: "gastei 23€ no supermercado".</p>}
        {s.rows.map((r) => {
          const over = r.budget != null && r.spent > r.budget
          const near = !over && (r.pct ?? 0) >= 80
          const share = s.expense ? Math.round((100 * r.spent) / s.expense) : 0
          return (
            <button key={r.cat.id} className="fin-cat" onClick={() => onCategory(r.cat.id)} title="Ver movimentos">
              <span className="fin-cat-head">
                <span>{r.cat.emoji} {r.cat.name}</span>
                <span className="fin-num">{money(r.spent)}{r.budget != null && <span className="muted"> de {money(r.budget)}</span>}</span>
              </span>
              <span className="fin-track" aria-hidden="true">
                <span className={`fin-fill${over ? ' over' : near ? ' near' : ''}`} style={{ width: `${Math.min(100, r.pct ?? share)}%` }} />
              </span>
              <span className="small muted">
                {r.budget == null ? `${share}% das despesas${scope === 'personal' ? '' : scope === 'family' ? ' · sem orçamento da família' : ' · sem orçamento geral'}`
                  : over ? `🔴 ${r.pct}% · ${money(r.spent - r.budget)} acima`
                  : `${near ? '⚠️' : '🟢'} ${r.pct}% · restam ${money(r.budget - r.spent)}`}
              </span>
            </button>
          )
        })}
      </section>
    </>
  )
}

// ---------- Movimentos ----------

function Movements({ d, month, scope, money, hidden, catFilter, setCatFilter, onChanged }: {
  d: F.Data; month: string; scope: F.Scope | 'all'; money: (c: number) => string; hidden: boolean
  catFilter: string; setCatFilter: (id: string) => void; onChanged: (n: { text: string; undoId?: string }) => Promise<void>
}) {
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<string | null>(null) // id, ou "new"
  const cat = (id: string | null) => d.categories.find((c) => c.id === id)
  const list = d.txs.filter((t) => {
    if (scope !== 'all' && t.scope !== scope) return false
    if (catFilter && t.category_id !== catFilter) return false
    return !q.trim() || F.fold([t.merchant, t.description, cat(t.category_id)?.name, KIND_PT[t.kind]].filter(Boolean).join(' ')).includes(F.fold(q))
  })
  const done = async (n: { text: string; undoId?: string }) => { setEditing(null); await onChanged(n) }

  return (
    <>
      <div className="row filters fin-filters">
        <input type="search" placeholder="Procurar loja, descrição…" aria-label="Procurar" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={catFilter} aria-label="Categoria" onChange={(e) => setCatFilter(e.target.value)}>
          <option value="">Todas as categorias</option>
          {d.categories.filter((c) => c.active || d.txs.some((t) => t.category_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
        </select>
        <button className="primary" disabled={hidden} onClick={() => setEditing('new')}>+ Movimento</button>
      </div>
      {hidden && <p className="small muted">Mostra os valores para acrescentar ou corrigir movimentos.</p>}
      {editing === 'new' && !hidden && <TxForm d={d} month={month} tx={null} onCancel={() => setEditing(null)} onDone={done} />}
      {!list.length && <p className="empty">Sem movimentos.</p>}
      {list.map((t) => {
        if (editing === t.id && !hidden) return <TxForm key={t.id} d={d} month={month} tx={t} onCancel={() => setEditing(null)} onDone={done} />
        const c = cat(t.category_id)
        const what = [t.merchant, t.description].filter(Boolean).join(' · ')
        return (
          <button key={t.id} className="item-row" disabled={hidden} onClick={() => setEditing(t.id)}>
            <span aria-hidden="true">{c?.emoji ?? '🐷'}</span>
            <span className="item-row-main">
              <span className="item-row-title">{what || c?.name || KIND_PT[t.kind]}</span>
              <span className="small muted">
                {fmtDay.format(new Date(t.occurred_on))}{what || !c ? ` · ${c?.name ?? KIND_PT[t.kind]}` : ''}{t.scope === 'family' ? ' · família' : ''}{t.recorded_by === 'family' ? ' · 📲 registado pela família' : ''}
              </span>
            </span>
            <span className="fin-num">{t.kind === 'income' ? '+' : ''}{money(F.cents(t.amount))}</span>
          </button>
        )
      })}
    </>
  )
}

function TxForm({ d, month, tx, onCancel, onDone }: {
  d: F.Data; month: string; tx: F.Tx | null; onCancel: () => void; onDone: (n: { text: string; undoId?: string }) => Promise<void>
}) {
  const today = F.todayYmd()
  const [kind, setKind] = useState<F.Kind>(tx?.kind ?? 'expense')
  const [amount, setAmount] = useState(tx ? F.amountInput(tx.amount) : '')
  const [day, setDay] = useState(tx?.occurred_on ?? (F.monthOf(today) === month ? today : month))
  const [categoryId, setCategoryId] = useState(tx?.category_id ?? '')
  const [merchant, setMerchant] = useState(tx?.merchant ?? '')
  const [description, setDescription] = useState(tx?.description ?? '')
  const [scope, setScope] = useState<F.Scope>(tx?.scope ?? 'personal')
  const [scopeTouched, setScopeTouched] = useState(Boolean(tx))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cats = d.categories.filter((c) => c.kind === kind && (c.active || c.id === tx?.category_id))

  function pickCategory(id: string) {
    setCategoryId(id)
    if (!scopeTouched) setScope(d.categories.find((c) => c.id === id)?.family_default ? 'family' : 'personal')
  }
  function pickKind(k: F.Kind) {
    setKind(k)
    // Se só há uma categoria deste tipo (ex: poupança), fica logo escolhida
    const only = d.categories.filter((c) => c.kind === k && c.active)
    pickCategory(only.length === 1 ? only[0].id : '')
  }
  async function run(f: () => Promise<{ text: string; undoId?: string }>) {
    setBusy(true)
    setError(null)
    try { await onDone(await f()) } catch (e) { setError(msg(e)); setBusy(false) }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    const n = F.parseAmount(amount)
    if (!n) return setError('Escreve um valor válido, por exemplo 23,50.')
    if (!day) return setError('Escolhe o dia.')
    if (day > today) return setError('Esse dia ainda não chegou.')
    if (!categoryId) return setError('Escolhe a categoria.')
    run(async () => {
      const learned = await F.saveTx({
        kind, amount: n, occurred_on: day, category_id: categoryId,
        merchant: merchant.trim() || null, description: description.trim() || null, scope,
      }, tx)
      const elsewhere = F.monthOf(day) !== month ? ` Está em ${F.monthLabel(F.monthOf(day))}.` : ''
      return { text: `✓ Movimento guardado.${elsewhere}${learned ? ` Da próxima vez, ${learned} fica em ${d.categories.find((c) => c.id === categoryId)?.name}.` : ''}` }
    })
  }

  return (
    <form className={`card stack${busy ? ' busy' : ''}`} onSubmit={submit}>
      <div className="seg" role="group" aria-label="Tipo">
        {(['expense', 'income', 'saving'] as const).map((k) => (
          <button type="button" key={k} className={kind === k ? 'active' : ''} aria-pressed={kind === k} onClick={() => k !== kind && pickKind(k)}>{KIND_PT[k]}</button>
        ))}
      </div>
      <div className="fin-form">
        <label>Valor (€)<input inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="23,50" /></label>
        <label>Dia<input type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <label>Categoria
          <select value={categoryId} onChange={(e) => pickCategory(e.target.value)}>
            <option value="">Escolher…</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
          </select>
        </label>
        <label>Loja ou entidade<input maxLength={80} value={merchant} onChange={(e) => setMerchant(e.target.value)} /></label>
        <label>Descrição<input maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <label>Âmbito
          <select value={scope} onChange={(e) => { setScope(e.target.value as F.Scope); setScopeTouched(true) }}>
            <option value="personal">Pessoal</option>
            <option value="family">Família</option>
          </select>
        </label>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="row">
        <button className="primary" disabled={busy}>Guardar</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancelar</button>
        {tx && (
          <button type="button" className="ghost fin-del" onClick={() => run(async () => {
            await F.setTxStatus(tx.id, 'cancelled')
            return { text: 'Movimento apagado.', undoId: tx.id }
          })}>Apagar</button>
        )}
      </div>
    </form>
  )
}

// ---------- Categorias e orçamentos ----------

function Categories({ d, month, hidden, onChanged }: { d: F.Data; month: string; hidden: boolean; onChanged: (text: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('')
  const [kind, setKind] = useState<F.Kind>('expense')
  const [error, setError] = useState<string | null>(null)

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Dá um nome à categoria.')
    try {
      const same = d.categories.filter((c) => c.kind === kind)
      await F.addCategory(name.trim(), kind, emoji.trim(), Math.max(0, ...same.map((c) => c.sort)) + 1)
      setName(''); setEmoji(''); setError(null)
      await onChanged(`✓ Categoria "${name.trim()}" criada. O WhatsApp já a pode usar.`)
    } catch (err) { setError(msg(err)) }
  }

  return (
    <>
      <p className="small muted">
        Os orçamentos que mudares valem a partir de {F.monthLabel(month)}; os meses anteriores ficam como estavam. Vazio = sem orçamento.
        O geral conta pessoal e família; o da família conta só o que é da família. Podes ter um, outro ou ambos.
      </p>
      {(['expense', 'income', 'saving'] as const).map((k) => (
        <section key={k}>
          <h2 className="section-title">{k === 'expense' ? 'Despesas' : k === 'income' ? 'Receitas' : 'Poupança'}</h2>
          {d.categories.filter((c) => c.kind === k).map((c) => (
            <CategoryRow key={c.id} c={c} month={month} budget={F.budgetFor(d.budgets, c.id, month)} familyBudget={F.budgetFor(d.budgets, c.id, month, 'family')} hidden={hidden} onChanged={onChanged} />
          ))}
        </section>
      ))}
      <form className="card stack" onSubmit={add}>
        <h3>Nova categoria</h3>
        <div className="fin-form">
          <label>Nome<input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Animais" /></label>
          <label>Emoji<input maxLength={8} value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="🐶" /></label>
          <label>Tipo
            <select value={kind} onChange={(e) => setKind(e.target.value as F.Kind)}>
              <option value="expense">Despesa</option>
              <option value="income">Receita</option>
              <option value="saving">Poupança</option>
            </select>
          </label>
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="row"><button className="primary">Criar</button></div>
      </form>
    </>
  )
}

function CategoryRow({ c, month, budget, familyBudget, hidden, onChanged }: {
  c: F.Category; month: string; budget: number | null; familyBudget: number | null; hidden: boolean; onChanged: (text: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(c.name)
  const [emoji, setEmoji] = useState(c.emoji)
  const [family, setFamily] = useState(c.family_default)
  const [active, setActive] = useState(c.active)
  const [amount, setAmount] = useState(budget ? F.amountInput(budget / 100) : '')
  const [famAmount, setFamAmount] = useState(familyBudget ? F.amountInput(familyBudget / 100) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function toggle() {
    // Abre sempre com o que está gravado
    setName(c.name); setEmoji(c.emoji); setFamily(c.family_default); setActive(c.active)
    setAmount(budget ? F.amountInput(budget / 100) : ''); setFamAmount(familyBudget ? F.amountInput(familyBudget / 100) : ''); setError(null)
    setOpen(!open)
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('A categoria precisa de um nome.')
    const n = amount.trim() ? F.parseAmount(amount) : 0
    const fam = famAmount.trim() ? F.parseAmount(famAmount) : 0
    if (n == null || fam == null) return setError('Escreve um orçamento válido, por exemplo 200, ou deixa vazio.')
    setBusy(true)
    setError(null)
    try {
      if (name.trim() !== c.name || (emoji.trim() || '💶') !== c.emoji || family !== c.family_default || active !== c.active) {
        await F.saveCategory({ name: name.trim(), emoji: emoji.trim() || '💶', family_default: family, active }, c.id)
      }
      if (c.kind === 'expense' && F.cents(n) !== (budget ?? 0)) await F.setBudget(c.id, 'all', month, n)
      if (c.kind === 'expense' && F.cents(fam) !== (familyBudget ?? 0)) await F.setBudget(c.id, 'family', month, fam)
      setOpen(false)
      await onChanged(`✓ ${name.trim()} guardada.`)
    } catch (err) { setError(msg(err)) } finally { setBusy(false) }
  }

  if (!open || hidden) {
    return (
      <button className="item-row" disabled={hidden} onClick={toggle}>
        <span aria-hidden="true">{c.emoji}</span>
        <span className="item-row-main">
          <span className={c.active ? '' : 'muted'}>{c.name}</span>
          {(c.family_default || !c.active) && <span className="small muted">{[c.family_default && 'família por omissão', !c.active && 'desativada'].filter(Boolean).join(' · ')}</span>}
        </span>
        {c.kind === 'expense' && (
          <span className="fin-budgets">
            {budget != null && <span className="fin-num">{hidden ? '••• €' : F.eur(budget)}</span>}
            {familyBudget != null && <span className="fin-num small">família {hidden ? '••• €' : F.eur(familyBudget)}</span>}
            {budget == null && familyBudget == null && <span className="small muted">sem orçamento</span>}
          </span>
        )}
      </button>
    )
  }
  return (
    <form className={`card stack${busy ? ' busy' : ''}`} onSubmit={submit}>
      <div className="fin-form">
        {c.kind === 'expense' && <label>Orçamento geral (€/mês)<input inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="sem orçamento" /></label>}
        {c.kind === 'expense' && <label>Só família (€/mês)<input inputMode="decimal" value={famAmount} onChange={(e) => setFamAmount(e.target.value)} placeholder="sem orçamento" /></label>}
        <label>Nome<input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Emoji<input maxLength={8} value={emoji} onChange={(e) => setEmoji(e.target.value)} /></label>
      </div>
      {c.kind === 'expense' && <label className="inline"><input type="checkbox" checked={family} onChange={(e) => setFamily(e.target.checked)} /> Conta como família por omissão</label>}
      <label className="inline"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Ativa (aparece nas listas e no WhatsApp)</label>
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="row">
        <button className="primary" disabled={busy}>Guardar</button>
        <button type="button" className="ghost" onClick={toggle}>Cancelar</button>
      </div>
    </form>
  )
}
