export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface Ball {
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runs: number;
  extraRuns: number;
  totalRuns: number;
  extraType: 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
  isLegal: boolean;
  isWicket: boolean;
  wicketType?: string;
  commentary: string;
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  wicketType?: string;
}

export interface BowlerStats {
  name: string;
  runs: number;
  legalBalls: number;
  overs: string;
  wickets: number;
  extras: number;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  balls: string[];
}

export interface InningsSummary {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  recentOvers: OverSummary[];
}

export interface Scoreboard {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  status: 'live' | 'upcoming' | 'completed';
  cycle: number;
  oversPerInnings: number;
  currentInnings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  lastSeq: number;
  nextPredictableOver: { innings: 1 | 2; over: number } | null;
  inningsSummaries: InningsSummary[];
}

export interface MatchItem {
  id: string;
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  status: 'live' | 'upcoming' | 'completed';
  scoreboard: Scoreboard;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionRecord {
  _id?: string;
  id?: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  actualRuns?: number | null;
  points?: number | null;
  scored: boolean;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exactHits: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}
