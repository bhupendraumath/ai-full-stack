import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import {
  buildExtractionUserPrompt,
  buildSynthesisUserPrompt,
  EXTRACTION_SYSTEM_PROMPT,
  SYNTHESIS_SYSTEM_PROMPT,
} from '../prompts.js';
import {
  RawDocumentExtractionSchema,
  RawSynthesisSchema,
  type RawDocumentExtraction,
  type RawSynthesis,
} from '../schemas.js';
import { ProviderError, type AnalysisProvider, type ExtractionRequest, type SynthesisRequest } from './types.js';

export interface AnthropicProviderOptions {
  apiKey?: string | undefined;
  model: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  timeoutMs: number;
  serverSideFallback: boolean;
}

/** Non-streaming request ceiling; keeps responses well inside SDK HTTP timeouts. */
const MAX_OUTPUT_TOKENS = 16_000;

/**
 * Claude-backed provider. Uses structured outputs (constrained JSON matching
 * our Zod schemas) so responses are machine-validated, and opts into the
 * API's server-side fallback so a safety-classifier decline on one model is
 * retried on another instead of failing the analysis.
 */
export class AnthropicProvider implements AnalysisProvider {
  readonly name = 'anthropic';
  readonly model: string;
  private readonly client: Anthropic;

  constructor(private readonly options: AnthropicProviderOptions) {
    this.model = options.model;
    // With no key, the SDK resolves ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile.
    this.client = new Anthropic({
      ...(options.apiKey ? { apiKey: options.apiKey } : {}),
      timeout: options.timeoutMs,
      maxRetries: 2,
    });
  }

  extractDocument(request: ExtractionRequest): Promise<RawDocumentExtraction> {
    return this.call(
      EXTRACTION_SYSTEM_PROMPT,
      buildExtractionUserPrompt(request.instruction, request.document),
      RawDocumentExtractionSchema,
    );
  }

  synthesize(request: SynthesisRequest): Promise<RawSynthesis> {
    return this.call(SYNTHESIS_SYSTEM_PROMPT, buildSynthesisUserPrompt(request), RawSynthesisSchema);
  }

  private async call<S extends z.ZodType>(system: string, user: string, schema: S): Promise<z.infer<S>> {
    let response;
    try {
      response = await this.client.beta.messages.parse({
        model: this.options.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { effort: this.options.effort, format: betaZodOutputFormat(schema) },
        ...(this.options.serverSideFallback
          ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
          : {}),
      });
    } catch (error) {
      throw toProviderError(error);
    }

    if (response.stop_reason === 'refusal') {
      throw new ProviderError('The AI provider declined to analyse this content.');
    }
    if (response.stop_reason === 'max_tokens') {
      throw new ProviderError('The AI response was too long and was cut off. Try fewer or smaller documents.');
    }
    if (response.parsed_output === null || response.parsed_output === undefined) {
      throw new ProviderError('The AI provider returned output that did not match the expected structure.');
    }
    // Defence in depth: re-validate even though decoding was schema-constrained.
    const validated = schema.safeParse(response.parsed_output);
    if (!validated.success) {
      throw new ProviderError('The AI provider returned output that did not match the expected structure.');
    }
    return validated.data as z.infer<S>;
  }
}

function toProviderError(error: unknown): ProviderError {
  if (error instanceof Anthropic.AuthenticationError) {
    return new ProviderError('AI provider authentication failed. Check ANTHROPIC_API_KEY.');
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return new ProviderError('The AI provider account does not have access to the configured model.');
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new ProviderError('The AI provider rate limit was reached. Please retry shortly.');
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new ProviderError(`The AI provider rejected the request: ${error.message}`);
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new ProviderError('The AI provider timed out. Try fewer or smaller documents.');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new ProviderError('Could not reach the AI provider. Check network connectivity.');
  }
  if (error instanceof Anthropic.APIError) {
    return new ProviderError(`The AI provider returned an error (status ${error.status ?? 'unknown'}).`);
  }
  return new ProviderError('The AI provider call failed unexpectedly.');
}
