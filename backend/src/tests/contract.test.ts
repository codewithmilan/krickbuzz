import http from 'http';
import mongoose from 'mongoose';
import request from 'supertest';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { seedDatabase } from '../scripts/seed.js';
import { User } from '../models/User.js';
import { Match } from '../models/Match.js';
import { Ball, type IBall } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { computeInningsStats, formatOvers } from '../services/scoreboard.js';
import { scoreCompletedOver, scorePrediction } from '../services/predictions.js';
import { resetRateLimits } from '../services/rateLimit.js';
import {
  attachWebSocketHub,
  broadcastBall,
  closeWebSocketHub,
  serializeBall,
} from '../ws/hub.js';
import { setSimulatorCallbacks } from '../services/simulator.js';

const TEST_DB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/krikbuzz_live_test';

describe('scoreboard and prediction helpers', () => {
  it('excludes wides and no-balls from legal ball count', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(7)).toBe('1.1');

    const sampleBalls = [
      { over: 1, ballInOver: 1, batter: 'A', bowler: 'B', runs: 4, extraRuns: 0, totalRuns: 4, extraType: 'none', isLegal: true, isWicket: false },
      { over: 1, ballInOver: 2, batter: 'A', bowler: 'B', runs: 0, extraRuns: 1, totalRuns: 1, extraType: 'wide', isLegal: false, isWicket: false },
      { over: 1, ballInOver: 2, batter: 'A', bowler: 'B', runs: 1, extraRuns: 1, totalRuns: 2, extraType: 'noball', isLegal: false, isWicket: false },
      { over: 1, ballInOver: 2, batter: 'A', bowler: 'B', runs: 0, extraRuns: 0, totalRuns: 0, extraType: 'none', isLegal: true, isWicket: true, wicketType: 'bowled' },
    ] as IBall[];

    const stats = computeInningsStats(sampleBalls, 1, 'India', 'Australia');
    expect(stats.runs).toBe(7);
    expect(stats.wickets).toBe(1);
    expect(stats.legalBalls).toBe(2);
    expect(stats.overs).toBe('0.2');
    expect(stats.runRate).toBe(21);
  });

  it('scores predictions 10 exact, 3 adjacent, 0 otherwise', () => {
    expect(scorePrediction('0-5', 4)).toBe(10);
    expect(scorePrediction('0-5', 8)).toBe(3);
    expect(scorePrediction('0-5', 14)).toBe(0);
    expect(scorePrediction('6-10', 10)).toBe(10);
    expect(scorePrediction('6-10', 12)).toBe(3);
    expect(scorePrediction('11+', 15)).toBe(10);
    expect(scorePrediction('11+', 3)).toBe(0);
  });
});

describe('API & WebSocket contract', () => {
  const app = createApp();
  let server: http.Server;
  let port = 0;
  let fanToken = '';
  let adminToken = '';

  beforeAll(async () => {
    await mongoose.connect(TEST_DB_URI, { serverSelectionTimeoutMS: 3000 });
    await Promise.all([
      User.deleteMany({}),
      Match.deleteMany({}),
      Ball.deleteMany({}),
      Prediction.deleteMany({}),
      ChatMessage.deleteMany({}),
    ]);
    resetRateLimits();
    await seedDatabase();

    server = http.createServer(app);
    attachWebSocketHub(server);
    setSimulatorCallbacks({
      onBall: (ball, match) => {
        broadcastBall(match.matchId, serializeBall(ball));
      },
      onOverComplete: (event) => {
        void scoreCompletedOver(event);
      },
    });

    await new Promise<void>((resolve) => {
      server.listen(0, () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    closeWebSocketHub();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it('GET /api/health returns ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('POST /api/auth/signup defaults role to fan and /login works', async () => {
    const signupRes = await request(app).post('/api/auth/signup').send({
      email: 'fan1@test.local',
      password: 'password123',
      name: 'Fan One',
      role: 'admin',
    });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.token).toBeTruthy();
    expect(signupRes.body.user.role).toBe('fan');
    fanToken = signupRes.body.token;

    const loginRes = await request(app).post('/api/auth/login').send({
      email: config.adminEmail,
      password: config.adminPassword,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('admin');
    adminToken = loginRes.body.token;
  });

  it('GET /api/matches includes demo match', async () => {
    const res = await request(app).get('/api/matches');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.some((m: { matchId: string }) => m.matchId === 'demo')).toBe(true);
  });

  it('POST /api/matches/:id/simulate is admin-only', async () => {
    const unauth = await request(app).post('/api/matches/demo/simulate');
    expect(unauth.status).toBe(401);

    const fanRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanRes.status).toBe(403);

    const adminRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(201);
    expect(adminRes.body.ball.seq).toBe(1);
  });

  it('allows prediction for next over, blocks duplicate and started over', async () => {
    const okRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 2, bucket: '6-10' });
    expect(okRes.status).toBe(201);

    const dupRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(dupRes.status).toBe(409);

    const lockedRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(lockedRes.status).toBe(409);
  });

  it('GET /api/matches/:id/balls?since=<seq> returns ascending balls and WS replays missed seq', async () => {
    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`);
    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`);

    const restRes = await request(app).get('/api/matches/demo/balls?since=1');
    expect(restRes.status).toBe(200);
    expect(restRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3]);

    const received = await new Promise<number[]>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=1`);
      const seqs: number[] = [];
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`Timed out waiting for WS replay, got ${seqs.join(',')}`));
      }, 4000);

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ball') {
          seqs.push(msg.seq);
          if (seqs.length === 2) {
            clearTimeout(timer);
            ws.close();
            resolve(seqs);
          }
        }
      });
      ws.on('error', reject);
    });

    expect(received).toEqual([2, 3]);
  });

  it('GET /api/matches/:id/leaderboard returns array', async () => {
    const res = await request(app).get('/api/matches/demo/leaderboard');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.leaderboard)).toBe(true);
  });

  it('POST /api/matches/:id/chat rejects toxic text (422) and enforces 5/10s limit (429)', async () => {
    const toxic = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'you are an idiot' });
    expect(toxic.status).toBe(422);

    // Count starts after the toxic request already consumed a slot, so reset cleanly first
    resetRateLimits();
    for (let i = 0; i < 5; i += 1) {
      const ok = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Great shot ${i}!` });
      expect(ok.status).toBe(201);
    }

    const limited = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'One too many' });
    expect(limited.status).toBe(429);
  }, 20000);

  it('POST /api/matches/:id/ask returns answer string', async () => {
    const res = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the current score?' });
    expect(res.status).toBe(200);
    expect(typeof res.body.answer).toBe('string');
    expect(res.body.answer.length).toBeGreaterThan(0);
  }, 20000);
});
