import { Prediction, type PredictionBucket } from '../models/Prediction.js';
import type { OverCompletedEvent } from './simulator.js';

const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function isValidBucket(value: unknown): value is PredictionBucket {
  return typeof value === 'string' && BUCKETS.includes(value as PredictionBucket);
}

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predicted: PredictionBucket, actualRuns: number): number {
  const actualBucket = runsToBucket(actualRuns);
  const diff = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actualBucket));
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exactHits: number;
}

export async function scoreCompletedOver(event: OverCompletedEvent): Promise<number> {
  const pending = await Prediction.find({
    matchId: event.matchId,
    cycle: event.cycle,
    innings: event.innings,
    over: event.over,
    scored: false,
  });

  if (pending.length === 0) return 0;

  await Promise.all(
    pending.map((prediction) => {
      prediction.actualRuns = event.actualRuns;
      prediction.points = scorePrediction(prediction.bucket, event.actualRuns);
      prediction.scored = true;
      return prediction.save();
    })
  );

  return pending.length;
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const rows = await Prediction.aggregate<{
    _id: unknown;
    name: string;
    points: number;
    predictions: number;
    exactHits: number;
  }>([
    { $match: { matchId, scored: true } },
    {
      $group: {
        _id: '$userId',
        points: { $sum: { $ifNull: ['$points', 0] } },
        predictions: { $sum: 1 },
        exactHits: {
          $sum: {
            $cond: [{ $eq: ['$points', 10] }, 1, 0],
          },
        },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'user',
      },
    },
    {
      $project: {
        _id: 1,
        points: 1,
        predictions: 1,
        exactHits: 1,
        name: { $ifNull: [{ $arrayElemAt: ['$user.name', 0] }, 'Fan'] },
      },
    },
    { $sort: { points: -1, exactHits: -1, name: 1 } },
    { $limit: 50 },
  ]);

  return rows.map((row) => ({
    userId: String(row._id),
    name: row.name,
    points: row.points,
    predictions: row.predictions,
    exactHits: row.exactHits,
  }));
}
