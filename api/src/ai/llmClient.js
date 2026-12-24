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
            { role: 'system', content: system },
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
