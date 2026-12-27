import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendChat } from '../api';
import type { ChatMessage, User } from '../types';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  onRequireAuth: () => void;
}

export function ChatPanel({ matchId, messages, user, onRequireAuth }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setError('');
    setSending(true);
    try {
      await sendChat(matchId, trimmed);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-[460px] flex-col">
      <div
        aria-label="Fan chat messages"
        aria-live="polite"
        className="flex-1 space-y-2.5 overflow-y-auto p-4"
      >
        {messages.length === 0 ? (
          <p className="text-center text-sm text-slate-400">
            No messages yet. Say hello to fellow fans!
          </p>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="rounded-lg bg-slate-950/70 px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-400">{msg.userName}</span>
                <span className="text-[11px] text-slate-500">
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="mt-0.5 text-sm text-slate-200">{msg.text}</p>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-slate-800 p-3">
        {error && (
          <p role="alert" className="mb-2 rounded bg-rose-950/70 px-2.5 py-1.5 text-xs text-rose-300">
            {error}
          </p>
        )}

        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={text}
            maxLength={300}
            onChange={(e) => setText(e.target.value)}
            aria-label="Chat message"
            placeholder={user ? 'Write a message (max 5 / 10s)...' : 'Sign in to join fan chat'}
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={sending || (!text.trim() && Boolean(user))}
            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
          >
            {user ? (sending ? '...' : 'Send') : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
