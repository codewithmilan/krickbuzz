
# Krikbuzz Live

Real-time cricket match centre with live ball simulation, native WebSocket replay, over predictions & leaderboard, moderated fan chat, and Gemini-powered commentary and Q&A.

## Tech Stack
- **Backend:** Node.js, Express, TypeScript, MongoDB (Mongoose), `ws`, `jsonwebtoken`, `bcryptjs`, `@google/genai`
- **Frontend:** React, Vite, TypeScript, Tailwind CSS

## Project Structure
```text
backend/
  src/
    models/       # User, Match, Ball, Prediction, ChatMessage
    middleware/   # JWT auth & role guards
    routes/       # auth, matches, predictions/leaderboard/chat/ask
    services/     # scoreboard, simulator, predictions, rateLimit, ai
    ws/           # native WebSocket hub with since=<seq> replay buffering
    scripts/      # seed script (admin user + demo match)
    tests/        # Vitest + Supertest contract tests
frontend/
  src/
    components/   # Scoreboard, BallFeed, PredictionsPanel, ChatPanel, AskPanel, AuthModal
```

## Setup

### 1. Prerequisites
- Node.js 20+
- MongoDB running locally (or a MongoDB Atlas URI)
- Optional: Gemini API key (`GEMINI_API_KEY`). If omitted, commentary and chat moderation fall back to deterministic local rules, and `/ask` reports that AI Q&A requires the key.

### 2. Backend
```bash
cd backend
cp .env.example .env
npm install
npm run seed
npm run dev
```

Backend runs at `http://localhost:4000` (WebSocket at `ws://localhost:4000/ws?matchId=demo`).
The `demo` match starts simulating automatically every `SIMULATOR_INTERVAL_MS` (default `2500ms`, capped at `<= 3000ms`) and loops forever while keeping `seq` strictly increasing.

Default seeded admin (configurable via `.env`):
- Email: `admin@krikbuzz.live`
- Password: `admin123`

### 3. Frontend
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/ws` to `http://localhost:4000`.

## API Contract
- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `{ token, user: { id, email, name, role } }`
- `POST /api/auth/login` `{ email, password }` → `{ token, user: { id, email, name, role } }`
- `GET /api/matches` → list of matches (includes `demo`)
- `GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...] }` (ascending `seq > since`)
- `WS /ws?matchId=<id>&since=<seq>` → pushes `{ type: "ball", seq, ball }` (plus `scoreboard`, `commentary`, `chat`, `leaderboard`)
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`"0-5" | "6-10" | "11+"`)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }` (5 msg / 10s rate limit → `429`, toxic → `422`)
- `POST /api/matches/:id/ask` `{ question }` → `{ answer }`
- `POST /api/matches/:id/simulate` → admin only (`403` for `fan`)

## Tests
Requires MongoDB reachable at `TEST_MONGODB_URI` (defaults to `mongodb://127.0.0.1:27017/krikbuzz_live_test`):

```bash
cd backend
npm test
```

## Build
```bash
cd backend && npm run build
cd frontend && npm run build

