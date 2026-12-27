import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { connectDb } from '../db.js';
import { User } from '../models/User.js';
import { Match } from '../models/Match.js';
import { DEFAULT_TEAM_A, DEFAULT_TEAM_B } from '../services/simulator.js';

export async function seedDatabase(): Promise<void> {
  const existingAdmin = await User.findOne({ email: config.adminEmail.toLowerCase() });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(config.adminPassword, 10);
    await User.create({
      email: config.adminEmail.toLowerCase(),
      passwordHash,
      name: config.adminName,
      role: 'admin',
    });
    console.log(`Seeded admin user: ${config.adminEmail}`);
  } else if (existingAdmin.role !== 'admin') {
    existingAdmin.role = 'admin';
    await existingAdmin.save();
  }

  const demoMatch = await Match.findOne({ matchId: 'demo' });
  if (!demoMatch) {
    await Match.create({
      matchId: 'demo',
      title: 'India vs Australia — Live Demo',
      teamA: 'India',
      teamB: 'Australia',
      teamAPlayers: DEFAULT_TEAM_A,
      teamBPlayers: DEFAULT_TEAM_B,
      status: 'live',
      oversPerInnings: 5,
      currentInnings: 1,
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      cycle: 1,
      lastSeq: 0,
    });
    console.log('Seeded demo match');
  }
}

const isDirectRun = process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js');
if (isDirectRun) {
  connectDb()
    .then(seedDatabase)
    .then(() => mongoose.disconnect())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
