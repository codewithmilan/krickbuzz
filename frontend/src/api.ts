import type {
  Ball,
  ChatMessage,
  LeaderboardEntry,
  MatchItem,
  PredictionBucket,
  PredictionRecord,
  Scoreboard,
  User,
} from './types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function saveAuth(token: string, user: User): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export function signup(email: string, password: string, name: string) {
  return request<{ token: string; user: User }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password, name }),
  });
}

export function login(email: string, password: string) {
  return request<{ token: string; user: User }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function fetchMatches() {
  return request<MatchItem[]>('/api/matches');
}

export function fetchMatch(matchId: string) {
  return request<MatchItem>(`/api/matches/${encodeURIComponent(matchId)}`);
}

export function fetchBalls(matchId: string, since = 0) {
  return request<{ balls: Ball[] }>(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`);
}

export function simulateBall(matchId: string) {
  return request<{ ball: Ball; scoreboard: Scoreboard }>(
    `/api/matches/${encodeURIComponent(matchId)}/simulate`,
    { method: 'POST' }
  );
}

export function fetchMyPredictions(matchId: string) {
  return request<{ predictions: PredictionRecord[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`
  );
}

export function submitPrediction(
  matchId: string,
  innings: 1 | 2,
  over: number,
  bucket: PredictionBucket
) {
  return request<PredictionRecord>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
    method: 'POST',
    body: JSON.stringify({ innings, over, bucket }),
  });
}

export function fetchLeaderboard(matchId: string) {
  return request<{ leaderboard: LeaderboardEntry[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
  );
}

export function fetchChat(matchId: string) {
  return request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`);
}

export function sendChat(matchId: string, text: string) {
  return request<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function askMatch(matchId: string, question: string) {
  return request<{ answer: string }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export function getWsUrl(matchId: string, since: number | null): string {
  const params = new URLSearchParams({ matchId });
  if (since !== null && since >= 0) {
    params.set('since', String(since));
  }
  if (API_BASE) {
    const wsBase = API_BASE.replace(/^http/, 'ws');
    return `${wsBase}/ws?${params.toString()}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?${params.toString()}`;
}
