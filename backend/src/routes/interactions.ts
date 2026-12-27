import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { requireAuth } from '../middleware/auth.js';
import { computeScoreboard } from '../services/scoreboard.js';
import { getLeaderboard, isValidBucket } from '../services/predictions.js';
import { checkChatRateLimit } from '../services/rateLimit.js';
import { askMatchQuestion, moderateChatMessage } from '../services/ai.js';
import { broadcastToMatch } from '../ws/hub.js';

const router = Router({ mergeParams: true });

function getMatchId(params: unknown): string {
  return String((params as { id?: string }).id ?? '');
}

router.get('/predictions', requireAuth, async (req, res) => {
  try {
    const matchId = getMatchId(req.params);
    const match = await Match.findOne({ matchId });
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const predictions = await Prediction.find({
      matchId,
      cycle: match.cycle,
      userId: req.user!.id,
    }).sort({ innings: 1, over: 1 });

    res.json({ predictions });
  } catch (err) {
    console.error('Get predictions error:', err);
    res.status(500).json({ error: 'Failed to load predictions' });
  }
});

router.post('/predictions', requireAuth, async (req, res) => {
  try {
    const matchId = getMatchId(req.params);
    const match = await Match.findOne({ matchId });
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    if (match.status === 'completed') {
      res.status(409).json({ error: 'Match is already completed' });
      return;
    }

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = req.body?.bucket;

    if ((innings !== 1 && innings !== 2) || !Number.isInteger(over) || over < 1 || over > match.oversPerInnings) {
      res.status(400).json({ error: 'Invalid innings or over number' });
      return;
    }
    if (!isValidBucket(bucket)) {
      res.status(400).json({ error: 'bucket must be "0-5", "6-10", or "11+"' });
      return;
    }

    if (innings < match.currentInnings) {
      res.status(409).json({ error: 'That innings has already finished' });
      return;
    }

    // Lock once any delivery has been bowled in that over (or a later over)
    const alreadyStarted = await Ball.exists({
      matchId,
      cycle: match.cycle,
      innings,
      over: { $gte: over },
    });
    if (alreadyStarted) {
      res.status(409).json({ error: `Predictions are locked for innings ${innings}, over ${over}` });
      return;
    }

    const prediction = await Prediction.create({
      matchId,
      cycle: match.cycle,
      userId: req.user!.id,
      innings,
      over,
      bucket,
    });

    res.status(201).json({
      id: prediction._id.toString(),
      matchId: prediction.matchId,
      innings: prediction.innings,
      over: prediction.over,
      bucket: prediction.bucket,
      scored: prediction.scored,
      points: prediction.points,
    });
  } catch (err: unknown) {
    if (typeof err === 'object' && err !== null && 'code' in err && (err as { code?: number }).code === 11000) {
      res.status(409).json({ error: 'You already submitted a prediction for this over' });
      return;
    }
    console.error('Create prediction error:', err);
    res.status(500).json({ error: 'Failed to save prediction' });
  }
});

router.get('/leaderboard', async (req, res) => {
  try {
    const matchId = getMatchId(req.params);
    const match = await Match.findOne({ matchId });
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const leaderboard = await getLeaderboard(matchId);
    res.json({ leaderboard });
  } catch (err) {
    console.error('Leaderboard error:', err);
    res.status(500).json({ error: 'Failed to load leaderboard' });
  }
});

router.get('/chat', async (req, res) => {
  try {
    const matchId = getMatchId(req.params);
    const match = await Match.findOne({ matchId });
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const messages = await ChatMessage.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json({
      messages: messages.reverse().map((m) => ({
        id: m._id.toString(),
        matchId: m.matchId,
        userId: m.userId.toString(),
        userName: m.userName,
        text: m.text,
        createdAt: m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
      })),
    });
  } catch (err) {
    console.error('Get chat error:', err);
    res.status(500).json({ error: 'Failed to load chat messages' });
  }
});

router.post('/chat', requireAuth, async (req, res) => {
  try {
    const matchId = getMatchId(req.params);
    const match = await Match.findOne({ matchId });
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Message text is required' });
      return;
    }
    if (text.length > 300) {
      res.status(400).json({ error: 'Message must be 300 characters or fewer' });
      return;
    }

    const limit = checkChatRateLimit(req.user!.id);
    if (!limit.allowed) {
      res.status(429).json({
        error: 'Rate limit exceeded: max 5 messages per 10 seconds',
        retryAfterMs: limit.retryAfterMs,
      });
      return;
    }

    const moderation = await moderateChatMessage(text);
    if (moderation.abusive) {
      res.status(422).json({
        error: moderation.reason || 'Message rejected by moderation',
      });
      return;
    }

    const saved = await ChatMessage.create({
      matchId,
      userId: req.user!.id,
      userName: req.user!.name,
      text,
    });

    const message = {
      id: saved._id.toString(),
      matchId: saved.matchId,
      userId: saved.userId.toString(),
      userName: saved.userName,
      text: saved.text,
      createdAt: saved.createdAt.toISOString(),
    };

    broadcastToMatch(matchId, { type: 'chat', message });
    res.status(201).json({ message });
  } catch (err) {
    console.error('Post chat error:', err);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

router.post('/ask', async (req, res) => {
  try {
    const matchId = getMatchId(req.params);
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'question is required' });
      return;
    }

    const match = await Match.findOne({ matchId });
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const cycleBalls = await Ball.find({ matchId, cycle: match.cycle }).sort({ seq: 1 });
    const scoreboard = computeScoreboard(match, cycleBalls);
    const answer = await askMatchQuestion(question, scoreboard);

    res.json({ answer });
  } catch (err) {
    console.error('Ask match error:', err);
    res.status(500).json({ error: 'Failed to answer question' });
  }
});

export default router;
