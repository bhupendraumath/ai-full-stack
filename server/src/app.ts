import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cors from 'cors';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { ANALYSIS_LIMITS } from '../../shared/constants.js';
import type { HealthResponse } from '../../shared/types.js';
import { AnalysisService } from './analysis/analysisService.js';
import { createProvider } from './analysis/providers/index.js';
import type { AnalysisProvider } from './analysis/providers/types.js';
import type { AppConfig } from './config/env.js';
import { AnalysisRepository } from './db/analysisRepository.js';
import { openDatabase, type Db } from './db/connection.js';
import { DocumentRepository } from './db/documentRepository.js';
import { DocumentService } from './documents/documentService.js';
import { csvExtractor } from './documents/extractors/csvExtractor.js';
import { docxExtractor } from './documents/extractors/docxExtractor.js';
import { createImageOcrExtractor } from './documents/extractors/imageOcrExtractor.js';
import { pdfExtractor } from './documents/extractors/pdfExtractor.js';
import { ExtractorRegistry } from './documents/extractors/registry.js';
import { textExtractor } from './documents/extractors/textExtractor.js';
import { createErrorHandler, notFoundHandler } from './http/middleware/errorHandler.js';
import { createAnalysisRouter } from './http/routes/analyses.js';
import { createDocumentRouter } from './http/routes/documents.js';
import { createLogger, type Logger } from './utils/logger.js';

const APP_VERSION = '1.0.0';

export interface AppContainer {
  app: Express;
  db: Db;
  logger: Logger;
  analysisService: AnalysisService;
  documentService: DocumentService;
  shutdown(): Promise<void>;
}

export interface AppOverrides {
  provider?: AnalysisProvider;
  logger?: Logger;
}

/** Composition root: wires configuration, persistence, pipeline and HTTP layer. */
export function createAppContainer(config: AppConfig, overrides: AppOverrides = {}): AppContainer {
  const logger = overrides.logger ?? createLogger(config.LOG_LEVEL);
  const db = openDatabase(config.DATABASE_PATH);

  const documentRepository = new DocumentRepository(db);
  const analysisRepository = new AnalysisRepository(db);
  const interrupted = analysisRepository.markInterrupted();
  if (interrupted > 0) logger.warn('Marked interrupted analyses as failed', { count: interrupted });

  const ocr = createImageOcrExtractor({
    enabled: config.OCR_ENABLED,
    language: config.OCR_LANGUAGE,
    timeoutMs: config.OCR_TIMEOUT_MS,
    cachePath: config.OCR_CACHE_PATH,
  });
  const extractors = new ExtractorRegistry([pdfExtractor, textExtractor, csvExtractor, docxExtractor, ocr]);

  const documentService = new DocumentService(
    documentRepository,
    extractors,
    {
      maxFileSizeBytes: config.maxFileSizeBytes,
      maxDocumentChars: config.MAX_DOCUMENT_CHARS,
      chunkSizeChars: config.CHUNK_SIZE_CHARS,
    },
    logger,
  );

  const provider = overrides.provider ?? createProvider(config);
  const analysisService = new AnalysisService(
    documentRepository,
    analysisRepository,
    provider,
    {
      concurrency: config.LLM_CONCURRENCY,
      maxCharsPerRequest: config.LLM_MAX_CHARS_PER_REQUEST,
      maxDocumentsPerAnalysis: ANALYSIS_LIMITS.maxDocumentsPerAnalysis,
    },
    logger,
  );

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(helmet());
  app.use(
    cors({
      origin: config.CORS_ORIGIN.split(',').map((o) => o.trim()),
      methods: ['GET', 'POST', 'DELETE'],
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  const isTest = config.NODE_ENV === 'test';
  const limiter = (perMinute: number) =>
    rateLimit({
      windowMs: 60_000,
      limit: perMinute,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skip: () => isTest,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' } },
    });

  app.get('/api/health', (_req, res) => {
    const body: HealthResponse = {
      status: 'ok',
      provider: provider.name,
      model: provider.model,
      ocrEnabled: config.OCR_ENABLED,
      version: APP_VERSION,
    };
    res.json(body);
  });

  const uploadLimiter = limiter(config.UPLOAD_RATE_LIMIT_PER_MINUTE);
  app.use(
    '/api/documents',
    (req, res, next) => (req.method === 'POST' ? uploadLimiter(req, res, next) : next()),
    createDocumentRouter({
      service: documentService,
      repository: documentRepository,
      maxFileSizeBytes: config.maxFileSizeBytes,
      maxFilesPerUpload: config.MAX_FILES_PER_UPLOAD,
    }),
  );
  const analysisLimiter = limiter(config.ANALYSIS_RATE_LIMIT_PER_MINUTE);
  app.use(
    '/api/analyses',
    (req, res, next) => (req.method === 'POST' ? analysisLimiter(req, res, next) : next()),
    createAnalysisRouter(analysisService),
  );
  app.use('/api', notFoundHandler);

  // In production the API also serves the built client (single deployable).
  const clientDist = resolve(process.cwd(), '..', 'client', 'dist');
  if (config.NODE_ENV === 'production' && existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get('/{*splat}', (_req, res) => res.sendFile(resolve(clientDist, 'index.html')));
  }

  app.use(createErrorHandler(logger, config.NODE_ENV === 'development'));

  return {
    app,
    db,
    logger,
    analysisService,
    documentService,
    async shutdown() {
      await analysisService.drain();
      await ocr.shutdown();
      db.close();
    },
  };
}
