#!/usr/bin/env node
// One-shot startup warmup for the local llama.cpp gateway.
// Runs once after llm-gateway starts (via llm-warmup.service) so each model's
// compute scratchpad and KV slot are initialized before the first real visitor arrives.
// Zero recurring polling; exits cleanly after one max_tokens=1 pass per model.
import { readFileSync } from 'node:fs';

const GATEWAY_URL = (process.env.WARMUP_GATEWAY_URL ?? 'http://127.0.0.1:8081').replace(/\/+$/, '');
const API_KEY_FILE = process.env.API_KEY_FILE ?? '/etc/llm/api-key';
const HEALTH_WAIT_MS = Number.parseInt(process.env.WARMUP_HEALTH_WAIT_MS ?? '120000', 10);
const REQUEST_TIMEOUT_MS = Number.parseInt(process.env.WARMUP_REQUEST_TIMEOUT_MS ?? '90000', 10);
const WARMUP_MODELS = (process.env.WARMUP_MODELS ?? '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

function loadApiKey() {
  if (!API_KEY_FILE) return '';
  const line = readFileSync(API_KEY_FILE, 'utf8')
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find(Boolean);
  return line ?? '';
}

async function waitForHealth() {
  const deadline = Date.now() + HEALTH_WAIT_MS;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${GATEWAY_URL}/health`, { signal: AbortSignal.timeout(3_000) });
      if (res.ok) return;
    } catch {
      // Gateway or upstreams still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`llm-gateway did not report healthy within ${HEALTH_WAIT_MS}ms`);
}

async function resolveModels(apiKey) {
  if (WARMUP_MODELS.length > 0) return WARMUP_MODELS;
  const res = await fetch(`${GATEWAY_URL}/v1/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`/v1/models returned HTTP ${res.status}`);
  const payload = await res.json();
  const seen = new Set();
  const models = [];
  for (const item of payload?.data ?? []) {
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push(id);
  }
  return models;
}

async function warmModel(model, apiKey) {
  const startedAt = Date.now();
  const res = await fetch(`${GATEWAY_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 1,
      temperature: 0,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    throw new Error(`HTTP ${res.status} ${detail}`);
  }
  await res.text();
  console.log(`[llm-warmup] warmed ${model} in ${Date.now() - startedAt}ms`);
}

async function main() {
  const apiKey = loadApiKey();
  await waitForHealth();
  const models = await resolveModels(apiKey);
  if (models.length === 0) {
    console.log('[llm-warmup] no models advertised; skipping');
    return;
  }
  let failures = 0;
  for (const model of models) {
    try {
      await warmModel(model, apiKey);
    } catch (err) {
      failures += 1;
      console.warn(`[llm-warmup] failed to warm ${model}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (failures === models.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`[llm-warmup] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
