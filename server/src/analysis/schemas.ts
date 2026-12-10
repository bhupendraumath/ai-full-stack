import { z } from 'zod';
import { ASSESSMENTS, FACT_CATEGORIES, SEVERITIES } from '../../../shared/types.js';

/**
 * Schemas for the model's structured output. They are sent to the API as the
 * output format (constrained decoding) AND re-validated on receipt, so
 * downstream code only ever handles well-typed data.
 */

export const RawFactSchema = z.object({
  key: z.string().describe('Short label for the attribute, as worded in the document (e.g. "Licence number").'),
  value: z.string().describe('The value exactly as stated in the document.'),
  category: z.enum(FACT_CATEGORIES),
  chunkRef: z.string().describe('Id of the chunk the fact was taken from, e.g. "C2".'),
  quote: z.string().describe('Verbatim excerpt (max ~300 characters) copied character-for-character from that chunk, containing the value.'),
});

export const RawDocumentExtractionSchema = z.object({
  documentType: z.string().describe('Short description of the document type, e.g. "Trade licence certificate".'),
  summary: z.string().describe('2-3 sentence summary of what this document states. This is interpretation.'),
  facts: z.array(RawFactSchema),
});

export const RawSynthesisSchema = z.object({
  summary: z.object({
    text: z.string().describe('Consolidated summary answering the instruction, 3-8 sentences.'),
    factRefs: z.array(z.string()),
  }),
  comparisonRows: z.array(
    z.object({
      attribute: z.string(),
      factRefs: z.array(z.string()).describe('All facts (from any document) that state this attribute.'),
      assessment: z.enum(ASSESSMENTS),
      note: z.string().describe('One sentence explaining the assessment.'),
    }),
  ),
  discrepancies: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      severity: z.enum(SEVERITIES),
      factRefs: z.array(z.string()).describe('The conflicting facts; normally from two or more documents.'),
    }),
  ),
  missingInformation: z.array(
    z.object({
      item: z.string(),
      description: z.string(),
      missingFromDocumentRefs: z.array(z.string()),
      presentInDocumentRefs: z.array(z.string()),
      factRefs: z.array(z.string()).describe('Facts in other documents showing the information was expected; may be empty.'),
    }),
  ),
  insights: z.array(
    z.object({
      statement: z.string(),
      factRefs: z.array(z.string()),
    }),
  ),
});

export type RawFact = z.infer<typeof RawFactSchema>;
export type RawDocumentExtraction = z.infer<typeof RawDocumentExtractionSchema>;
export type RawSynthesis = z.infer<typeof RawSynthesisSchema>;
