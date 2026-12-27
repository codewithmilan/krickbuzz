import { Ball, type ExtraType, type IBall } from '../models/Ball.js';
import { Match, type IMatch } from '../models/Match.js';

export interface OverCompletedEvent {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  actualRuns: number;
}

interface SimulatorCallbacks {
  onBall?: (ball: IBall, match: IMatch) => void;
  onOverComplete?: (event: OverCompletedEvent) => void;
}

let callbacks: SimulatorCallbacks = {};
let timer: NodeJS.Timeout | null = null;
let ticking = false;

export function setSimulatorCallbacks(next: SimulatorCallbacks): void {
  callbacks = next;
}

const DEFAULT_TEAM_A = [
  'R. Sharma',
  'V. Kohli',
  'S. Gill',
  'S. Yadav',
  'KL Rahul',
  'H. Pandya',
  'R. Jadeja',
  'A. Patel',
  'J. Bumrah',
  'M. Siraj',
  'K. Yadav',
];

const DEFAULT_TEAM_B = [
  'D. Warner',
  'T. Head',
  'M. Marsh',
  'S. Smith',
  'G. Maxwell',
  'M. Stoinis',
  'A. Carey',
  'P. Cummins',
  'M. Starc',
  'A. Zampa',
  'J. Hazlewood',
];

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'run out'];

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function getOutcome(): {
  runs: number;
  extraRuns: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType?: string;
} {
  const r = Math.random();
  if (r < 0.24) return { runs: 0, extraRuns: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.56) return { runs: 1, extraRuns: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.68) return { runs: 2, extraRuns: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.70) return { runs: 3, extraRuns: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.82) return { runs: 4, extraRuns: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.89) return { runs: 6, extraRuns: 0, extraType: 'none', isLegal: true, isWicket: false };
  if (r < 0.93) return { runs: 0, extraRuns: 1, extraType: 'wide', isLegal: false, isWicket: false };
  if (r < 0.95) {
    const batRuns = Math.random() < 0.4 ? 1 : 0;
    return { runs: batRuns, extraRuns: 1, extraType: 'noball', isLegal: false, isWicket: false };
  }
  if (r < 0.96) return { runs: 0, extraRuns: 1, extraType: 'legbye', isLegal: true, isWicket: false };
  return {
    runs: 0,
    extraRuns: 0,
    extraType: 'none',
    isLegal: true,
    isWicket: true,
    wicketType: pickRandom(WICKET_TYPES),
  };
}

