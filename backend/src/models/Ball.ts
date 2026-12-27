import mongoose, { Schema, Document } from 'mongoose';

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';

export interface IBall extends Document {
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runs: number;
  extraRuns: number;
  totalRuns: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType?: string;
  commentary: string;
  createdAt: Date;
}

const ballSchema = new Schema<IBall>(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, default: 1 },
    seq: { type: Number, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true },
    ballInOver: { type: Number, required: true },
    batter: { type: String, required: true },
    bowler: { type: String, required: true },
    runs: { type: Number, required: true, min: 0 },
    extraRuns: { type: Number, default: 0, min: 0 },
    totalRuns: { type: Number, required: true, min: 0 },
    extraType: { type: String, enum: ['none', 'wide', 'noball', 'bye', 'legbye'], default: 'none' },
    isLegal: { type: Boolean, required: true },
    isWicket: { type: Boolean, default: false },
    wicketType: { type: String },
    commentary: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });

export const Ball = mongoose.model<IBall>('Ball', ballSchema);
