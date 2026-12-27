import mongoose, { Schema, Document, Types } from 'mongoose';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface IPrediction extends Document {
  matchId: string;
  cycle: number;
  userId: Types.ObjectId;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  points: number | null;
  scored: boolean;
  createdAt: Date;
}

const predictionSchema = new Schema<IPrediction>(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, default: 1 },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true, min: 1 },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    actualRuns: { type: Number, default: null },
    points: { type: Number, default: null },
    scored: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

predictionSchema.index(
  { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);

export const Prediction = mongoose.model<IPrediction>('Prediction', predictionSchema);
