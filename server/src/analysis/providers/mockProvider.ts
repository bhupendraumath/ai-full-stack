import { extractFactsHeuristically } from '../heuristics/extractFacts.js';
import { synthesizeHeuristically } from '../heuristics/synthesize.js';
import { RawDocumentExtractionSchema, RawSynthesisSchema, type RawDocumentExtraction, type RawSynthesis } from '../schemas.js';
import type { AnalysisProvider, ExtractionRequest, SynthesisRequest } from './types.js';

/**
 * Offline provider used when no LLM is configured (and in tests). It honours
 * the exact same contract as the LLM provider, including schema validation,
 * so the application is fully functional and deterministic without an API key.
 */
export class MockProvider implements AnalysisProvider {
  readonly name = 'mock';
  readonly model = 'heuristic-v1';

  async extractDocument(request: ExtractionRequest): Promise<RawDocumentExtraction> {
    return RawDocumentExtractionSchema.parse(extractFactsHeuristically(request));
  }

  async synthesize(request: SynthesisRequest): Promise<RawSynthesis> {
    return RawSynthesisSchema.parse(synthesizeHeuristically(request));
  }
}
