import { type Row } from '../lib/stats'
import { duels, evenGap, type Side } from '../lib/duels'
import { T, duelText, type Lang } from '../lib/scoutText'

export default function UsVsThem({ season, us, them, h2h, lang = 'pt' }: {
  season: Row[]; us: { id: string; name: string }; them: { id: string; name: string }; h2h: string[]; lang?: Lang
}) {
  const L = T(lang)
  const val = (v: number | null, s: Side) =>
    v == null ? '–' : v.toLocaleString(L.locale, { minimumFractionDigits: s.digits ?? 1, maximumFractionDigits: s.digits ?? 1 }) + (s.unit ?? '')
  const groups = duels(season, us.id, them.id)
  const count = (e: 'us' | 'them') => groups.flatMap((g) => g.rows).filter((r) => r.edge === e).length
  return (
    <div className="uvt">
      <div className="uvt-head">
        <span className="uvt-team us"><span className="swatch s1" /> {us.name}</span>
        <span className="small muted">{L.edges} {count('us')}–{count('them')}</span>
        <span className="uvt-team them">{them.name} <span className="swatch s2" /></span>
      </div>
      {h2h.length > 0 && <p className="small uvt-h2h">{L.h2h}: {h2h.join(' · ')}</p>}
      {groups.map((g) => (
        <div key={g.title} className="uvt-group">
          <h4>{duelText(g.title, lang)}</h4>
          {g.rows.map((r) => {
            const hint = duelText(r.hint, lang)
            return (
              <div key={r.label} className={`uvt-row edge-${r.edge ?? 'none'}`} title={hint}>
                <span className="uvt-v us">
                  {r.edge === 'us' && <span className="uvt-mark">◀</span>}
                  <b>{val(r.usV, r.us)}</b>{r.usRk != null && <span className="muted"> {L.ord(r.usRk)}</span>}
                </span>
                <span className="uvt-label">{duelText(r.label, lang)}{hint && <span className="uvt-hint">{hint}</span>}</span>
                <span className="uvt-v them">
                  {r.themRk != null && <span className="muted">{L.ord(r.themRk)} </span>}<b>{val(r.themV, r.them)}</b>
                  {r.edge === 'them' && <span className="uvt-mark">▶</span>}
                </span>
              </div>
            )
          })}
        </div>
      ))}
      <p className="small muted">{L.edgeNote(season.length, evenGap(season.length))}</p>
    </div>
  )
}
