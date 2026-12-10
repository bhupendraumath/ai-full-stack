import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Worker } from 'tesseract.js';
import { withTimeout } from '../../utils/concurrency.js';
import { ExtractionError, type ExtractionInput, type ExtractionOutput, type Extractor } from './types.js';

export interface OcrOptions {
  enabled: boolean;
  language: string;
  timeoutMs: number;
  cachePath: string;
}

/**
 * OCR for PNG/JPEG via tesseract.js (WASM, no native deps). One worker is
 * created lazily and reused; OCR jobs are serialised through it, which keeps
 * memory bounded. Language data is downloaded on first use.
 */
export function createImageOcrExtractor(options: OcrOptions): Extractor & { shutdown(): Promise<void> } {
  let workerPromise: Promise<Worker> | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const getWorker = (): Promise<Worker> => {
    if (!workerPromise) {
      workerPromise = import('tesseract.js')
        .then(({ createWorker }) => {
          const cachePath = resolve(options.cachePath);
          mkdirSync(cachePath, { recursive: true });
          return createWorker(options.language, undefined, { cachePath });
        })
        .catch((error: unknown) => {
          workerPromise = null; // allow a retry on the next request
          throw error;
        });
    }
    return workerPromise;
  };

  return {
    formats: ['image'],
    async extract(input: ExtractionInput): Promise<ExtractionOutput> {
      if (!options.enabled) {
        throw new ExtractionError('Image OCR is disabled on this server (set OCR_ENABLED=true).');
      }
      const job = queue.then(async () => {
        const worker = await getWorker();
        const { data } = await worker.recognize(input.buffer);
        return data;
      });
      queue = job.catch(() => undefined);

      let data: Awaited<typeof job>;
      try {
        data = await withTimeout(job, options.timeoutMs, 'OCR timed out');
      } catch (error) {
        const reason = error instanceof Error && error.message === 'OCR timed out' ? 'OCR timed out' : 'OCR engine unavailable';
        throw new ExtractionError(`Image text could not be read (${reason}).`);
      }

      const text = data.text ?? '';
      if (text.trim().length < 3) {
        throw new ExtractionError('No readable text was found in the image.');
      }
      const warnings: string[] = ['Text was obtained by OCR and may contain recognition errors.'];
      if (typeof data.confidence === 'number' && data.confidence < 60) {
        warnings.push(`Low OCR confidence (${Math.round(data.confidence)}%). Verify values against the original.`);
      }
      return { pages: [{ page: 1, text }], pageCount: 1, warnings };
    },
    async shutdown(): Promise<void> {
      if (!workerPromise) return;
      const worker = await workerPromise.catch(() => null);
      await worker?.terminate();
      workerPromise = null;
    },
  };
}
