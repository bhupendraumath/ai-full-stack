import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import type { ApiErrorBody } from '../../../../shared/types.js';
import type { Logger } from '../../utils/logger.js';
import { AppError, errorMessage } from '../errors.js';

function send(res: Parameters<RequestHandler>[1], status: number, body: ApiErrorBody): void {
  res.status(status).json(body);
}

const MULTER_MESSAGES: Record<string, [number, string, string]> = {
  LIMIT_FILE_SIZE: [413, 'FILE_TOO_LARGE', 'One of the files exceeds the maximum allowed size.'],
  LIMIT_FILE_COUNT: [400, 'TOO_MANY_FILES', 'Too many files in one upload.'],
  LIMIT_UNEXPECTED_FILE: [400, 'UNEXPECTED_FIELD', 'Files must be sent in the "files" field.'],
  LIMIT_PART_COUNT: [400, 'TOO_MANY_PARTS', 'The upload contains too many parts.'],
  LIMIT_FIELD_COUNT: [400, 'TOO_MANY_FIELDS', 'The upload contains too many fields.'],
};

export const notFoundHandler: RequestHandler = (req, res) => {
  send(res, 404, { error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.path} not found.` } });
};

/**
 * Central error handler: maps known errors to stable codes and never exposes
 * stack traces or internal messages to clients.
 */
export function createErrorHandler(logger: Logger, exposeInternal: boolean): ErrorRequestHandler {
  return (err: unknown, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof AppError) {
      send(res, err.status, { error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) } });
      return;
    }
    if (err instanceof ZodError) {
      send(res, 400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
      return;
    }
    if (err instanceof multer.MulterError) {
      const [status, code, message] = MULTER_MESSAGES[err.code] ?? [400, 'UPLOAD_ERROR', 'The upload could not be processed.'];
      send(res, status, { error: { code, message } });
      return;
    }
    // body-parser and other http-errors style errors (e.g. malformed JSON, payload too large).
    if (typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number' && err.status >= 400 && err.status < 500) {
      const type = 'type' in err && typeof err.type === 'string' ? err.type : '';
      const message =
        type === 'entity.parse.failed' ? 'Request body is not valid JSON.' :
        type === 'entity.too.large' ? 'Request body is too large.' : 'The request could not be processed.';
      send(res, err.status, { error: { code: 'BAD_REQUEST', message } });
      return;
    }

    logger.error('Unhandled error', { method: req.method, path: req.path, error: errorMessage(err) });
    send(res, 500, {
      error: { code: 'INTERNAL_ERROR', message: exposeInternal ? errorMessage(err) : 'An unexpected error occurred.' },
    });
  };
}
