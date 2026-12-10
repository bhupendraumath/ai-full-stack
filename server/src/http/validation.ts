import { z } from 'zod';
import { ANALYSIS_LIMITS } from '../../../shared/constants.js';
import { AppError } from './errors.js';

export const IdParamSchema = z.object({ id: z.uuid({ message: 'must be a valid id' }) });

export const CreateAnalysisSchema = z.object({
  instruction: z
    .string({ message: 'instruction is required' })
    .trim()
    .min(ANALYSIS_LIMITS.minInstructionLength, `instruction must be at least ${ANALYSIS_LIMITS.minInstructionLength} characters`)
    .max(ANALYSIS_LIMITS.maxInstructionLength, `instruction must be at most ${ANALYSIS_LIMITS.maxInstructionLength} characters`),
  documentIds: z
    .array(z.uuid({ message: 'each document id must be a valid id' }))
    .min(1, 'select at least one document')
    .max(ANALYSIS_LIMITS.maxDocumentsPerAnalysis, `select at most ${ANALYSIS_LIMITS.maxDocumentsPerAnalysis} documents`),
});

export function parseIdParam(params: unknown): string {
  const parsed = IdParamSchema.safeParse(params);
  if (!parsed.success) throw AppError.badRequest('Invalid id.');
  return parsed.data.id;
}
