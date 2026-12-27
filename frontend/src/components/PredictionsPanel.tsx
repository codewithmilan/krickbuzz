import { useState } from 'react';
import { submitPrediction } from '../api';
import type { LeaderboardEntry, PredictionBucket, PredictionRecord, Scoreboard, User } from '../types';

interface PredictionsPanelProps {
  matchId: string;
  scoreboard: Scoreboard | null;
  user: User | null;
  predictions: PredictionRecord[];
  leaderboard: LeaderboardEntry[];
  onPredictionSaved: (prediction: PredictionRecord) => void;
  onRequireAuth: () => void;
}

const BUCKETS: { value: PredictionBucket; label: string }[] = [
  { value: '0-5', label: '0–5 runs' },
  { value: '6-10', label: '6–10 runs' },
  { value: '11+', label: '11+ runs' },
];

export function PredictionsPanel({
  matchId,
  scoreboard,
  user,
  predictions,
  leaderboard,
  onPredictionSaved,
  onRequireAuth,
}: PredictionsPanelProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const target = scoreboard?.nextPredictableOver ?? null;
  const existingForTarget = target
    ? predictions.find((p) => p.innings === target.innings && p.over === target.over)
    : null;

  async function handlePick(bucket: PredictionBucket) {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!target) return;

    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const saved = await submitPrediction(matchId, target.innings, target.over, bucket);
      onPredictionSaved(saved);
      setSuccess(`Locked in ${bucket} runs for Innings ${target.innings}, Over ${target.over}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit prediction');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4 p-4">
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Predict next over</h3>
          <span className="text-[11px] text-slate-400">10 exact · 3 adjacent</span>
        </div>

        {!target ? (
          <p className="mt-2 text-xs text-slate-400">
            No upcoming over left to predict right now.
          </p>
        ) : (
          <>
            <p className="mt-1 text-xs text-slate-400">
              Innings {target.innings}, Over {target.over}
              {existingForTarget ? ` — picked ${existingForTarget.bucket}` : ' — open until first ball'}
            </p>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {BUCKETS.map((b) => {
                const picked = existingForTarget?.bucket === b.value;
                return (
                  <button
                    key={b.value}
                    type="button"
                    disabled={submitting || Boolean(existingForTarget)}
                    onClick={() => handlePick(b.value)}
                    aria-pressed={picked}
                    className={`rounded-lg border px-2 py-2.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
                      picked
                        ? 'border-emerald-500 bg-emerald-600/20 text-emerald-300'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500 hover:text-white disabled:opacity-50'
                    }`}
                  >
                    {b.label}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {!user && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-3 text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Sign in to submit predictions →
          </button>
        )}

        {error && (
          <p role="alert" className="mt-2 rounded bg-rose-950/70 px-2.5 py-1.5 text-xs text-rose-300">
            {error}
          </p>
        )}
        {success && (
          <p className="mt-2 rounded bg-emerald-950/70 px-2.5 py-1.5 text-xs text-emerald-300">
            {success}
          </p>
        )}
      </div>

      {user && predictions.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Your predictions (this match loop)
          </h4>
          <ul className="space-y-1.5 text-xs">
            {[...predictions].reverse().slice(0, 6).map((p, idx) => (
              <li
                key={p.id || p._id || `${p.innings}-${p.over}-${idx}`}
                className="flex items-center justify-between rounded-lg bg-slate-950/50 px-3 py-2"
              >
                <span className="text-slate-300">
                  Inn {p.innings}, Ov {p.over}: <strong className="text-white">{p.bucket}</strong>
                </span>
                {p.scored ? (
                  <span className="font-semibold text-emerald-400">
                    {p.actualRuns} runs · +{p.points ?? 0} pts
                  </span>
                ) : (
                  <span className="text-amber-400">Pending</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Live Leaderboard
        </h4>
        {leaderboard.length === 0 ? (
          <p className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-400">
            No scored predictions yet. Predict the next over to get on the board!
          </p>
        ) : (
          <ol className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950/40">
            {leaderboard.map((entry, idx) => (
              <li key={entry.userId} className="flex items-center justify-between px-3 py-2 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="w-5 text-center font-bold text-slate-500">{idx + 1}</span>
                  <div>
                    <p className="font-medium text-slate-100">{entry.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {entry.predictions} pick{entry.predictions === 1 ? '' : 's'} · {entry.exactHits} exact
                    </p>
                  </div>
                </div>
                <span className="text-sm font-bold text-emerald-400">{entry.points}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
