import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { computeScoreboard } from '../services/scoreboard.js';
import { generateNextBall } from '../services/simulator.js';
import { serializeBall } from '../ws/hub.js';

const router = Router();

router.get('/', async (_req, res) => {
  try {
    const matches = await Match.find().sort({ createdAt: 1 });
    const results = await Promise.all(
      matches.map(async (match) => {
        const cycleBalls = await Ball.find({ matchId: match.matchId, cycle: match.cycle }).sort({ seq: 1 });
        const scoreboard = computeScoreboard(match, cycleBalls);
        return {
          id: match.matchId,
          matchId: match.matchId,
          title: match.title,
          teamA: match.teamA,
          teamB: match.teamB,
          status: match.status,
          oversPerInnings: match.oversPerInnings,
          currentInnings: match.currentInnings,
          battingTeam: match.battingTeam,
          bowlingTeam: match.bowlingTeam,
          cycle: match.cycle,
          lastSeq: match.lastSeq,
          scoreboard,
        };
      })
    );
    res.json(results);
  } catch (err) {
    console.error('List matches error:', err);
    res.status(500).json({ error: 'Failed to load matches' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const match = await Match.findOne({ matchId: req.params.id });
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const cycleBalls = await Ball.find({ matchId: match.matchId, cycle: match.cycle }).sort({ seq: 1 });
    const scoreboard = computeScoreboard(match, cycleBalls);
    res.json({
      id: match.matchId,
      matchId: match.matchId,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status,
      oversPerInnings: match.oversPerInnings,
      currentInnings: match.currentInnings,
      battingTeam: match.battingTeam,
      bowlingTeam: match.bowlingTeam,
      cycle: match.cycle,
      lastSeq: match.lastSeq,
      scoreboard,
    });
  } catch (err) {
    console.error('Get match error:', err);
    res.status(500).json({ error: 'Failed to load match' });
  }
});

router.get('/:id/balls', async (req, res) => {
  try {
    const matchId = req.params.id;
    const match = await Match.findOne({ matchId });
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const sinceRaw = req.query.since;
    let since = 0;
    if (sinceRaw !== undefined && sinceRaw !== '') {
      since = Number(sinceRaw);
      if (!Number.isInteger(since) || since < 0) {
        res.status(400).json({ error: 'since must be a non-negative integer' });
        return;
      }
    }

    const balls = await Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 });
    res.json({ balls: balls.map((b) => serializeBall(b)) });
  } catch (err) {
    console.error('Get balls error:', err);
    res.status(500).json({ error: 'Failed to load balls' });
  }
});

router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  try {
    const matchId = String(req.params.id);
    const result = await generateNextBall(matchId);
    if (!result) {
      res.status(404).json({ error: 'Match not found or already completed' });
      return;
    }

    const cycleBalls = await Ball.find({ matchId, cycle: result.match.cycle }).sort({ seq: 1 });
    const scoreboard = computeScoreboard(result.match, cycleBalls);
    res.status(201).json({ ball: serializeBall(result.ball), scoreboard });
  } catch (err) {
    console.error('Simulate ball error:', err);
    res.status(500).json({ error: 'Failed to simulate ball' });
  }
});

export default router;
