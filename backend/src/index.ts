import http from 'http';
import { config } from './config.js';
import { connectDb } from './db.js';
import { createApp } from './app.js';
import { seedDatabase } from './scripts/seed.js';
import { Ball } from './models/Ball.js';
import { computeScoreboard } from './services/scoreboard.js';
import { setSimulatorCallbacks, startDemoSimulator, stopDemoSimulator } from './services/simulator.js';
import { generateBallCommentary } from './services/ai.js';
import { getLeaderboard, scoreCompletedOver } from './services/predictions.js';
import { attachWebSocketHub, broadcastBall, broadcastToMatch, closeWebSocketHub, serializeBall } from './ws/hub.js';

async function main() {
  await connectDb();
  await seedDatabase();

  const app = createApp();
  const server = http.createServer(app);
  attachWebSocketHub(server);

  setSimulatorCallbacks({
    onBall: (ball, match) => {
      // Push live ball immediately without waiting on scoreboard or AI commentary
      const serialized = serializeBall(ball);
      broadcastBall(match.matchId, serialized);

      void Ball.find({ matchId: match.matchId, cycle: match.cycle })
        .sort({ seq: 1 })
        .then((cycleBalls) => {
          const scoreboard = computeScoreboard(match, cycleBalls);
          broadcastToMatch(match.matchId, { type: 'scoreboard', scoreboard });
        })
        .catch((err) => {
          console.error('Scoreboard broadcast error:', err);
        });

      void generateBallCommentary(ball)
        .then(async (commentary) => {
          await Ball.updateOne({ _id: ball._id }, { $set: { commentary } });
          broadcastToMatch(match.matchId, {
            type: 'commentary',
            seq: ball.seq,
            commentary,
          });
        })
        .catch((err) => {
          console.error('Commentary broadcast error:', err);
        });
    },
    onOverComplete: (event) => {
      void scoreCompletedOver(event)
        .then(async (count) => {
          if (count > 0) {
            const leaderboard = await getLeaderboard(event.matchId);
            broadcastToMatch(event.matchId, { type: 'leaderboard', leaderboard });
          }
        })
        .catch((err) => {
          console.error('Over scoring error:', err);
        });
    },
  });

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live backend listening on http://localhost:${config.port}`);
    startDemoSimulator(config.simulatorIntervalMs);
  });

  const shutdown = () => {
    stopDemoSimulator();
    closeWebSocketHub();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
