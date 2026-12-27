import { useState } from 'react';
import type { Scoreboard } from '../types';

interface ScoreboardCardProps {
  scoreboard: Scoreboard | null;
  loading: boolean;
}

function pillClass(badge: string): string {
  if (badge === 'W') return 'bg-rose-600 text-white';
  if (badge === '6') return 'bg-emerald-600 text-white';
  if (badge === '4') return 'bg-sky-600 text-white';
  if (badge.includes('WD') || badge.includes('wd') || badge.includes('NB') || badge.includes('nb')) {
    return 'bg-amber-600/90 text-white';
  }
  return 'bg-slate-800 text-slate-200';
}

export function ScoreboardCard({ scoreboard, loading }: ScoreboardCardProps) {
  const [showStats, setShowStats] = useState(false);

  if (loading && !scoreboard) {
    return (
      <section aria-label="Scoreboard loading" className="rounded-xl border border-slate-800 bg-slate-900 p-4">
        <div className="h-5 w-40 animate-pulse rounded bg-slate-800" />
        <div className="mt-3 h-9 w-32 animate-pulse rounded bg-slate-800" />
        <div className="mt-2 h-4 w-56 animate-pulse rounded bg-slate-800" />
      </section>
    );
  }

  if (!scoreboard) {
    return (
      <section className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">
        No match data available yet.
      </section>
    );
  }

  const activeInnings =
    scoreboard.inningsSummaries.find((i) => i.innings === scoreboard.currentInnings) ??
    scoreboard.inningsSummaries[0];
  const recentOvers = activeInnings?.recentOvers.slice(-3) ?? [];

  return (
    <section
      aria-label="Live scoreboard"
      aria-live="polite"
      className="rounded-xl border border-slate-800 bg-slate-900 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-slate-300">{scoreboard.title}</h2>
          <p className="text-xs text-slate-500">
            Innings {scoreboard.currentInnings} · {scoreboard.battingTeam} batting
            {scoreboard.matchId === 'demo' ? ` · Loop #${scoreboard.cycle}` : ''}
          </p>
        </div>
        <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
          {scoreboard.status.toUpperCase()}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-4">
        <div className="flex items-baseline gap-2.5">
          <span className="text-3xl font-bold tracking-tight text-white">
            {scoreboard.battingTeam} {scoreboard.runs}/{scoreboard.wickets}
          </span>
          <span className="text-sm font-medium text-slate-400">
            ({scoreboard.overs} / {scoreboard.oversPerInnings} ov)
          </span>
        </div>

        <div className="flex items-center gap-4 text-sm">
          <div>
            <span className="text-slate-500">CRR </span>
            <span className="font-semibold text-white">{scoreboard.runRate.toFixed(2)}</span>
          </div>
          {scoreboard.target !== null && scoreboard.currentInnings === 2 && (
            <div>
              <span className="text-slate-500">Target </span>
              <span className="font-semibold text-amber-400">{scoreboard.target}</span>
            </div>
          )}
        </div>
      </div>

      {scoreboard.currentInnings === 2 && scoreboard.inningsSummaries[0] && (
        <p className="mt-1 text-xs text-slate-400">
          {scoreboard.inningsSummaries[0].battingTeam}: {scoreboard.inningsSummaries[0].runs}/
          {scoreboard.inningsSummaries[0].wickets} ({scoreboard.inningsSummaries[0].overs})
        </p>
      )}

      {recentOvers.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
          {recentOvers.map((ov) => (
            <div key={ov.over} className="flex items-center gap-1 rounded-lg bg-slate-950/70 px-2 py-1">
              <span className="mr-1 text-[11px] font-medium text-slate-500">Ov {ov.over}</span>
              {ov.balls.map((b, idx) => (
                <span
                  key={`${ov.over}-${idx}`}
                  className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-semibold ${pillClass(b)}`}
                >
                  {b}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      {activeInnings && (activeInnings.batters.length > 0 || activeInnings.bowlers.length > 0) && (
        <div className="mt-3 border-t border-slate-800 pt-2">
          <button
            type="button"
            onClick={() => setShowStats((prev) => !prev)}
            aria-expanded={showStats}
            className="text-xs font-medium text-emerald-400 hover:text-emerald-300 focus:outline-none focus:underline"
          >
            {showStats ? 'Hide batters & bowlers' : 'Show batters & bowlers'}
          </button>

          {showStats && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Batters
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-500">
                      <tr>
                        <th className="pb-1 font-medium">Batter</th>
                        <th className="pb-1 text-right font-medium">R</th>
                        <th className="pb-1 text-right font-medium">B</th>
                        <th className="pb-1 text-right font-medium">4s</th>
                        <th className="pb-1 text-right font-medium">6s</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {activeInnings.batters.map((b) => (
                        <tr key={b.name}>
                          <td className="py-1 text-slate-200">
                            {b.name}
                            {!b.out ? '*' : ''}
                          </td>
                          <td className="py-1 text-right font-semibold text-white">{b.runs}</td>
                          <td className="py-1 text-right text-slate-400">{b.balls}</td>
                          <td className="py-1 text-right text-slate-400">{b.fours}</td>
                          <td className="py-1 text-right text-slate-400">{b.sixes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Bowlers
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-500">
                      <tr>
                        <th className="pb-1 font-medium">Bowler</th>
                        <th className="pb-1 text-right font-medium">O</th>
                        <th className="pb-1 text-right font-medium">R</th>
                        <th className="pb-1 text-right font-medium">W</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {activeInnings.bowlers.map((b) => (
                        <tr key={b.name}>
                          <td className="py-1 text-slate-200">{b.name}</td>
                          <td className="py-1 text-right text-slate-400">{b.overs}</td>
                          <td className="py-1 text-right text-slate-200">{b.runs}</td>
                          <td className="py-1 text-right font-semibold text-emerald-400">{b.wickets}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
