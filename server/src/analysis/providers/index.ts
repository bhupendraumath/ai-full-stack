import type { AppConfig } from '../../config/env.js';
import { AnthropicProvider } from './anthropicProvider.js';
import { MockProvider } from './mockProvider.js';
import type { AnalysisProvider } from './types.js';

export function createProvider(config: AppConfig): AnalysisProvider {
  if (config.resolvedProvider === 'anthropic') {
    return new AnthropicProvider({
      apiKey: config.ANTHROPIC_API_KEY?.trim() || undefined,
      model: config.ANTHROPIC_MODEL,
      effort: config.ANTHROPIC_EFFORT,
      timeoutMs: config.ANTHROPIC_TIMEOUT_MS,
      serverSideFallback: config.ANTHROPIC_SERVER_FALLBACK,
    });
  }
  return new MockProvider();
}
