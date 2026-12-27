import { useState, type FormEvent } from 'react';
import { askMatch } from '../api';

interface AskPanelProps {
  matchId: string;
}

const SUGGESTIONS = [
  'Who has scored the most runs so far?',
  'Who has taken the most wickets?',
  'What is the current run rate?',
];

export function AskPanel({ matchId }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [lastQuestion, setLastQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;

    setError('');
    setLoading(true);
    setLastQuestion(trimmed);
    try {
      const res = await askMatch(matchId, trimmed);
      setAnswer(res.answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to get an answer');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  return (
    <div className="space-y-3 p-4">
      <p className="text-xs text-slate-400">
        Answers are generated strictly from live match stats in MongoDB. If the data does not
        contain the answer, it will say so.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={loading}
            onClick={() => {
              setQuestion(s);
              void submitQuestion(s);
            }}
            className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500 hover:text-white disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          aria-label="Ask a question about the match"
          placeholder="Ask about batters, bowlers, recent overs..."
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
        >
          {loading ? '...' : 'Ask'}
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-lg bg-rose-950/70 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {loading && (
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
          Checking live match stats...
        </div>
      )}

      {!loading && answer && (
        <div
          aria-live="polite"
          className="rounded-lg border border-emerald-900/60 bg-emerald-950/20 p-3"
        >
          <p className="text-[11px] font-medium text-emerald-400">{lastQuestion}</p>
          <p className="mt-1 text-sm text-slate-100">{answer}</p>
        </div>
      )}
    </div>
  );
}
