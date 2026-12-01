import { describe, expect, it } from 'vitest';

import {
  CHAT_MODELS,
  DEFAULT_CHAT_MODEL_ID,
  SELECTABLE_CHAT_MODELS,
  getChatModel,
  isChatModelId,
  isLocalChatModelId,
  isSelectableChatModelId,
} from '@/lib/chatModels';
import { readChatModelPref } from '@/lib/chatModelPref';

describe('chat model catalog', () => {
  it('uses Qwen as the recommended default and allowlists every supported upstream model', () => {
    expect(DEFAULT_CHAT_MODEL_ID).toBe('qwen-3.8-27b');
    expect(getChatModel(DEFAULT_CHAT_MODEL_ID)).toMatchObject({
      provider: 'groq',
      upstreamModel: 'qwen/qwen3.8-27b',
      supportsImages: true,
      isRecommended: true,
    });
    expect(CHAT_MODELS).toHaveLength(7);
    expect(CHAT_MODELS.map((model) => model.upstreamModel)).toEqual([
      'qwen/qwen3.8-27b',
      'minimaxai/minimax-m3.1-flash',
      'deepseek-ai/deepseek-v4.1-flash',
      'nvidia/nemotron-3.5-super-vl-120b-a12b',
      'Qwen3.5-4B',
      'LFM3-1.7B',
      'LFM3-Omni-2B',
    ]);
    expect(getChatModel('lfm3-1.7b-local')).toEqual({
      id: 'lfm3-1.7b-local',
      provider: 'local',
      group: 'Local agent',
      upstreamModel: 'LFM3-1.7B',
      label: 'LFM3 1.7B',
      quality: 'Local agent',
      supportsImages: false,
      capabilities: ['fast'],
    });
    expect(getChatModel('lfm3-omni-local')).toEqual({
      id: 'lfm3-omni-local',
      provider: 'local',
      group: 'Local agent',
      upstreamModel: 'LFM3-Omni-2B',
      label: 'LFM3 Omni 2B',
      quality: 'Local vision',
      supportsImages: true,
      imageInputOrder: 'image-first',
      imageMaxPixels: 262_144,
      capabilities: ['image', 'slow'],
    });
  });

  it('identifies the local agent models', () => {
    expect(CHAT_MODELS.filter((model) => isLocalChatModelId(model.id)).map((model) => model.id)).toEqual([
      'qwen-3.5-4b-local',
      'lfm3-1.7b-local',
      'lfm3-omni-local',
    ]);
    expect(isLocalChatModelId('qwen-3.8-27b')).toBe(false);
  });

  it('rejects unknown client model identifiers and falls back to the default pref', () => {
    expect(isChatModelId('llama-3.1-8b-instant')).toBe(false);
    expect(isChatModelId('diffusiongemma-26b')).toBe(false);
    expect(isChatModelId('on-device')).toBe(false);
    expect(isSelectableChatModelId('on-device')).toBe(false);
    expect(SELECTABLE_CHAT_MODELS).toEqual(CHAT_MODELS);
    expect(readChatModelPref('on-device')).toBe(DEFAULT_CHAT_MODEL_ID);
    expect(isChatModelId('qwen-3.8-27b')).toBe(true);
    expect(isChatModelId('lfm3-1.7b-local')).toBe(true);
    expect(isChatModelId('qwen-3.5-4b-local')).toBe(true);
  });

  it('declares picker capabilities explicitly for every model', () => {
    expect(Object.fromEntries(CHAT_MODELS.map((model) => [model.id, model.capabilities]))).toEqual({
      'qwen-3.8-27b': ['fast', 'image'],
      'minimax-m3.1-flash': ['image'],
      'deepseek-v4.1-flash': ['fast', 'image'],
      'nemotron-3.5-super-vl-120b-a12b': ['reasoning', 'image', 'slow'],
      'qwen-3.5-4b-local': ['fast'],
      'lfm3-1.7b-local': ['fast'],
      'lfm3-omni-local': ['image', 'slow'],
    });
  });

  it('advertises images only for documented vision models with an explicit payload order', () => {
    expect(CHAT_MODELS.filter((model) => model.supportsImages).map((model) => model.id)).toEqual([
      'qwen-3.8-27b',
      'minimax-m3.1-flash',
      'deepseek-v4.1-flash',
      'nemotron-3.5-super-vl-120b-a12b',
      'lfm3-omni-local',
    ]);
    expect(Object.fromEntries(CHAT_MODELS.map((model) => [
      model.id,
      'imageInputOrder' in model ? model.imageInputOrder : null,
    ]))).toEqual({
      'qwen-3.8-27b': 'text-first',
      'minimax-m3.1-flash': 'text-first',
      'deepseek-v4.1-flash': 'text-first',
      'nemotron-3.5-super-vl-120b-a12b': 'text-first',
      'qwen-3.5-4b-local': null,
      'lfm3-1.7b-local': null,
      'lfm3-omni-local': 'image-first',
    });
    for (const model of CHAT_MODELS) {
      expect(model.capabilities.some((capability) => capability === 'image')).toBe(model.supportsImages);
    }
  });
});