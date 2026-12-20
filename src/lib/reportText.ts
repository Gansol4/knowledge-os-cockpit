import type { Comp, Metric } from './stats'
import type { Lang } from './scoutText'

// Textos do relatório pós-jogo em português e inglês (imagem, PDF e resumo copiado). Os botões ficam em português.
const TEXT = {
  pt: {
    locale: 'pt-PT', home: 'Casa', away: 'Fora', round: 'J', win: 'Vitória', loss: 'Derrota', draw: 'Empate', avg: 'média',
    inComp: (c: Comp) => c.inComp,
    devTitle: 'O que fugiu à média',
    devNote: (k: number, c: Comp) => `Este jogo comparado com os outros ${k} jogos da época ${c.inComp}. Seta e % = diferença face à média (no net rating, em pontos): azul é melhor para nós, laranja é pior. A barra só ganha cor quando o desvio é raro, ~1 jogo em cada 5 (|z| ≥ 1,28).`,
    better: 'melhor que a média', worse: 'pior que a média', info: 'só informativo', calm: 'dentro do habitual',
    game: 'Jogo', mean: 'Média', diff: 'Dif.', axisWorse: 'pior', axisBetter: 'melhor',
    trends: 'Tendências (últimos 3 jogos)', trendTeam: 'Equipa', trendPlayers: 'Jogadores', before: 'antes',
    trendNote: 'Média dos últimos 3 jogos comparada com a dos jogos anteriores da época nesta competição, até à data deste jogo. Só aparece quando os 3 jogos vão no mesmo sentido (precisa de ≥ 6 jogos).',
    better3: 'a melhorar', worse3: 'a piorar', up3: 'a subir', down3: 'a descer',
    flags: 'Destaques individuais', inGames: (k: number) => `em ${k} jogos`, players: 'Jogadores', player: 'Jogador', few: 'sem jogos suficientes',
    playersNote: '* titular · ▲/▼ = acima/abaixo da média do próprio jogador, quando foge ao habitual (≥ 3 jogos para comparar); azul é melhor, laranja é pior',
    season: (c: Comp, k: number) => `N${c.inComp.slice(1)} · época (${k} jogos)`,
    ranks: (k: number) => `Posição entre ${k} equipas (1.º = melhor; na defesa, perdas e eFG% adversário, menos é melhor).`,
    source: 'Fonte', ord: (r: number | null) => (r == null ? '–' : `${r}.º`),
    tTeam: 'Fora da média (coletivo)', tNone: 'Sem desvios grandes no coletivo.', tInd: 'Individual',
    tRanks: (c: Comp, a: string, b: string, d: string, k: number) => `*N${c.inComp.slice(1)}:* net rating ${a}, ataque ${b}, defesa ${d} (de ${k})`,
  },
  en: {
    locale: 'en-GB', home: 'Home', away: 'Away', round: 'R', win: 'Win', loss: 'Loss', draw: 'Draw', avg: 'avg',
    inComp: (c: Comp) => c.inCompEn,
    devTitle: 'What was out of the ordinary',
    devNote: (k: number, c: Comp) => `This game compared with our other ${k} games this season ${c.inCompEn}. Arrow and % = difference from the average (net rating: in points): blue is better for us, orange is worse. The bar is only coloured when the deviation is rare, ~1 game in 5 (|z| ≥ 1.28).`,
    better: 'better than average', worse: 'worse than average', info: 'context only', calm: 'within the usual range',
    game: 'Game', mean: 'Avg', diff: 'Diff.', axisWorse: 'worse', axisBetter: 'better',
    trends: 'Trends (last 3 games)', trendTeam: 'Team', trendPlayers: 'Players', before: 'before',
    trendNote: 'Average of the last 3 games compared with the earlier games this season in this competition, up to the date of this game. Only shown when all 3 games point the same way (needs ≥ 6 games).',
    better3: 'improving', worse3: 'getting worse', up3: 'going up', down3: 'going down',
    flags: 'Individual highlights', inGames: (k: number) => `over ${k} games`, players: 'Players', player: 'Player', few: 'not enough games',
    playersNote: "* starter · ▲/▼ = above/below the player's own average, when out of the ordinary (≥ 3 games to compare); blue is better, orange is worse",
    season: (c: Comp, k: number) => `${c.inCompEn[0].toUpperCase()}${c.inCompEn.slice(1)} · season (${k} games)`,
    ranks: (k: number) => `Rank among ${k} teams (1st = best; for defence, turnovers and opponent eFG%, lower is better).`,
    source: 'Source',
    ord: (r: number | null) => (r == null ? '–' : `${r}${r % 100 >= 11 && r % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][r % 10] ?? 'th'}`),
    tTeam: 'Out of the ordinary (team)', tNone: 'No big team deviations.', tInd: 'Individual',
    tRanks: (c: Comp, a: string, b: string, d: string, k: number) => `*${c.inCompEn[0].toUpperCase()}${c.inCompEn.slice(1)}:* net rating ${a}, offence ${b}, defence ${d} (of ${k})`,
  },
}
export const R = (lang: Lang) => TEXT[lang]

