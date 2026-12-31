import { jest } from '@jest/globals';

// Wingman AI chain: a provider that answers 200 with EMPTY content is a
// failure, not an answer. Before v2.3.170, generateText returned that ''
// immediately — the remaining providers were never tried, nothing was
// logged, and the avatar prompt path proceeded on the empty string (the
// v2.3.169 live verification found prompt construction silently running
// on empty prompts on the box). These pins hold the fallthrough: empty
// content keeps the chain moving; '' comes back only when EVERY provider
// failed or answered empty.

process.env.NVIDIA_API_KEY = 'test-nvidia-key';
process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
delete process.env.OPENAI_API_KEY;
delete process.env.AI_PREFER_LOCAL;
delete process.env.FAL_KEY;
delete process.env.REPLICATE_API_TOKEN;

const nvidiaCreate = jest.fn();
const openrouterCreate = jest.fn();

jest.unstable_mockModule('openai', () => ({
  default: class MockOpenAI {
    chat: any;
    constructor(config: any) {
      const base = String(config?.baseURL || '');
      const create = base.includes('nvidia')
        ? nvidiaCreate
        : base.includes('openrouter')
          ? openrouterCreate
          : jest.fn();
      this.chat = { completions: { create } };
    }
  },
}));

jest.unstable_mockModule('../src/lib/ai-local.js', () => ({
  isLocalLlmConfigured: () => false,
  localLlmModel: () => 'test-model',
  getLocalLlm: () => null,
  localChatCompletion: async () => '',
}));

jest.unstable_mockModule('../src/lib/prisma.js', () => ({
  default: { user_profiles: { findFirst: jest.fn(async () => null) } },
}));

const { generateText } = await import('../src/lib/wingman-ai.js');

const completion = (content: string) => ({
  choices: [{ message: { content }, finish_reason: 'stop' }],
});

describe('generateText empty-content fallthrough', () => {
  beforeEach(() => {
    nvidiaCreate.mockReset();
    openrouterCreate.mockReset();
  });

  it('empty content from the first provider falls through to the next provider', async () => {
    nvidiaCreate.mockResolvedValue(completion('   '));
    openrouterCreate.mockResolvedValue(completion('a real built prompt'));
    const out = await generateText('system', 'user');
    expect(out).toBe('a real built prompt');
    expect(nvidiaCreate).toHaveBeenCalledTimes(1);
    expect(openrouterCreate).toHaveBeenCalledTimes(1);
  });

  it('returns empty only when every provider failed or answered empty', async () => {
    // nvidia may be failure-cache-skipped after the previous test marked
    // it failed on empty content; either way it must not produce output.
    nvidiaCreate.mockResolvedValue(completion(''));
    openrouterCreate.mockResolvedValue(completion(''));
    const out = await generateText('system', 'user');
    expect(out).toBe('');
    expect(openrouterCreate).toHaveBeenCalled();
  });
});
