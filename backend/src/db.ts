import mongoose from 'mongoose';
import { config } from './config.js';

export async function connectDb(uri = config.mongoUri): Promise<void> {
  await mongoose.connect(uri);
  console.log(`MongoDB connected: ${mongoose.connection.name}`);
}
