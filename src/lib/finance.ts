import { supabase } from './supabase'

// Finanças pessoais (migração 066, só monitorização). Contas sempre em cêntimos inteiros, para não acumular erros.
// As regras são as mesmas das funções SQL usadas pelo WhatsApp (fin_month_summary, fin_budget_status).
export type Kind = 'expense' | 'income' | 'saving'
export type Scope = 'personal' | 'family'
export type Category = { id: string; name: string; kind: Kind; emoji: string; family_default: boolean; active: boolean; sort: number }
// scope 'all' = orçamento geral (pessoal + família); 'family' = só conta o que é da família
export type BudgetScope = 'all' | 'family'
export type Budget = { category_id: string; scope: BudgetScope; valid_from: string; amount: number }
export type Tx = {
  id: string; occurred_on: string; amount: number; kind: Kind; category_id: string | null
  description: string | null; merchant: string | null; scope: Scope; source: string; recorded_by: 'owner' | 'family'
}
export type TxDraft = Omit<Tx, 'id' | 'source' | 'recorded_by'>
export type Data = { categories: Category[]; budgets: Budget[]; txs: Tx[]; truncated: boolean }

const TX = 'id, occurred_on, amount, kind, category_id, description, merchant, scope, source, recorded_by'
const PAGE = 1000

export const cents = (n: number) => Math.round(Number(n) * 100)
export const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

export function eur(c: number): string {
  const abs = (Math.abs(c) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
  return `${c < 0 ? '−' : ''}${abs}\u00a0€`
}

// "23,50", "1.200", "1 200,00 €", "1200.5" → 1200.5; null se não for um valor
export function parseAmount(s: string): number | null {
  let t = s.replace(/[\s\u00a0€]/g, '')
  if (t.includes(',')) {
    if (!/^(\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/.test(t)) return null
    t = t.replace(/\./g, '').replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  const n = Number(t)
  return n < 1_000_000 ? n : null
}
export const amountInput = (n: number) => Number(n).toFixed(2).replace('.', ',')

export const todayYmd = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date())
export const monthOf = (ymd: string) => `${ymd.slice(0, 7)}-01`
export function addMonths(month: string, n: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1))
  return d.toISOString().slice(0, 10)
}
const longMonth = new Intl.DateTimeFormat('pt-PT', { timeZone: 'UTC', month: 'long', year: 'numeric' })
export const monthLabel = (month: string) => longMonth.format(new Date(month))

// Orçamento em vigor num mês: o último definido até lá; 0 = sem orçamento
export function budgetFor(budgets: Budget[], categoryId: string, month: string, scope: BudgetScope = 'all'): number | null {
  const b = budgets.filter((x) => x.category_id === categoryId && x.scope === scope && x.valid_from <= month).sort((a, z) => (a.valid_from < z.valid_from ? 1 : -1))[0]
  return b && cents(b.amount) > 0 ? cents(b.amount) : null
}

export type Row = { cat: Category; spent: number; budget: number | null; pct: number | null }
export function summarize(d: Data, month: string, scope: Scope | 'all') {
  const txs = d.txs.filter((t) => scope === 'all' || t.scope === scope)
  const sum = (f: (t: Tx) => boolean) => txs.filter(f).reduce((a, t) => a + cents(t.amount), 0)
  const income = sum((t) => t.kind === 'income'), expense = sum((t) => t.kind === 'expense'), saving = sum((t) => t.kind === 'saving')
  const rows: Row[] = d.categories.filter((c) => c.kind === 'expense').map((cat) => {
    const spent = sum((t) => t.category_id === cat.id)
    // Cada vista compara com o seu orçamento: Tudo com o geral, Família com o da família; o pessoal não tem
    const budget = scope === 'personal' ? null : budgetFor(d.budgets, cat.id, month, scope)
    return { cat, spent, budget, pct: budget ? Math.round((100 * spent) / budget) : null }
  }).filter((r) => r.spent > 0 || r.budget != null)
    .sort((a, b) => b.spent - a.spent || a.cat.sort - b.cat.sort)
  const budgeted = rows.filter((r) => r.budget != null)
  return {
    income, expense, saving, balance: income - expense - saving, rows,
    budgetTotal: budgeted.reduce((a, r) => a + r.budget!, 0), budgetSpent: budgeted.reduce((a, r) => a + r.spent, 0),
  }
}

export async function loadFinance(month: string): Promise<Data> {
  const [c, b, t] = await Promise.all([
    supabase.from('fin_categories').select('id, name, kind, emoji, family_default, active, sort').order('sort').order('name'),
    supabase.from('fin_budgets').select('category_id, scope, valid_from, amount'),
    supabase.from('fin_transactions').select(TX).eq('status', 'active').gte('occurred_on', month).lt('occurred_on', addMonths(month, 1))
      .order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).limit(PAGE),
  ])
  const err = c.error ?? b.error ?? t.error
  if (err) throw new Error(err.message)
  return { categories: c.data as Category[], budgets: b.data as Budget[], txs: t.data as Tx[], truncated: t.data!.length >= PAGE }
}

function check(r: { error: { message: string } | null }) {
  if (r.error) throw new Error(r.error.message)
}

// Grava um movimento. Ao mudar a categoria de uma loja, aprende a regra (como no WhatsApp): devolve o nome da loja.
export async function saveTx(draft: TxDraft, before: Tx | null): Promise<string | null> {
  if (before) {
    const r = await supabase.from('fin_transactions').update({ ...draft, updated_at: new Date().toISOString() }).eq('id', before.id).select('id')
    check(r)
    if (!r.data?.length) throw new Error('Este movimento já não existe. Atualiza a página.')
  } else check(await supabase.from('fin_transactions').insert({ ...draft, source: 'cockpit' }))
  if (!before || !draft.category_id || !draft.merchant || draft.category_id === before.category_id) return null
  check(await supabase.from('fin_merchant_rules').upsert({ pattern: fold(draft.merchant), category_id: draft.category_id }))
  return draft.merchant
}

// Nunca apaga a sério: fica anulado e pode ser recuperado
export async function setTxStatus(id: string, status: 'active' | 'cancelled') {
  check(await supabase.from('fin_transactions').update({ status, updated_at: new Date().toISOString() }).eq('id', id))
}

export async function setBudget(categoryId: string, scope: BudgetScope, month: string, amount: number) {
  check(await supabase.from('fin_budgets').upsert({ category_id: categoryId, scope, valid_from: month, amount }))
}

export async function saveCategory(c: Pick<Category, 'name' | 'emoji' | 'family_default' | 'active'>, id: string) {
  const r = await supabase.from('fin_categories').update(c).eq('id', id)
  if (r.error?.message.includes('duplicate key')) throw new Error(`Já existe uma categoria chamada "${c.name}".`)
  check(r)
}

export async function addCategory(name: string, kind: Kind, emoji: string, sort: number) {
  const r = await supabase.from('fin_categories').insert({ name, kind, emoji: emoji || '💶', sort })
  if (r.error?.message.includes('duplicate key')) throw new Error(`Já existe uma categoria chamada "${name}".`)
  check(r)
}
