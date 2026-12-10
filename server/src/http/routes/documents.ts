import { Router } from 'express';
import multer from 'multer';
import type { DocumentDetail, DocumentSummary, UploadResponse } from '../../../../shared/types.js';
import type { DocumentRepository } from '../../db/documentRepository.js';
import type { DocumentService } from '../../documents/documentService.js';
import { AppError } from '../errors.js';
import { parseIdParam } from '../validation.js';

export interface DocumentRouterDeps {
  service: DocumentService;
  repository: DocumentRepository;
  maxFileSizeBytes: number;
  maxFilesPerUpload: number;
}

export function createDocumentRouter(deps: DocumentRouterDeps): Router {
  const router = Router();

  // Files are held in memory only (bounded by size/count limits) and never
  // written to disk, so there is no path traversal or stale-file risk.
  const upload = multer({
    storage: multer.memoryStorage(),
    defParamCharset: 'utf8',
    limits: {
      fileSize: deps.maxFileSizeBytes,
      files: deps.maxFilesPerUpload,
      fields: 5,
      parts: deps.maxFilesPerUpload + 5,
      fieldSize: 1024,
    },
  });

  router.post('/', upload.array('files', deps.maxFilesPerUpload), async (req, res) => {
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) throw AppError.badRequest('No files were uploaded. Send them in the "files" field.');

    const result: UploadResponse = await deps.service.ingest(
      files.map((f) => ({ originalName: f.originalname, buffer: f.buffer, declaredMimeType: f.mimetype })),
    );
    // 201 if anything was stored, 422 if every file was rejected.
    res.status(result.documents.length > 0 ? 201 : 422).json(result);
  });

  router.get('/', (_req, res) => {
    const documents: DocumentSummary[] = deps.repository.list();
    res.json({ documents });
  });

  router.get('/:id', (req, res) => {
    const id = parseIdParam(req.params);
    const document: DocumentDetail | null = deps.repository.findDetail(id);
    if (!document) throw AppError.notFound('Document not found.');
    res.json({ document });
  });

  router.delete('/:id', (req, res) => {
    const id = parseIdParam(req.params);
    if (!deps.repository.delete(id)) throw AppError.notFound('Document not found.');
    res.status(204).end();
  });

  return router;
}
