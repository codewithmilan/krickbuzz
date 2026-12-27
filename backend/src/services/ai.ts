import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';
import type { IBall } from '../models/Ball.js';
import type { Scoreboard } from './scoreboard.js';

let geminiClient: GoogleGenAI | null = null;
let geminiCooldownUntil = 0;
let groqCooldownUntil = 0;

const COOLDOWN_MS = 15 * 60 * 1000;

function isQuotaError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota') || msg.includes('rate_limit');
}

function getGeminiClient(): GoogleGenAI | null {
  const key = config.geminiApiKey.trim();
  if (!key || key === 'your-gemini-api-key') return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: key });
  }
  return geminiClient;
}

function hasGroqKey(): boolean {
  const key = config.groqApiKey.trim();
  return Boolean(key && key !== 'your-groq-api-key');
}

async function callGroq(prompt: string): Promise<string> {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.groqApiKey.trim()}`,
    },
    body: JSON.stringify({
      model: config.groqModel,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Groq API error (${res.status}): ${body}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return data.choices?.[0]?.message?.content?.trim() ?? '';
}

async function generateText(prompt: string, context: string): Promise<string | null> {
  if (hasGroqKey() && Date.now() >= groqCooldownUntil) {
    try {
      const text = await callGroq(prompt);
      if (text) return text;
    } catch (err) {
      if (isQuotaError(err)) {
        if (Date.now() >= groqCooldownUntil) {
          console.warn(`Groq quota exceeded (${context}); cooling down for 15m`);
        }
        groqCooldownUntil = Date.now() + COOLDOWN_MS;
      } else {
        console.error(`Groq ${context} failed:`, err);
      }
    }
  }

  const gemini = getGeminiClient();
  if (gemini && Date.now() >= geminiCooldownUntil) {
    try {
      const response = await gemini.models.generateContent({
        model: config.geminiModel,
        contents: prompt,
      });
      const text = response.text?.trim() ?? '';
      if (text) return text;
    } catch (err) {
      if (isQuotaError(err)) {
        if (Date.now() >= geminiCooldownUntil) {
          console.warn(`Gemini quota exceeded (${context}); cooling down for 15m`);
        }
        geminiCooldownUntil = Date.now() + COOLDOWN_MS;
      } else {
        console.error(`Gemini ${context} failed:`, err);
      }
    }
  }

  return null;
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

function fallbackAskAnswer(question: string, scoreboard: Scoreboard): string {
  const q = question.toLowerCase();
  const active =
    scoreboard.inningsSummaries.find((i) => i.innings === scoreboard.currentInnings) ??
    scoreboard.inningsSummaries[0];

  if (q.includes('score') || q.includes('how many runs') || q.includes('total')) {
    const targetNote =
      scoreboard.target !== null && scoreboard.currentInnings === 2
        ? ` Target is ${scoreboard.target}.`
        : '';
    return `${scoreboard.battingTeam} are ${scoreboard.runs}/${scoreboard.wickets} in ${scoreboard.overs} overs (CRR ${scoreboard.runRate.toFixed(2)}).${targetNote}`;
  }

  if (q.includes('run rate') || q.includes('crr') || q.includes('rate')) {
    return `Current run rate is ${scoreboard.runRate.toFixed(2)} (${scoreboard.runs}/${scoreboard.wickets} in ${scoreboard.overs} overs).`;
  }

  if (q.includes('most runs') || q.includes('top batter') || q.includes('top scorer') || q.includes('best batter')) {
    const batters = scoreboard.inningsSummaries.flatMap((i) => i.batters);
    if (batters.length === 0) return 'No batting stats are available yet in the current match data.';
    const top = [...batters].sort((a, b) => b.runs - a.runs)[0];
    return `${top.name} leads with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`;
  }

  if (q.includes('wicket') || q.includes('top bowler') || q.includes('best bowler')) {
    const bowlers = scoreboard.inningsSummaries.flatMap((i) => i.bowlers);
    if (bowlers.length === 0) return 'No bowling stats are available yet in the current match data.';
    const top = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
    return `${top.name} has the most wickets with ${top.wickets} for ${top.runs} runs in ${top.overs} overs.`;
  }

  if (q.includes('target') || q.includes('chase') || q.includes('need')) {
    if (scoreboard.target === null) return 'This is the first innings, so no target has been set yet.';
    const needed = Math.max(0, scoreboard.target - scoreboard.runs);
    return `Target is ${scoreboard.target}. ${scoreboard.battingTeam} need ${needed} more run(s).`;
  }

  if (q.includes('last over') || q.includes('recent over')) {
    const last = active?.recentOvers.at(-1);
    if (!last) return 'No overs have been recorded yet in the current innings.';
    return `Over ${last.over}: ${last.runs} run(s), ${last.wickets} wicket(s) (${last.balls.join(', ')}).`;
  }

  return 'I cannot answer that from the available match data right now (AI quota is temporarily exhausted). Try asking about score, run rate, top scorer, top bowler, target, or recent over.';
}

export async function moderateChatMessage(
  text: string
): Promise<{ abusive: boolean; reason: string }> {
  const prompt = [
    'You are a strict chat moderator for a live cricket match fan chat.',
    'Decide if the following message is abusive, hateful, harassing, threatening, or contains severe profanity.',
    'Friendly cricket banter and excitement (e.g. "what a shot!", "come on India!", "terrible drop") are ALLOWED.',
    'Reply with ONLY valid JSON: {"abusive": true|false, "reason": "short reason or empty string"}.',
    `Message: ${JSON.stringify(text)}`,
  ].join('\n');

  const raw = await generateText(prompt, 'moderation');
  if (!raw) {
    return fallbackModeration(text);
  }

  try {
    const jsonText = raw.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
    const parsed = JSON.parse(jsonText) as { abusive?: boolean; reason?: string };
    return {
      abusive: Boolean(parsed.abusive),
      reason: typeof parsed.reason === 'string' ? parsed.reason : '',
    };
  } catch {
    return fallbackModeration(text);
  }
}

export async function generateBallCommentary(ball: IBall): Promise<string> {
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

  const prompt = [
    'Write exactly ONE punchy line of cricket commentary (max 20 words) using ONLY the JSON facts below.',
    'Do not invent shot locations, fielders, speeds, scores, or anything not in the facts.',
    JSON.stringify(facts),
  ].join('\n');

  const raw = await generateText(prompt, 'commentary');
  if (!raw) {
    return fallbackCommentary(ball);
  }
  return raw.replace(/\s+/g, ' ').trim() || fallbackCommentary(ball);
}

export async function askMatchQuestion(
  question: string,
  scoreboard: Scoreboard
): Promise<string> {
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

  const raw = await generateText(prompt, 'ask');
  if (!raw) {
    return fallbackAskAnswer(question, scoreboard);
  }
  return raw;
}
