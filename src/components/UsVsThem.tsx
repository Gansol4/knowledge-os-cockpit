import { type Row } from '../lib/stats'
import { duels, type Side } from '../lib/duels'

const val = (v: number | null, s: Side) =>
  v == null ? '–' : v.toLocaleString('pt-PT', { minimumFractionDigits: s.digits ?? 1, maximumFractionDigits: s.digits ?? 1 }) + (s.unit ?? '')

export default function UsVsThem({ season, us, them, h2h }: {
  season: Row[]; us: { id: string; name: string }; them: { id: string; name: string }; h2h: string[]
}) {
  const groups = duels(season, us.id, them.id)
  const count = (e: 'us' | 'them') => groups.flatMap((g) => g.rows).filter((r) => r.edge === e).length
  return (
    <div className="uvt">
      <div className="uvt-head">
        <span className="uvt-team us"><span className="swatch s1" /> {us.name}</span>
        <span className="small muted">vantagens {count('us')}–{count('them')}</span>
        <span className="uvt-team them">{them.name} <span className="swatch s2" /></span>
      </div>
      {h2h.length > 0 && <p className="small uvt-h2h">Confronto direto esta época: {h2h.join(' · ')}</p>}
      {groups.map((g) => (
        <div key={g.title} className="uvt-group">
          <h4>{g.title}</h4>
          {g.rows.map((r) => (
            <div key={r.label} className={`uvt-row edge-${r.edge ?? 'none'}`} title={r.hint}>
              <span className="uvt-v us">
                {r.edge === 'us' && <span className="uvt-mark">◀</span>}
                <b>{val(r.usV, r.us)}</b>{r.usRk != null && <span className="muted"> {r.usRk}.º</span>}
              </span>
              <span className="uvt-label">{r.label}{r.hint && <span className="uvt-hint">{r.hint}</span>}</span>
              <span className="uvt-v them">
                {r.themRk != null && <span className="muted">{r.themRk}.º </span>}<b>{val(r.themV, r.them)}</b>
                {r.edge === 'them' && <span className="uvt-mark">▶</span>}
              </span>
            </div>
          ))}
        </div>
      ))}
      <p className="small muted">◀ ▶ = vantagem (melhor posição na liga nesse indicador; 0–1 lugar de diferença = equilibrado). Posições entre {season.length} equipas.</p>
    </div>
  )
}
