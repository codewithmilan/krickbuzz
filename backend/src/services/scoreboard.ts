import type { IBall } from '../models/Ball.js';
import type { IMatch } from '../models/Match.js';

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
  status: string;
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

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function ballBadge(ball: Pick<IBall, 'isWicket' | 'extraType' | 'runs' | 'extraRuns' | 'totalRuns'>): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.totalRuns > 1 ? `${ball.totalRuns}wd` : 'WD';
  if (ball.extraType === 'noball') return ball.runs > 0 ? `${ball.runs}+nb` : 'NB';
  if (ball.extraType === 'bye') return `${ball.extraRuns}b`;
  if (ball.extraType === 'legbye') return `${ball.extraRuns}lb`;
  return String(ball.runs);
}

export function computeInningsStats(
  balls: IBall[],
  innings: 1 | 2,
  battingTeam: string,
  bowlingTeam: string
): InningsSummary {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overMap = new Map<number, OverSummary>();

  for (const ball of balls) {
    runs += ball.totalRuns;
    extras += ball.extraRuns;
    if (ball.isLegal) legalBalls += 1;
    if (ball.isWicket) wickets += 1;

    let batter = batterMap.get(ball.batter);
    if (!batter) {
      batter = { name: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
      batterMap.set(ball.batter, batter);
    }
    batter.runs += ball.runs;
    // Wides don't count as a ball faced by the batter
    if (ball.extraType !== 'wide') batter.balls += 1;
    if (ball.runs === 4) batter.fours += 1;
    if (ball.runs === 6) batter.sixes += 1;
    if (ball.isWicket) {
      batter.out = true;
      batter.wicketType = ball.wicketType || 'out';
    }

    let bowler = bowlerMap.get(ball.bowler);
    if (!bowler) {
      bowler = { name: ball.bowler, runs: 0, legalBalls: 0, overs: '0.0', wickets: 0, extras: 0 };
      bowlerMap.set(ball.bowler, bowler);
    }
    // Byes and leg-byes aren't charged to the bowler
    if (ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      bowler.runs += ball.totalRuns;
    }
    if (ball.extraType === 'wide' || ball.extraType === 'noball') {
      bowler.extras += ball.extraRuns;
    }
    if (ball.isLegal) bowler.legalBalls += 1;
    if (ball.isWicket && ball.wicketType !== 'run out') bowler.wickets += 1;

    let ov = overMap.get(ball.over);
    if (!ov) {
      ov = { over: ball.over, runs: 0, wickets: 0, legalBalls: 0, balls: [] };
      overMap.set(ball.over, ov);
    }
    ov.runs += ball.totalRuns;
    if (ball.isWicket) ov.wickets += 1;
    if (ball.isLegal) ov.legalBalls += 1;
    ov.balls.push(ballBadge(ball));
  }

  for (const bowler of bowlerMap.values()) {
    bowler.overs = formatOvers(bowler.legalBalls);
  }

  const runRate = legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;
  const recentOvers = Array.from(overMap.values()).sort((a, b) => a.over - b.over);

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    extras,
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    recentOvers,
  };
}

export function getNextPredictableOver(
  match: Pick<IMatch, 'currentInnings' | 'oversPerInnings' | 'status'>,
  currentInningsBalls: IBall[]
): { innings: 1 | 2; over: number } | null {
  if (match.status === 'completed') return null;

  const legalBalls = currentInningsBalls.filter((b) => b.isLegal).length;
  const currentOverStarted = Math.floor(legalBalls / 6) + 1;
  // Once any ball (even a wide) is bowled in an over, that over is locked
  const maxStartedOver = currentInningsBalls.reduce((max, b) => Math.max(max, b.over), 0);
  const nextOver = Math.max(currentOverStarted, maxStartedOver) + 1;

  if (nextOver <= match.oversPerInnings) {
    return { innings: match.currentInnings, over: nextOver };
  }
  if (match.currentInnings === 1) {
    return { innings: 2, over: 1 };
  }
  return null;
}

export function computeScoreboard(match: IMatch, cycleBalls: IBall[]): Scoreboard {
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1 = computeInningsStats(inn1Balls, 1, match.teamA, match.teamB);
  const inningsSummaries: InningsSummary[] = [inn1];

  let active = inn1;
  let target: number | null = null;

  if (match.currentInnings === 2 || inn2Balls.length > 0) {
    const inn2 = computeInningsStats(inn2Balls, 2, match.teamB, match.teamA);
    inningsSummaries.push(inn2);
    target = inn1.runs + 1;
    if (match.currentInnings === 2) {
      active = inn2;
    }
  }

  const activeBalls = match.currentInnings === 1 ? inn1Balls : inn2Balls;

  return {
    matchId: match.matchId,
    title: match.title,
    teamA: match.teamA,
    teamB: match.teamB,
    status: match.status,
    cycle: match.cycle,
    oversPerInnings: match.oversPerInnings,
    currentInnings: match.currentInnings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    target,
    lastSeq: match.lastSeq,
    nextPredictableOver: getNextPredictableOver(match, activeBalls),
    inningsSummaries,
  };
}