// Nomes dos indicadores em inglês (chave = coluna da view); em português usa-se o label de stats.ts
const METRIC_EN: Record<string, string> = {
  pts: 'Points scored', opp_pts: 'Points allowed', netrtg: 'Net rating', ortg: 'Offence (ORtg)', drtg: 'Defence (DRtg)', poss: 'Pace (possessions)', pace: 'Pace',
  efg_pct: 'eFG%', ts_pct: 'TS%', fg2_pct: '2P%', fg3_pct: '3P%', fg3a_rate: '3-point rate', ft_pct: 'FT%', ft_rate: 'Free-throw rate', tov_pct: 'Turnovers (TOV%)',
  orb_pct: 'Offensive rebound %', drb_pct: 'Defensive rebound %', ast_pct: 'Assist %', ast_tov: 'Assist/turnover', stl_pct: 'Steal %',
  opp_efg_pct: 'Opponent eFG%', opp_tov_pct: 'Forced turnovers %', opp_ft_rate: 'Opponent FT rate',
}
const PLAYER_EN: Record<string, string> = { pts: 'Pts', trb: 'Reb', ast: 'Ast', tov: 'TO', val: 'Eff' }
// Nome por extenso nas tendências (a tabela usa a abreviatura)
const PLAYER_LONG: Record<Lang, Record<string, string>> = {
  pt: { minutes: 'Minutos', pts: 'Pontos', tov: 'Perdas' },
  en: { minutes: 'Minutes', pts: 'Points', tov: 'Turnovers' },
}
export const playerLong = (m: Metric, lang: Lang) => PLAYER_LONG[lang][m.key] ?? playerLabel(m, lang)
const HINT_EN: Record<string, string> = {
  netrtg: 'points scored − allowed per 100 possessions', ortg: 'points scored per 100 possessions', drtg: 'points allowed per 100 possessions',
  efg_pct: 'field goals, a three counts 1.5', ts_pct: 'efficiency including free throws', fg3a_rate: '% of shots that are threes', ft_rate: 'FT attempts / field goal attempts',
  tov_pct: 'turnovers per 100 possessions', ast_pct: '% of baskets assisted', stl_pct: 'steals per 100 possessions',
}
export const teamLabel = (m: { key: string; label: string }, lang: Lang) => (lang === 'en' ? METRIC_EN[m.key] ?? m.label : m.label)
export const playerLabel = (m: Metric, lang: Lang) => (lang === 'en' ? PLAYER_EN[m.key] ?? m.label : m.label)
export const hintOf = (m: Metric, lang: Lang) => (lang === 'en' ? HINT_EN[m.key] : m.hint)

// Diferença do jogo face à média: em % da média; no net rating (anda à volta de zero, a % não faria sentido) em pontos
export function diffText(key: string, value: number | null, mean: number | null, locale: string): { dir: 1 | 0 | -1; text: string } | null {
  if (value == null || mean == null) return null
  const points = key === 'netrtg'
  if (!points && !(mean > 0)) return null
  const x = points ? value - mean : (100 * (value - mean)) / mean
  const r = Number(x.toFixed(points ? 1 : 0)) || 0
  const num = Math.abs(r).toLocaleString(locale, { minimumFractionDigits: points ? 1 : 0, maximumFractionDigits: points ? 1 : 0 })
  return { dir: r > 0 ? 1 : r < 0 ? -1 : 0, text: `${r > 0 ? '+' : r < 0 ? '−' : ''}${num}${points ? '' : '%'}` }
}
