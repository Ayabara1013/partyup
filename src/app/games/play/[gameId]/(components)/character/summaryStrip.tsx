// The summary strip at the top of the character creator and the read-only sheet (fableUpdates2 task 41): name, the
// lineage · class line, six stats and the saves; it stays visible while the body scrolls (character.scss)
export default function SummaryStrip({title, subtitle, stats, saves}: {
    title: string, subtitle: string, stats: [string, string][], saves: [string, string][]
}) {
    return (
        <div className="character-summary">
            <div className="character-summary__who">
                <span className="character-summary__name">{title || `Unnamed character`}</span>
                <span className="panel__hint">{subtitle || `Choose a class`}</span>
            </div>
            <dl className="character-summary__stats">
                {stats.map(([label, value]) =>
                    <div key={label} className="character-summary__stat"><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            <dl className="character-summary__saves">
                <span className="character-summary__saves-label">Saves</span>
                {saves.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
        </div>
    );
}
