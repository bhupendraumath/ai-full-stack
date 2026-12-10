import { Router } from 'express';
import type { AnalysisService } from '../../analysis/analysisService.js';
import { AppError } from '../errors.js';
import { CreateAnalysisSchema, parseIdParam } from '../validation.js';

export function createAnalysisRouter(service: AnalysisService): Router {
  const router = Router();

  /** Starts an analysis and returns 202 immediately; poll GET /:id for the result. */
  router.post('/', (req, res) => {
    const body = CreateAnalysisSchema.parse(req.body);
    const { record } = service.start(body);
    res.status(202).location(`/api/analyses/${record.id}`).json({ analysis: record });
  });

  router.get('/', (_req, res) => {
    res.json({ analyses: service.list() });
  });

  router.get('/:id', (req, res) => {
    const id = parseIdParam(req.params);
    const analysis = service.get(id);
    if (!analysis) throw AppError.notFound('Analysis not found.');
    res.json({ analysis });
  });

  return router;
}
