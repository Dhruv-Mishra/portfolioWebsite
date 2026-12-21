import { createGeminiLiveCaller } from '@/lib/geminiLiveAdapter';
import { VOICE_LIVE_CONFIG } from '@/lib/voiceAgentConfig';
import type { VoiceSessionHandle } from '@/lib/voiceAgentProtocol';

async function smoke() {
  const origin = new URL(process.argv[2]).origin;
  const start = performance.now();
  const response = await fetch(`${origin}/api/voice/session`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ snapshot: { route: '/projects', openProject: 'invoke' } }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Voice session HTTP ${response.status}`);
  const session: VoiceSessionHandle = await response.json();
  const caller = createGeminiLiveCaller();
  const turns = [['Play the preview.', 'play'], ['Pause it.', 'pause'], ['Resume.', 'play']];
  const deadline = AbortSignal.timeout(45_000);
  let turn = -1;
  let called = false;
  let firstAudio = 0;
  let sent = performance.now();
  const elapsed = (since: number) => Math.round(performance.now() - since);
  console.log(VOICE_LIVE_CONFIG.model, 'mint ms:', elapsed(start));
  try {
    await new Promise<void>((resolve, reject) => {
      deadline.addEventListener('abort', () => reject(new Error(`Timeout at turn ${turn}`)), { once: true });
      caller.on('error', message => reject(new Error(message)));
      caller.on('health', () => reject(new Error('Connection dropped')));
      caller.on('audio', () => {
        if (!firstAudio) firstAudio = elapsed(start);
      });
      caller.on('toolCall', call => {
        if (called || call.name !== 'control_project_video' || call.args.action !== turns[turn]?.[1]) {
          reject(new Error(`Unexpected ${call.name} at turn ${turn}`));
          return;
        }
        called = true;
        const action = call.args.action;
        console.log(action, 'ms:', elapsed(sent));
        caller.sendToolResult(call.id, {
          ok: true, spokenText: '', data: { action, slug: 'invoke', paused: action === 'pause', muted: true },
        }, call.name);
      });
      caller.on('turnComplete', () => {
        if (turn < 0) {
          if (!firstAudio) return reject(new Error('No welcome audio'));
          console.log('first audio ms:', firstAudio, 'intro ms:', elapsed(start));
        } else if (!called) return reject(new Error(`Missing ${turns[turn][1]} command`));
        if (++turn === turns.length) return resolve();
        called = false;
        sent = performance.now();
        caller.sendText(turns[turn][0]);
      });
      void caller.connect(session).catch(reject);
    });
  } finally {
    caller.close();
  }
}

void smoke().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
