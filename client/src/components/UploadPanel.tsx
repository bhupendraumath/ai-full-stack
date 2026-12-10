import { useRef, useState } from 'react';
import { ACCEPTED_EXTENSIONS, UPLOAD_LIMITS } from '../../../shared/constants';
import type { UploadRejection, UploadResponse } from '../../../shared/types';
import { api, describeError } from '../api/client';
import { formatBytes } from '../utils/format';
import { Alert, Spinner } from './common';

interface Props {
  onUploaded: (response: UploadResponse) => void;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

/** Client-side pre-checks for fast feedback; the server re-validates everything. */
function precheck(files: File[]): { accepted: File[]; rejected: UploadRejection[] } {
  const accepted: File[] = [];
  const rejected: UploadRejection[] = [];
  for (const file of files) {
    if (!ACCEPTED_EXTENSIONS.includes(extensionOf(file.name))) {
      rejected.push({ fileName: file.name, code: 'UNSUPPORTED_TYPE', message: `Unsupported type. Accepted: ${ACCEPTED_EXTENSIONS.join(', ')}` });
    } else if (file.size === 0) {
      rejected.push({ fileName: file.name, code: 'EMPTY_FILE', message: 'The file is empty.' });
    } else if (file.size > UPLOAD_LIMITS.maxFileSizeBytes) {
      rejected.push({ fileName: file.name, code: 'FILE_TOO_LARGE', message: `Larger than ${formatBytes(UPLOAD_LIMITS.maxFileSizeBytes)}.` });
    } else {
      accepted.push(file);
    }
  }
  return { accepted, rejected };
}

export function UploadPanel({ onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rejections, setRejections] = useState<UploadRejection[]>([]);
  const [failures, setFailures] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setError(null);
    setFailures([]);
    const files = Array.from(list);
    if (files.length > UPLOAD_LIMITS.maxFilesPerUpload) {
      setError(`Upload at most ${UPLOAD_LIMITS.maxFilesPerUpload} files at a time.`);
      return;
    }
    const { accepted, rejected } = precheck(files);
    setRejections(rejected);
    if (accepted.length === 0) return;

    setBusy(true);
    try {
      const response = await api.uploadDocuments(accepted);
      setRejections([...rejected, ...response.rejected]);
      setFailures(response.documents.filter((d) => d.status === 'failed').map((d) => `${d.originalName}: ${d.error ?? 'could not be read'}`));
      onUploaded(response);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="panel">
      <h2 className="panel-title">1. Upload documents</h2>
      <div
        className={`dropzone${dragging ? ' dropzone-active' : ''}${busy ? ' dropzone-busy' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy) void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !busy) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="Upload documents"
        aria-busy={busy}
      >
        {busy ? (
          <Spinner label="Uploading and extracting text…" />
        ) : (
          <>
            <strong>Drop files here or click to browse</strong>
            <span className="muted">
              PDF, TXT, MD, CSV, DOCX, PNG/JPG (OCR) · up to {UPLOAD_LIMITS.maxFilesPerUpload} files, {formatBytes(UPLOAD_LIMITS.maxFileSizeBytes)} each
            </span>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept={ACCEPTED_EXTENSIONS.join(',')}
          onChange={(e) => void handleFiles(e.target.files)}
        />
      </div>

      {error && (
        <Alert kind="error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}
      {rejections.length > 0 && (
        <Alert kind="warning" onDismiss={() => setRejections([])}>
          <strong>Not accepted:</strong>
          <ul>
            {rejections.map((r, i) => (
              <li key={`${r.fileName}-${i}`}>
                <span className="mono">{r.fileName}</span>: {r.message}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {failures.length > 0 && (
        <Alert kind="warning" onDismiss={() => setFailures([])}>
          <strong>Stored but unreadable:</strong>
          <ul>
            {failures.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  );
}
