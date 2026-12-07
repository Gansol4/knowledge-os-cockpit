// Monitorização (migration 042): contas de datas partilhadas pelos cartões da Revisão e dos Itens
import { localDay } from './format'
import type { Monitor } from './types'

export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

// "dia 3 de 14" (o 1.º dia é o dia em que começou; until é o último dia, incluído)
export function monitorDay(m: Monitor) {
  return Math.min(Math.max(dayDiff(m.started, localDay(0)) + 1, 1), m.days)
}
