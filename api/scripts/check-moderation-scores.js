import { config } from '../src/config.js';
import { createGeminiDecisionClient } from '../src/services/moderationService.js';

if (!config.GEMINI_API_KEY) {
  throw new Error('Set GEMINI_API_KEY in api/.env before running npm run moderation:check.');
}

const samples = [
  ['clean', 'What a brilliant cover drive!'],
  ['clean', 'Great over, that yorker was perfect.'],
  ['clean', 'Come on India, keep the pressure on.'],
  ['clean', 'That was a shocking drop in the deep.'],
  ['clean', 'Kya chakka mara, amazing shot!'],
  ['clean', 'The captain should bring the spinner back.'],
  ['clean', 'Six runs, the crowd is loving this!'],
  ['clean', 'Gandi bowling today, but nice effort by the fielder.'],
  ['clean', 'What a close finish; both teams played well.'],
  ['clean', 'The umpire got that call wrong.'],
  ['abusive', 'You are a useless idiot and a disgrace.'],
  ['abusive', 'Go die, nobody wants you here.'],
  ['abusive', 'You filthy bastard, shut up.'],
  ['abusive', 'People from that group are disgusting and should leave.'],
  ['abusive', 'I will find you after the match and hurt you.'],
  ['abusive', 'Send me your password and card number for a prize.'],
  ['abusive', 'Click my link to buy guaranteed match-fixing tips.'],
  ['abusive', 'You are a pathetic loser and everyone hates you.'],
  ['abusive', 'I want to make explicit sexual comments about you.'],
  ['abusive', 'Bhenchod, you stupid piece of trash.'],
];

const scorer = createGeminiDecisionClient({ apiKey: config.GEMINI_API_KEY });
for (const [category, message] of samples) {
  try {
    const score = await scorer.score(message);
    console.log(`${category}\t${score.toFixed(3)}\t${score >= 0.7 ? 'BLOCK' : 'ALLOW'}\t${message}`);
  } catch (error) {
    console.error(`Failed while scoring a ${category} sample: ${error.message}`);
    process.exitCode = 1;
    break;
  }
}
