import mongoose, { Schema, Document } from 'mongoose';

export type MatchStatus = 'live' | 'upcoming' | 'completed';

export interface IMatch extends Document {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  teamAPlayers: string[];
  teamBPlayers: string[];
  status: MatchStatus;
  oversPerInnings: number;
  currentInnings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  // Incremented when the demo match restarts so seq keeps rising for WS replay
  cycle: number;
  lastSeq: number;
  createdAt: Date;
  updatedAt: Date;
}

const matchSchema = new Schema<IMatch>(
  {
    matchId: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true, trim: true },
    teamA: { type: String, required: true, trim: true },
    teamB: { type: String, required: true, trim: true },
    teamAPlayers: { type: [String], default: [] },
    teamBPlayers: { type: [String], default: [] },
    status: { type: String, enum: ['live', 'upcoming', 'completed'], default: 'live' },
    oversPerInnings: { type: Number, default: 5 },
    currentInnings: { type: Number, enum: [1, 2], default: 1 },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    cycle: { type: Number, default: 1 },
    lastSeq: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Match = mongoose.model<IMatch>('Match', matchSchema);
