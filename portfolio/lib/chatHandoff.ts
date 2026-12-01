const CHAT_HANDOFF_STORAGE_KEY = 'dhruv-chat-handoff:v1';
export const CHAT_HANDOFF_MAX_LENGTH = 280;
export const CHAT_HANDOFF_TTL_MS = 30_000;

interface StoredChatHandoff {
  prompt: string;
  expiresAt: number;
}

let memoryHandoff: StoredChatHandoff | null = null;

function sanitizeHandoffPrompt(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, CHAT_HANDOFF_MAX_LENGTH);
}

function clearStorageHandoff(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CHAT_HANDOFF_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

export function queueChatHandoff(prompt: string): boolean {
  const cleaned = sanitizeHandoffPrompt(prompt);
  if (!cleaned) {
    memoryHandoff = null;
    clearStorageHandoff();
    return false;
  }

  const record: StoredChatHandoff = {
    prompt: cleaned,
    expiresAt: Date.now() + CHAT_HANDOFF_TTL_MS,
  };
  memoryHandoff = record;

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(CHAT_HANDOFF_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // In-memory handoff still works for SPA navigation.
    }
  }
  return true;
}

export function consumeChatHandoff(): string | null {
  let candidate = memoryHandoff;
  memoryHandoff = null;

  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(CHAT_HANDOFF_STORAGE_KEY);
      window.sessionStorage.removeItem(CHAT_HANDOFF_STORAGE_KEY);
      if (!candidate && raw) {
        const parsed = JSON.parse(raw) as Partial<StoredChatHandoff>;
        if (typeof parsed.prompt === 'string' && typeof parsed.expiresAt === 'number') {
          candidate = { prompt: parsed.prompt, expiresAt: parsed.expiresAt };
        }
      }
    } catch {
      // Ignore storage errors.
    }
  }

  if (!candidate || candidate.expiresAt <= Date.now()) {
    return null;
  }

  const cleaned = sanitizeHandoffPrompt(candidate.prompt);
  return cleaned || null;
}

export function readChatQueryPrefill(search?: string): string | null {
  const rawSearch = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!rawSearch) return null;
  try {
    const params = new URLSearchParams(rawSearch);
    const q = params.get('q');
    if (!q) return null;
    const cleaned = sanitizeHandoffPrompt(q);
    return cleaned || null;
  } catch {
    return null;
  }
}
