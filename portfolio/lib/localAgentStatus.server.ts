import 'server-only';

const LOCAL_MODEL_FALLBACK_NAME = 'Local model';
const CACHE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 3_000;
const MAX_BASE_URL_LENGTH = 2_048;
const MAX_API_KEY_LENGTH = 1_024;
const MAX_MODEL_NAME_LENGTH = 128;

export interface LocalAgentStatus {
  healthy: boolean;
  modelName: string;
  /** Model ids the gateway currently serves; the first one is `modelName`. */
  models: string[];
}

export interface LocalAgentUrls {
  providerBaseUrl: string;
  healthUrl: string;
  modelsUrl: string;
}

interface CachedStatus {
  expiresAt: number;
  value: LocalAgentStatus;
}

let cachedStatus: CachedStatus | null = null;
let pendingStatus: Promise<LocalAgentStatus> | null = null;
let lastForcedProbeAt = 0;

const unavailableStatus = (): LocalAgentStatus => ({
  healthy: false,
  modelName: LOCAL_MODEL_FALLBACK_NAME,
  models: [],
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getAdvertisedModelNames(payload: unknown): string[] {
  if (!isRecord(payload) || !Array.isArray(payload.data)) return [];

  return payload.data.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.id !== 'string') return [];
    const modelName = entry.id.trim();
    return modelName.length > 0
      && modelName.length <= MAX_MODEL_NAME_LENGTH
      && /^[\x20-\x7E]+$/.test(modelName)
      ? [modelName]
      : [];
  });
}

export function deriveLocalAgentUrls(baseUrlValue: string): LocalAgentUrls {
  if (baseUrlValue.length === 0 || baseUrlValue.length > MAX_BASE_URL_LENGTH) {
    throw new TypeError('Invalid local agent base URL');
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(baseUrlValue);
  } catch {
    throw new TypeError('Invalid local agent base URL');
  }

  if (
    (baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:')
    || baseUrl.username.length > 0
    || baseUrl.password.length > 0
  ) {
    throw new TypeError('Invalid local agent base URL');
  }

  const pathSegments = baseUrl.pathname.split('/').filter(Boolean);
  if (pathSegments.at(-1)?.toLowerCase() === 'v1') pathSegments.pop();

  baseUrl.pathname = pathSegments.length === 0 ? '/' : `/${pathSegments.join('/')}/`;
  baseUrl.search = '';
  baseUrl.hash = '';

  const providerUrl = new URL(baseUrl);
  providerUrl.pathname = `${baseUrl.pathname}v1`;

  const healthUrl = new URL(baseUrl);
  healthUrl.pathname = `${baseUrl.pathname}health`;

  const modelsUrl = new URL(providerUrl);
  modelsUrl.pathname = `${providerUrl.pathname}/models`;

  return {
    providerBaseUrl: providerUrl.toString(),
    healthUrl: healthUrl.toString(),
    modelsUrl: modelsUrl.toString(),
  };
}

async function checkLocalAgentStatus(): Promise<LocalAgentStatus> {
  const baseUrlValue = process.env.LOCAL_AGENT_BASE_URL?.trim();
  const apiKey = process.env.LOCAL_AGENT_API_KEY?.trim();
  if (!baseUrlValue || !apiKey || apiKey.length > MAX_API_KEY_LENGTH) return unavailableStatus();

  let urls: LocalAgentUrls;
  try {
    urls = deriveLocalAgentUrls(baseUrlValue);
  } catch {
    return unavailableStatus();
  }

  try {
    const healthRequest = fetch(urls.healthUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).then((response) => {
      if (!response.ok) throw new Error('Local agent health check failed');
    });

    const modelsRequest = fetch(urls.modelsUrl, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).then((response) => {
      if (!response.ok) throw new Error('Local agent discovery failed');
      return response;
    });

    const [, modelsResponse] = await Promise.all([healthRequest, modelsRequest]);
    const models = getAdvertisedModelNames(await modelsResponse.json());
    return models.length > 0 ? { healthy: true, modelName: models[0], models } : unavailableStatus();
  } catch {
    return unavailableStatus();
  }
}

export async function getLocalAgentStatus(
  options?: { force?: boolean; forceCooldownMs?: number },
): Promise<LocalAgentStatus> {
  const now = Date.now();
  const withinForceCooldown = Boolean(
    options?.force
    && options.forceCooldownMs
    && lastForcedProbeAt > 0
    && now - lastForcedProbeAt < options.forceCooldownMs,
  );
  if ((!options?.force || withinForceCooldown) && cachedStatus && cachedStatus.expiresAt > now) {
    return cachedStatus.value;
  }
  if (pendingStatus) return pendingStatus;

  if (options?.force) {
    lastForcedProbeAt = now;
  }

  const statusRequest = checkLocalAgentStatus().then((value) => {
    cachedStatus = { value, expiresAt: Date.now() + CACHE_TTL_MS };
    return value;
  });
  pendingStatus = statusRequest;

  try {
    return await statusRequest;
  } finally {
    if (pendingStatus === statusRequest) pendingStatus = null;
  }
}

export function getKnownLocalAgentStatus(): LocalAgentStatus | null {
  if (!cachedStatus || cachedStatus.expiresAt <= Date.now()) return null;
  return cachedStatus.value;
}

export function __resetLocalAgentStatusCacheForTest(): void {
  cachedStatus = null;
  pendingStatus = null;
  lastForcedProbeAt = 0;
}