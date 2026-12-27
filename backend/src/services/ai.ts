import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';
import type { IBall } from '../models/Ball.js';
import type { Scoreboard } from './scoreboard.js';

let client: GoogleGenAI | null = null;
let quotaCooldownUntil = 0;

function isQuotaError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
}

function noteQuotaExceeded(context: string): void {
  const cooldownMs = 15 * 60 * 1000;
  if (Date.now() >= quotaCooldownUntil) {
    console.warn(`Gemini quota exceeded (${context}); using fallback for 15m`);
  }
  quotaCooldownUntil = Date.now() + cooldownMs;
}

function getClient(): GoogleGenAI | null {
  const key = config.geminiApiKey.trim();
  if (!key || key === 'your-gemini-api-key') return null;
  if (!client) {
    client = new GoogleGenAI({ apiKey: key });
  }
  return client;
}

const TOXIC_PATTERNS = [
  /\b(fuck|fucker|fucking|shit|bitch|asshole|bastard|dickhead|slut|whore)\b/i,
  /\b(idiot|moron|stupid\s+fool|kill\s+yourself|kys|die\s+you|hate\s+you)\b/i,
  /\b(nigger|faggot|retard|chutiya|madarchod|bhenchod|harami)\b/i,
];

function fallbackModeration(text: string): { abusive: boolean; reason: string } {
  for (const pattern of TOXIC_PATTERNS) {
    if (pattern.test(text)) {
      return { abusive: true, reason: 'Message violates community guidelines' };
    }
  }
  return { abusive: false, reason: '' };
}

function fallbackCommentary(ball: IBall): string {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    return `${overLabel} OUT! ${ball.bowler} dismisses ${ball.batter} (${ball.wicketType || 'wicket'}).`;
  }
  if (ball.extraType === 'wide') {
    return `${overLabel} Wide ball from ${ball.bowler} to ${ball.batter}, ${ball.totalRuns} extra run(s).`;
  }
  if (ball.extraType === 'noball') {
    return `${overLabel} No-ball from ${ball.bowler} to ${ball.batter}, ${ball.totalRuns} run(s) added.`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return `${overLabel} ${ball.extraRuns} ${ball.extraType}(s) off ${ball.bowler} to ${ball.batter}.`;
  }
  if (ball.runs === 6) {
    return `${overLabel} SIX! ${ball.batter} launches ${ball.bowler} over the rope.`;
  }
  if (ball.runs === 4) {
    return `${overLabel} FOUR! ${ball.batter} sends ${ball.bowler} to the boundary.`;
  }
  if (ball.runs === 0) {
    return `${overLabel} Dot ball, ${ball.bowler} keeps ${ball.batter} quiet.`;
  }
  return `${overLabel} ${ball.batter} takes ${ball.runs} run(s) off ${ball.bowler}.`;
}

export async function moderateChatMessage(
  text: string
): Promise<{ abusive: boolean; reason: string }> {
  const ai = getClient();
  if (!ai || Date.now() < quotaCooldownUntil) {
    return fallbackModeration(text);
  }

  try {
    const prompt = [
      'You are a strict chat moderator for a live cricket match fan chat.',
      'Decide if the following message is abusive, hateful, harassing, threatening, or contains severe profanity.',
      'Friendly cricket banter and excitement (e.g. "what a shot!", "come on India!", "terrible drop") are ALLOWED.',
      'Reply with ONLY valid JSON: {"abusive": true|false, "reason": "short reason or empty string"}.',
      `Message: ${JSON.stringify(text)}`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: prompt,
    });

    const raw = (response.text ?? '').trim();
    const jsonText = raw.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
    const parsed = JSON.parse(jsonText) as { abusive?: boolean; reason?: string };
    return {
      abusive: Boolean(parsed.abusive),
      reason: typeof parsed.reason === 'string' ? parsed.reason : '',
    };
  } catch (err) {
    if (isQuotaError(err)) {
      noteQuotaExceeded('moderation');
    } else {
      console.error('Gemini moderation failed, using fallback:', err);
    }
    return fallbackModeration(text);
  }
}

export async function generateBallCommentary(ball: IBall): Promise<string> {
  const ai = getClient();
  if (!ai || Date.now() < quotaCooldownUntil) {
    return fallbackCommentary(ball);
  }

  const facts = {
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    batter: ball.batter,
    bowler: ball.bowler,
    runsOffBat: ball.runs,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType ?? null,
  };

  try {
    const prompt = [
      'Write exactly ONE punchy line of cricket commentary (max 20 words) using ONLY the JSON facts below.',
      'Do not invent shot locations, fielders, speeds, scores, or anything not in the facts.',
      JSON.stringify(facts),
    ].join('\n');

    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: prompt,
    });

    const line = (response.text ?? '').replace(/\s+/g, ' ').trim();
    return line || fallbackCommentary(ball);
  } catch (err) {
    if (isQuotaError(err)) {
      noteQuotaExceeded('commentary');
    } else {
      console.error('Gemini commentary failed, using fallback:', err);
    }
    return fallbackCommentary(ball);
  }
}

export async function askMatchQuestion(
  question: string,
  scoreboard: Scoreboard
): Promise<string> {
  const ai = getClient();
  if (!ai) {
    return 'AI match Q&A is unavailable because GEMINI_API_KEY is not configured.';
  }
  if (Date.now() < quotaCooldownUntil) {
    return 'Gemini API daily free-tier quota is temporarily exhausted. Please try again later.';
  }

  // Only include facts derived straight from MongoDB
  const matchFacts = {
    title: scoreboard.title,
    teams: [scoreboard.teamA, scoreboard.teamB],
    status: scoreboard.status,
    oversPerInnings: scoreboard.oversPerInnings,
    currentInnings: scoreboard.currentInnings,
    battingTeam: scoreboard.battingTeam,
    bowlingTeam: scoreboard.bowlingTeam,
    currentScore: `${scoreboard.runs}/${scoreboard.wickets}`,
    currentOvers: scoreboard.overs,
    runRate: scoreboard.runRate,
    target: scoreboard.target,
    inningsSummaries: scoreboard.inningsSummaries.map((inn) => ({
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: inn.extras,
      batters: inn.batters,
      bowlers: inn.bowlers,
      recentOvers: inn.recentOvers,
    })),
  };

  const prompt = [
    'You are a factual cricket match assistant for Krikbuzz Live.',
    'Answer the user question strictly and ONLY using the JSON match data below.',
    'Never invent, estimate, or recall outside numbers, players, venues, weather, history, or outcomes.',
    'If the data does not contain the answer, clearly say you cannot answer from the available match data.',
    'Keep your answer concise (1-3 sentences).',
    '',
    `MATCH_DATA: ${JSON.stringify(matchFacts)}`,
    `QUESTION: ${JSON.stringify(question)}`,
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: prompt,
    });

    const answer = (response.text ?? '').trim();
    return answer || 'I could not find an answer to that in the current match data.';
  } catch (err) {
    if (isQuotaError(err)) {
      noteQuotaExceeded('ask');
      return 'Gemini API daily free-tier quota is temporarily exhausted. Please try again later.';
    }
    throw err;
  }
}
