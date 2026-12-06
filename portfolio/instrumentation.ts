// Next.js startup hook: pre-warm the local Pocket TTS Python worker on boot
// so container restarts and deploys never leave the first visitor waiting on
// PyTorch + model + voice-state initialization. Zero recurring polling.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.TTS_NODE_MODE !== 'local') return;

  try {
    const { warmLocalTts } = await import('@/lib/localTts.server');
    void warmLocalTts().catch((error: unknown) => {
      console.warn('[local-tts] background boot warmup failed', error);
    });
  } catch (error) {
    console.warn('[local-tts] failed to schedule boot warmup', error);
  }
}
