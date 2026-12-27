import type { Ball } from '../types';

interface BallFeedProps {
  balls: Ball[];
  loading: boolean;
}

function outcomeLabel(ball: Ball): { text: string; className: string } {
  if (ball.isWicket) return { text: 'W', className: 'bg-rose-600 text-white' };
  if (ball.extraType === 'wide') return { text: 'WD', className: 'bg-amber-600 text-white' };
  if (ball.extraType === 'noball') return { text: 'NB', className: 'bg-amber-600 text-white' };
  if (ball.extraType === 'bye') return { text: `${ball.extraRuns}B`, className: 'bg-slate-700 text-slate-200' };
  if (ball.extraType === 'legbye') return { text: `${ball.extraRuns}LB`, className: 'bg-slate-700 text-slate-200' };
  if (ball.runs === 6) return { text: '6', className: 'bg-emerald-600 text-white' };
  if (ball.runs === 4) return { text: '4', className: 'bg-sky-600 text-white' };
  return { text: String(ball.runs), className: 'bg-slate-800 text-slate-200' };
}

export function BallFeed({ balls, loading }: BallFeedProps) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-2 p-4" aria-label="Loading ball commentary">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="h-14 animate-pulse rounded-lg bg-slate-800/70" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="p-6 text-center text-sm text-slate-400">
        Waiting for the first delivery...
      </div>
    );
  }

  const latestFirst = [...balls].reverse().slice(0, 60);

  return (
    <ul
      aria-label="Ball-by-ball commentary"
      aria-live="polite"
      className="max-h-[540px] divide-y divide-slate-800 overflow-y-auto"
    >
      {latestFirst.map((ball) => {
        const badge = outcomeLabel(ball);
        return (
          <li key={ball.seq} className="flex items-start gap-3 px-4 py-3">
            <div className="flex flex-col items-center gap-1 pt-0.5">
              <span
                className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 text-xs font-bold ${badge.className}`}
              >
                {badge.text}
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                {ball.over - 1}.{ball.ballInOver}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-200">
                  {ball.bowler} to {ball.batter}
                </span>
                <span className="text-slate-500">
                  Inn {ball.innings} · #{ball.seq}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-300">
                {ball.commentary || (
                  <span className="italic text-slate-500">Generating commentary...</span>
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
