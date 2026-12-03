import type { GameView } from '../../../shared/types.ts';

const MOOD: Record<string, { label: string; cls: string }> = {
  good: { label: 'Thuận lợi', cls: 'good' },
  neutral: { label: 'Bình thường', cls: '' },
  bad: { label: 'Bất lợi', cls: 'warn' },
  danger: { label: 'Nguy hiểm', cls: 'bad' },
};

/** today's weather in one slim strip: name, mood, what it changes, and tomorrow */
export default function WeatherCard({ view }: { view: GameView }) {
  const w = view.weather;
  const tomorrow = view.forecast[0];
  return (
    <div className={`weather-strip mood-${w.mood}`} title={w.desc}>
      <span className="ws-name">
        {w.icon} {w.name}
      </span>
      <span className={`ws-mood ${MOOD[w.mood].cls}`}>{MOOD[w.mood].label}</span>
      <span className="ws-effects">
        {w.effects.map((e, i) => (
          <span key={i} className={`wfx ${e.good ? 'up' : 'down'}`}>
            {e.good ? '▲' : '▼'} {e.text}
          </span>
        ))}
      </span>
      {tomorrow ? (
        <span className="ws-tomorrow" title={tomorrow.effects.map((e) => (e.good ? '▲ ' : '▼ ') + e.text).join('\n')}>
          Mai: {tomorrow.icon} {tomorrow.name}
        </span>
      ) : (
        <span className="ws-tomorrow faint" title="Quan sát bầu trời hoặc leo lên đỉnh núi để biết thời tiết ngày mai">
          Mai: chưa rõ
        </span>
      )}
    </div>
  );
}
