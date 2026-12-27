import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  clearAuth,
  fetchBalls,
  fetchChat,
  fetchLeaderboard,
  fetchMatch,
  fetchMatches,
  fetchMyPredictions,
  getStoredUser,
  getWsUrl,
  saveAuth,
  simulateBall,
} from './api';
import { AuthModal } from './components/AuthModal';
import { ScoreboardCard } from './components/Scoreboard';
import { BallFeed } from './components/BallFeed';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ChatPanel } from './components/ChatPanel';
import { AskPanel } from './components/AskPanel';
import type {
  Ball,
  ChatMessage,
  LeaderboardEntry,
  MatchItem,
  PredictionRecord,
  Scoreboard,
  User,
} from './types';

type TabId = 'feed' | 'predict' | 'chat' | 'ask';
type WsStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

const TABS: { id: TabId; label: string }[] = [
  { id: 'feed', label: 'Balls' },
  { id: 'predict', label: 'Predict & Rank' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask Match' },
];

export default function App() {
  const [user, setUser] = useState<User | null>(() => getStoredUser());
  const [authOpen, setAuthOpen] = useState(false);

  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [matchId, setMatchId] = useState('demo');
  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');
  const [activeTab, setActiveTab] = useState<TabId>('feed');
  const [simulating, setSimulating] = useState(false);

  const lastSeqRef = useRef<number>(0);

  const mergeBall = useCallback((incoming: Ball) => {
    if (incoming.seq > lastSeqRef.current) {
      lastSeqRef.current = incoming.seq;
    }
    setBalls((prev) => {
      if (prev.some((b) => b.seq === incoming.seq)) return prev;
      return [...prev, incoming].sort((a, b) => a.seq - b.seq);
    });
  }, []);

  const loadInitialMatch = useCallback(async (targetId: string) => {
    setLoading(true);
    setError('');
    lastSeqRef.current = 0;
    setBalls([]);
    setScoreboard(null);
    setLeaderboard([]);
    setChatMessages([]);
    try {
      const [matchList, matchDetail, ballsRes, lbRes, chatRes] = await Promise.all([
        fetchMatches(),
        fetchMatch(targetId),
        fetchBalls(targetId, 0),
        fetchLeaderboard(targetId),
        fetchChat(targetId),
      ]);
      setMatches(matchList);
      setScoreboard((prev) => prev ?? matchDetail.scoreboard);
      // Merge instead of overwriting in case WS pushed a live ball mid-request
      setBalls((prev) => {
        const bySeq = new Map<number, Ball>();
        for (const b of ballsRes.balls) bySeq.set(b.seq, b);
        for (const b of prev) bySeq.set(b.seq, b);
        return Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
      });
      const maxFetched = ballsRes.balls.reduce((max, b) => Math.max(max, b.seq), 0);
      if (maxFetched > lastSeqRef.current) {
        lastSeqRef.current = maxFetched;
      }
      setLeaderboard((prev) => (prev.length > 0 ? prev : lbRes.leaderboard));
      setChatMessages((prev) => {
        const byId = new Map<string, ChatMessage>();
        for (const m of chatRes.messages) byId.set(m.id, m);
        for (const m of prev) byId.set(m.id, m);
        return Array.from(byId.values()).sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load match data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialMatch(matchId);
  }, [matchId, loadInitialMatch]);

  useEffect(() => {
    if (!user) {
      setPredictions([]);
      return;
    }
    fetchMyPredictions(matchId)
      .then((res) => setPredictions(res.predictions))
      .catch(() => {});
  }, [matchId, user]);

  // WebSocket connection with automatic reconnect & since=<lastSeq> replay
  useEffect(() => {
    let closedByEffect = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    function connect(isReconnect: boolean) {
      if (closedByEffect) return;
      setWsStatus(isReconnect ? 'reconnecting' : 'connecting');

      const since = isReconnect ? lastSeqRef.current : lastSeqRef.current > 0 ? lastSeqRef.current : null;
      socket = new WebSocket(getWsUrl(matchId, since));

      socket.onopen = () => {
        attempt = 0;
        setWsStatus('live');
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'ball' && data.ball) {
            mergeBall(data.ball as Ball);
            if (data.scoreboard) {
              setScoreboard(data.scoreboard as Scoreboard);
            }
          } else if (data.type === 'scoreboard' && data.scoreboard) {
            setScoreboard(data.scoreboard as Scoreboard);
          } else if (data.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === data.seq ? { ...b, commentary: String(data.commentary || '') } : b
              )
            );
          } else if (data.type === 'chat' && data.message) {
            const msg = data.message as ChatMessage;
            setChatMessages((prev) =>
              prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
            );
          } else if (data.type === 'leaderboard' && Array.isArray(data.leaderboard)) {
            setLeaderboard(data.leaderboard as LeaderboardEntry[]);
            if (getStoredUser()) {
              fetchMyPredictions(matchId)
                .then((res) => setPredictions(res.predictions))
                .catch(() => {});
            }
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      socket.onclose = () => {
        if (closedByEffect) return;
        setWsStatus('reconnecting');
        const delay = Math.min(8000, 1000 * 2 ** attempt);
        attempt += 1;
        reconnectTimer = window.setTimeout(() => connect(true), delay);
      };

      socket.onerror = () => {
        setWsStatus('offline');
      };
    }

    connect(false);

    return () => {
      closedByEffect = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [matchId, mergeBall]);

  async function handleSimulate() {
    setSimulating(true);
    setError('');
    try {
      const res = await simulateBall(matchId);
      mergeBall(res.ball);
      setScoreboard(res.scoreboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to simulate ball');
    } finally {
      setSimulating(false);
    }
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const idx = TABS.findIndex((t) => t.id === activeTab);
    if (e.key === 'ArrowRight') {
      setActiveTab(TABS[(idx + 1) % TABS.length].id);
    } else if (e.key === 'ArrowLeft') {
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length].id);
    }
  }

  function handleAuthSuccess(token: string, nextUser: User) {
    saveAuth(token, nextUser);
    setUser(nextUser);
  }

  function handleLogout() {
    clearAuth();
    setUser(null);
    setPredictions([]);
  }

  const badgeTone =
    wsStatus === 'live'
      ? 'bg-emerald-500/20 text-emerald-300'
      : wsStatus === 'reconnecting' || wsStatus === 'connecting'
        ? 'bg-amber-500/20 text-amber-300'
        : 'bg-rose-500/20 text-rose-300';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-base font-bold tracking-tight text-white sm:text-lg">
              Krikbuzz <span className="text-emerald-400">Live</span>
            </h1>
            <span
              aria-label={`Connection status: ${wsStatus}`}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${badgeTone}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsStatus === 'live' ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {wsStatus === 'live' ? 'Live' : wsStatus === 'reconnecting' ? 'Reconnecting' : wsStatus}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {matches.length > 1 && (
              <select
                aria-label="Select match"
                value={matchId}
                onChange={(e) => setMatchId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                {matches.map((m) => (
                  <option key={m.matchId} value={m.matchId}>
                    {m.teamA} vs {m.teamB}
                  </option>
                ))}
              </select>
            )}

            {user?.role === 'admin' && (
              <button
                type="button"
                disabled={simulating}
                onClick={handleSimulate}
                className="hidden rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50 sm:inline-block"
              >
                {simulating ? '...' : '+ Ball'}
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden text-xs text-slate-300 sm:inline">
                  {user.name} ({user.role})
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  Log out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 py-4">
        {error && (
          <div role="alert" className="rounded-lg border border-rose-800 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <ScoreboardCard scoreboard={scoreboard} loading={loading} />

        {user?.role === 'admin' && (
          <button
            type="button"
            disabled={simulating}
            onClick={handleSimulate}
            className="w-full rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50 sm:hidden"
          >
            {simulating ? 'Simulating...' : 'Simulate Next Ball (Admin)'}
          </button>
        )}

        {/* Mobile tabs */}
        <div className="lg:hidden">
          <div
            role="tablist"
            aria-label="Match sections"
            onKeyDown={handleTabKeyDown}
            className="grid grid-cols-4 rounded-xl border border-slate-800 bg-slate-900 p-1"
          >
            {TABS.map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-2 py-2 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                  activeTab === tab.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            className="mt-3 overflow-hidden rounded-xl border border-slate-800 bg-slate-900"
          >
            {activeTab === 'feed' && <BallFeed balls={balls} loading={loading} />}
            {activeTab === 'predict' && (
              <PredictionsPanel
                matchId={matchId}
                scoreboard={scoreboard}
                user={user}
                predictions={predictions}
                leaderboard={leaderboard}
                onPredictionSaved={(p) =>
                  setPredictions((prev) =>
                    prev.some((x) => x.innings === p.innings && x.over === p.over)
                      ? prev
                      : [...prev, p]
                  )
                }
                onRequireAuth={() => setAuthOpen(true)}
              />
            )}
            {activeTab === 'chat' && (
              <ChatPanel
                matchId={matchId}
                messages={chatMessages}
                user={user}
                onRequireAuth={() => setAuthOpen(true)}
              />
            )}
            {activeTab === 'ask' && <AskPanel matchId={matchId} />}
          </div>
        </div>

        {/* Desktop 2-column layout */}
        <div className="hidden gap-4 lg:grid lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
              <div className="border-b border-slate-800 px-4 py-2.5">
                <h2 className="text-sm font-semibold text-white">Ball-by-ball Commentary</h2>
              </div>
              <BallFeed balls={balls} loading={loading} />
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
              <div className="border-b border-slate-800 px-4 py-2.5">
                <h2 className="text-sm font-semibold text-white">Ask the Match</h2>
              </div>
              <AskPanel matchId={matchId} />
            </section>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
              <div className="border-b border-slate-800 px-4 py-2.5">
                <h2 className="text-sm font-semibold text-white">Predictions & Leaderboard</h2>
              </div>
              <PredictionsPanel
                matchId={matchId}
                scoreboard={scoreboard}
                user={user}
                predictions={predictions}
                leaderboard={leaderboard}
                onPredictionSaved={(p) =>
                  setPredictions((prev) =>
                    prev.some((x) => x.innings === p.innings && x.over === p.over)
                      ? prev
                      : [...prev, p]
                  )
                }
                onRequireAuth={() => setAuthOpen(true)}
              />
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
              <div className="border-b border-slate-800 px-4 py-2.5">
                <h2 className="text-sm font-semibold text-white">Fan Chat</h2>
              </div>
              <ChatPanel
                matchId={matchId}
                messages={chatMessages}
                user={user}
                onRequireAuth={() => setAuthOpen(true)}
              />
            </section>
          </div>
        </div>
      </main>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} onSuccess={handleAuthSuccess} />
    </div>
  );
}
