import { n, type Row } from './stats'

// Benfica vs adversário, com as médias da época (view stat_team_season).
// Em cada linha, a vantagem é de quem está melhor classificado na competição nesse indicador (1.º = melhor).
// Equilibrado: até 1 lugar de diferença em 12 equipas (proporcional nas competições maiores: 4 lugares em 48).
// Nos duelos (o nosso ataque vs a defesa deles e vice-versa) compara-se a posição de cada lado no seu indicador.
export type Better = 'high' | 'low' | 'none'
export type Side = { key: string; better: Better; unit?: '%'; digits?: number }
export type Duel = { label: string; us: Side; them: Side; hint?: string }
export type DuelResult = Duel & { usV: number | null; themV: number | null; usRk: number | null; themRk: number | null; edge: 'us' | 'them' | 'even' | null }

export const GROUPS: { title: string; duels: Duel[] }[] = [
  {
    title: 'Geral',
    duels: [
      { label: 'Net rating', us: { key: 'netrtg', better: 'high' }, them: { key: 'netrtg', better: 'high' }, hint: 'pontos marcados − sofridos por 100 posses' },
      { label: 'Pontos marcados', us: { key: 'pts', better: 'high' }, them: { key: 'pts', better: 'high' } },
      { label: 'Pontos sofridos', us: { key: 'opp_pts', better: 'low' }, them: { key: 'opp_pts', better: 'low' } },
      { label: 'Ritmo (posses)', us: { key: 'pace', better: 'none' }, them: { key: 'pace', better: 'none' } },
    ],
  },
  {
    title: 'O nosso ataque vs a defesa deles',
    duels: [
      { label: 'Pontos por 100 posses', us: { key: 'ortg', better: 'high' }, them: { key: 'drtg', better: 'low' }, hint: 'o nosso ORtg vs o DRtg deles' },
      { label: 'eFG%', us: { key: 'efg_pct', better: 'high', unit: '%' }, them: { key: 'opp_efg_pct', better: 'low', unit: '%' }, hint: 'o nosso lançamento vs o que eles permitem' },
      { label: 'Perdas por jogo', us: { key: 'tov', better: 'low' }, them: { key: 'opp_tov', better: 'high' }, hint: 'as nossas perdas vs as perdas que eles forçam' },
      { label: 'Ressalto ofensivo', us: { key: 'orb_pct', better: 'high', unit: '%' }, them: { key: 'drb_pct', better: 'high', unit: '%' }, hint: 'o nosso RO% vs o RD% deles' },
    ],
  },
  {
    title: 'O ataque deles vs a nossa defesa',
    duels: [
      { label: 'Pontos por 100 posses', us: { key: 'drtg', better: 'low' }, them: { key: 'ortg', better: 'high' }, hint: 'o nosso DRtg vs o ORtg deles' },
      { label: 'eFG%', us: { key: 'opp_efg_pct', better: 'low', unit: '%' }, them: { key: 'efg_pct', better: 'high', unit: '%' }, hint: 'o que permitimos vs o lançamento deles' },
      { label: 'Perdas por jogo', us: { key: 'opp_tov', better: 'high' }, them: { key: 'tov', better: 'low' }, hint: 'as perdas que forçamos vs as perdas deles' },
      { label: 'Ressalto ofensivo', us: { key: 'drb_pct', better: 'high', unit: '%' }, them: { key: 'orb_pct', better: 'high', unit: '%' }, hint: 'o nosso RD% vs o RO% deles' },
    ],
  },
  {
    title: 'Estilo e lançamento',
    duels: [
      { label: '3 pts %', us: { key: 'fg3_pct', better: 'high', unit: '%' }, them: { key: 'fg3_pct', better: 'high', unit: '%' } },
      { label: 'Taxa de triplos', us: { key: 'fg3a_rate', better: 'none', unit: '%' }, them: { key: 'fg3a_rate', better: 'none', unit: '%' }, hint: '% dos lançamentos que são triplos' },
      { label: 'Idas à linha (FT rate)', us: { key: 'ft_rate', better: 'high', unit: '%' }, them: { key: 'ft_rate', better: 'high', unit: '%' } },
      { label: 'Lances livres %', us: { key: 'ft_pct', better: 'high', unit: '%' }, them: { key: 'ft_pct', better: 'high', unit: '%' } },
      { label: 'Assistências por jogo', us: { key: 'ast', better: 'high' }, them: { key: 'ast', better: 'high' } },
      { label: 'Roubos por jogo', us: { key: 'stl', better: 'high' }, them: { key: 'stl', better: 'high' } },
    ],
  },
]

// Posição de uma equipa num indicador (1 = melhor; empates partilham a posição)
export function rankOf(season: Row[], teamId: string, s: Side): number | null {
  const mine = n(season.find((r) => r.team_id === teamId)?.[s.key])
  if (mine == null || s.better === 'none') return null
  const better = season.filter((r) => {
    const v = n(r[s.key])
    return v != null && (s.better === 'high' ? v > mine : v < mine)
  }).length
  return better + 1
}

export const evenGap = (teams: number) => Math.max(1, Math.round(teams / 12))

export function duels(season: Row[], usId: string, themId: string) {
  const row = (id: string) => season.find((r) => r.team_id === id)
  const even = evenGap(season.length)
  return GROUPS.map((g) => ({
    title: g.title,
    rows: g.duels.map((d): DuelResult => {
      const usRk = rankOf(season, usId, d.us), themRk = rankOf(season, themId, d.them)
      const edge = usRk == null || themRk == null ? null : Math.abs(usRk - themRk) <= even ? 'even' : usRk < themRk ? 'us' : 'them'
      return { ...d, usV: n(row(usId)?.[d.us.key]), themV: n(row(themId)?.[d.them.key]), usRk, themRk, edge }
    }),
  }))
}

