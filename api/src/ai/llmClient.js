const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

/**
 * Creates a minimal Groq client. Other providers only need to implement `completeJson`.
 * @param {{ apiKey: string, model: string, timeoutMs?: number, fetchImpl?: typeof fetch }} options
 * @returns {{ completeJson: (prompt: { system: string, user: string }) => Promise<object> }}
 */
export function createGroqClient({ apiKey, model, timeoutMs = 1500, fetchImpl = fetch }) {
  return {
    async completeJson({ system, user }) {
      const response = await fetchImpl(GROQ_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_completion_tokens: 512,
          response_format: { type: 'json_object' },
          // Only the reasoning models accept this; low effort keeps chat responsive.
          ...(model.includes('gpt-oss') && { reasoning_effort: 'low' }),
          messages: [
            { role: 'system', content: `${system}\nRespond with a JSON object.` },
            { role: 'user', content: user },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`Groq request failed with status ${response.status}`);
      const data = await response.json();
      return JSON.parse(data.choices?.[0]?.message?.content);
    },
  };
}

/**
 * Creates a deterministic mock for tests and no-key local runs.
 * @param {{ mode?: 'commentary'|'answer'|'summary', value?: object }} [options]
 * @returns {{ completeJson: (prompt: { system: string, user: string }) => Promise<object> }}
 */
export function createMockLlmClient({ mode = 'commentary', value } = {}) {
  return {
    async completeJson({ user }) {
      if (value) return value;
      if (mode === 'answer') return { answer: 'That fact is available in the current match fact sheet.' };
      if (mode === 'summary') return { summary: 'A competitive innings.', highlights: ['Runs were scored', 'Wickets fell', 'The innings ended'] };
      const parsed = JSON.parse(user);
      if (parsed.wicketType) return { commentary: `Wicket. ${parsed.wicketType.replaceAll('_', ' ')}.` };
      if (parsed.runsOffBat === 6) return { commentary: 'A clean six.' };
      if (parsed.runsOffBat === 4) return { commentary: 'Driven to the boundary.' };
      return { commentary: 'Ball played.' };
    },
  };
}