// Reconstruct striker/non-striker from persisted balls so restarts resume cleanly
function resolveCreaseState(inningsBalls: IBall[], battingSquad: string[], bowlingSquad: string[]) {
  let striker = battingSquad[0] ?? 'Batter 1';
  let nonStriker = battingSquad[1] ?? 'Batter 2';
  let nextBatterIdx = 2;

  let lastOver = 0;
  for (const ball of inningsBalls) {
    const isNewOver = ball.over > lastOver;
    if (isNewOver && lastOver > 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
    lastOver = ball.over;

    if (ball.isWicket) {
      striker = battingSquad[nextBatterIdx] ?? `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
    } else {
      const swapRuns = ball.extraType === 'bye' || ball.extraType === 'legbye' ? ball.extraRuns : ball.runs;
      if (swapRuns % 2 === 1) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
  }

  const legalBalls = inningsBalls.filter((b) => b.isLegal).length;
  const currentOver = Math.floor(legalBalls / 6) + 1;
  const prevLegalInOver = legalBalls % 6;

  // Swap ends after finishing the previous over's 6th legal ball
  if (inningsBalls.length > 0 && prevLegalInOver === 0 && currentOver > lastOver) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  const bowlers = bowlingSquad.slice(-5);
  const bowlerPool = bowlers.length > 0 ? bowlers : bowlingSquad;
  const bowler = bowlerPool[(currentOver - 1) % bowlerPool.length] ?? 'Bowler';

  return {
    striker,
    nonStriker,
    bowler,
    legalBalls,
    currentOver,
    ballInOver: prevLegalInOver + 1,
  };
}

export async function generateNextBall(
  matchId: string
): Promise<{ ball: IBall; match: IMatch; overCompleted: OverCompletedEvent | null } | null> {
  const match = await Match.findOne({ matchId });
  if (!match) return null;

  if (match.status === 'completed' && matchId !== 'demo') {
    return null;
  }

  const cycleBalls = await Ball.find({ matchId, cycle: match.cycle }).sort({ seq: 1 });
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);
  const activeBalls = match.currentInnings === 1 ? inn1Balls : inn2Balls;

  const battingSquad =
    match.currentInnings === 1
      ? match.teamAPlayers.length > 0
        ? match.teamAPlayers
        : DEFAULT_TEAM_A
      : match.teamBPlayers.length > 0
        ? match.teamBPlayers
        : DEFAULT_TEAM_B;

  const bowlingSquad =
    match.currentInnings === 1
      ? match.teamBPlayers.length > 0
        ? match.teamBPlayers
        : DEFAULT_TEAM_B
      : match.teamAPlayers.length > 0
        ? match.teamAPlayers
        : DEFAULT_TEAM_A;

  const { striker, bowler, legalBalls, currentOver, ballInOver } = resolveCreaseState(
    activeBalls,
    battingSquad,
    bowlingSquad
  );

  const outcome = getOutcome();
  const totalRuns = outcome.runs + outcome.extraRuns;

  // Atomic seq increment so concurrent simulate calls never collide
  const updatedMatch = await Match.findOneAndUpdate(
    { matchId },
    { $inc: { lastSeq: 1 }, $set: { status: 'live' } },
    { new: true }
  );
  if (!updatedMatch) return null;

  const ball = await Ball.create({
    matchId,
    cycle: updatedMatch.cycle,
    seq: updatedMatch.lastSeq,
    innings: updatedMatch.currentInnings,
    over: currentOver,
    ballInOver,
    batter: striker,
    bowler,
    runs: outcome.runs,
    extraRuns: outcome.extraRuns,
    totalRuns,
    extraType: outcome.extraType,
    isLegal: outcome.isLegal,
    isWicket: outcome.isWicket,
    wicketType: outcome.wicketType,
    commentary: '',
  });

  const newLegalBalls = legalBalls + (outcome.isLegal ? 1 : 0);
  const newWickets = activeBalls.filter((b) => b.isWicket).length + (outcome.isWicket ? 1 : 0);
  const newRuns = activeBalls.reduce((sum, b) => sum + b.totalRuns, 0) + totalRuns;

  let overCompleted: OverCompletedEvent | null = null;
  if (outcome.isLegal && newLegalBalls % 6 === 0) {
    const overRuns =
      activeBalls
        .filter((b) => b.over === currentOver)
        .reduce((sum, b) => sum + b.totalRuns, 0) + totalRuns;
    overCompleted = {
      matchId,
      cycle: updatedMatch.cycle,
      innings: updatedMatch.currentInnings,
      over: currentOver,
      actualRuns: overRuns,
    };
  }

  const inningsDoneByOvers = newLegalBalls >= updatedMatch.oversPerInnings * 6;
  const inningsDoneByWickets = newWickets >= 10;
  const target = inn1Balls.reduce((sum, b) => sum + b.totalRuns, 0) + 1;
  const chased = updatedMatch.currentInnings === 2 && newRuns >= target;

  let finalMatch = updatedMatch;
  if (inningsDoneByOvers || inningsDoneByWickets || chased) {
    if (updatedMatch.currentInnings === 1) {
      finalMatch = (await Match.findOneAndUpdate(
        { matchId },
        {
          $set: {
            currentInnings: 2,
            battingTeam: updatedMatch.teamB,
            bowlingTeam: updatedMatch.teamA,
          },
        },
        { new: true }
      )) ?? updatedMatch;
    } else if (matchId === 'demo') {
      finalMatch = (await Match.findOneAndUpdate(
        { matchId },
        {
          $inc: { cycle: 1 },
          $set: {
            currentInnings: 1,
            battingTeam: updatedMatch.teamA,
            bowlingTeam: updatedMatch.teamB,
            status: 'live',
          },
        },
        { new: true }
      )) ?? updatedMatch;
    } else {
      finalMatch = (await Match.findOneAndUpdate(
        { matchId },
        { $set: { status: 'completed' } },
        { new: true }
      )) ?? updatedMatch;
    }
  }

  callbacks.onBall?.(ball, finalMatch);
  if (overCompleted) {
    callbacks.onOverComplete?.(overCompleted);
  }

  return { ball, match: finalMatch, overCompleted };
}

export function startDemoSimulator(intervalMs: number): void {
  if (timer) return;
  const safeInterval = Math.min(Math.max(intervalMs, 500), 3000);
  timer = setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      await generateNextBall('demo');
    } catch (err) {
      console.error('Demo simulator tick error:', err);
    } finally {
      ticking = false;
    }
  }, safeInterval);
  console.log(`Demo simulator started (every ${safeInterval}ms)`);
}

export function stopDemoSimulator(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

export { DEFAULT_TEAM_A, DEFAULT_TEAM_B };
