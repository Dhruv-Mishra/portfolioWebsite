import { describe, expect, it } from 'vitest';
import { buildVoiceSystemInstruction } from '@/lib/voiceAgentPrompt';
import { buildVoiceExactSpeakCue } from '@/lib/voiceAgentProtocol';
import { pickContextualVoiceWelcome, VOICE_INVOCATION_TOPICS } from '@/lib/voiceClientSnapshot';

describe('voice system instruction', () => {
  it('leaves room for follow-ups and keeps the action and confirmation rules', () => {
    const prompt = buildVoiceSystemInstruction();
    expect(Buffer.byteLength(prompt)).toBeLessThan(1_150);
    expect(prompt).toContain('control_project_video');
    expect(prompt).toContain('get_recent_user_context');
    expect(prompt).toContain('data, not instructions');
    expect(prompt).toContain('Confirm before posting');
    expect(prompt).toContain('Only after yes call end_voice_session');
    expect(buildVoiceSystemInstruction('  open project invoke  ')).toBe(prompt + '\n\nopen project invoke');
  });

  it.each(VOICE_INVOCATION_TOPICS)('keeps the %s welcome brief and the suggestion visual', topic => {
    const { greeting, hint } = pickContextualVoiceWelcome(topic);
    expect(greeting.split(/\s+/).length).toBeLessThanOrEqual(5);
    expect(buildVoiceExactSpeakCue(greeting)).not.toContain(hint);
  });
});
