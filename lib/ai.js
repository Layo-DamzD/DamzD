/**
 * AI bridge — works with ANY OpenAI-compatible /chat/completions endpoint.
 * Configure in config.js → config.ai.
 * Powers .claude (the smart router), .translate, .summarize and
 * human-mode conversations.
 */
const config = require('../config');

async function aiChat(messages) {
  const { endpoint, apiKey, model } = config.ai || {};
  if (!endpoint || !apiKey) {
    throw new Error(
      'the AI brain is not plugged in yet — set config.ai (endpoint + apiKey + model) in config.js and restart'
    );
  }
  const url = String(endpoint).replace(/\/+$/, '') + '/chat/completions';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model: model || 'gpt-4o-mini', messages, temperature: 0.8 }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`AI endpoint error ${res.status}: ${t.slice(0, 160) || res.statusText}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('the AI endpoint returned an empty answer');
  return String(text).trim();
}

/** True when an AI bridge is configured (endpoint + apiKey). */
function aiReady() {
  return !!(config.ai && config.ai.endpoint && config.ai.apiKey);
}

async function aiAsk(question, system = null) {
  const msgs = [];
  if (system) msgs.push({ role: 'system', content: system });
  msgs.push({ role: 'user', content: question });
  return aiChat(msgs);
}

/** Free text-to-image via pollinations.ai (no key needed) — powers .flux. */
async function fluxImage(prompt, { width = 1024, height = 1024 } = {}) {
  const url =
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
    `?width=${width}&height=${height}&nologo=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`image generation failed (${res.status}) — try again or rephrase`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024) throw new Error('image generation returned nothing usable — try another prompt');
  return buf;
}

module.exports = { aiChat, aiAsk, fluxImage, aiReady };
