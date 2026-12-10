# Multi-Document Intelligence Workbench

Upload several documents, describe the analysis you need, and get a structured comparison, a list of discrepancies, a missing-information report and key-value extraction. **Every finding links back to the exact document, page, chunk and verbatim quote that supports it.**

- **Frontend:** React 19 + TypeScript (Vite)
- **Backend:** Node.js + Express 5 + TypeScript
- **Database:** SQLite (better-sqlite3)
- **Document processing:** `unpdf` (pdf.js) for PDF, `mammoth` for DOCX, `csv-parse` for CSV, `tesseract.js` OCR for PNG/JPEG, plain text/Markdown
- **AI:** Claude (`claude-opus-5-5`) via the official Anthropic SDK with structured outputs, **or** a deterministic built-in engine that needs no API key

---

## Run with Docker (recommended)

Only Docker is needed; the image has its own Node 22.

```bash
docker compose up --build -d        # build and start -> http://localhost:4000
docker compose --profile test run --rm test   # run the automated test suite in a container
docker compose logs -f app          # follow logs
docker compose down                 # stop (database kept in the "workbench-data" volume)
docker compose down -v              # stop and delete the database
```

To use Claude, put `ANTHROPIC_API_KEY=...` in a `.env` file next to `docker-compose.yml` and run `docker compose up -d` again. The `.env` file is read at runtime and is never copied into the image.

The [Dockerfile](Dockerfile) is multi-stage. It installs dependencies with native build tools, type-checks and builds both apps, and then copies only the production dependencies and compiled output into a slim runtime image. The container runs as a non-root user on a read-only filesystem, with all Linux capabilities dropped, `no-new-privileges`, a memory limit and a health check. SQLite data lives in a named volume.

## Quick start (local Node.js)

**Requirements:** Node.js **22 LTS (≥ 22.12)**. Node 16, 18 and 20 are not supported (the SQLite driver `better-sqlite3@13` needs Node 22).

```bash
npm install                 # installs server + client (npm workspaces)
cp .env.example .env        # optional: every value has a default
npm run dev                 # API on http://127.0.0.1:4000, UI on http://localhost:5173
```

Open <http://localhost:5173>, drag in the files from [`samples/`](samples/), then run one of the example instructions.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start API (tsx watch) and UI (Vite) together |
| `npm test` | Run the server test suite (Vitest + Supertest) |
| `npm run typecheck` | Strict type-check of server, client and shared contract |
| `npm run build` | Compile the server to `server/dist` and the client to `client/dist` |
| `NODE_ENV=production npm start` | Serve the API **and** the built UI from one process on port 4000 |
| `npm run samples:pdf` | Regenerate the synthetic sample PDFs |

### Using Claude instead of the built-in engine

Set `ANTHROPIC_API_KEY` in `.env` (or run `ant auth login` and set `AI_PROVIDER=anthropic`). With `AI_PROVIDER=auto` (the default) the server uses Claude when a key is present and the offline engine otherwise. The engine in use is shown in the page header and in `GET /api/health`.

---

## Architecture

```
client/  React UI ──HTTP/JSON──▶  server/  Express API
   │                                  │
   └──── shared/  (TypeScript API contract + constants, used by both) ◀──┘

Upload pipeline (per file, isolated)            Analysis pipeline (background job, polled)
────────────────────────────────────            ───────────────────────────────────────────
validate  extension allow-list + magic bytes    Stage 1  per-document extraction (parallel, bounded)
          + size + UTF-8 check                           one document per call, large docs split into parts
extract   Extractor registry (pdf/docx/csv/              → facts {key, value, category, chunkRef, quote}
          text/image-OCR) → pages                 verify   quote located verbatim in the cited chunk
normalise NFC, newlines, control chars,                  → ExtractedFact (origin: extracted, SourceRef)
          size budget (truncate + warn)           Stage 2  cross-document synthesis over the FACT SHEET only
chunk     page-bounded chunks with offsets               → rows / discrepancies / missing / insights citing F#
persist   metadata + chunks (no raw file kept)    gate     unknown refs removed, uncited findings dropped,
                                                           documents derived from cited facts
                                                  persist  result snapshot + facts table
```

**Server layout (`server/src`)**

| Path | Responsibility |
| --- | --- |
| `config/env.ts` | Zod-validated configuration; fails fast on bad values |
| `documents/fileValidator.ts` | Allow-list, magic-number sniffing, encoding checks |
| `documents/extractors/*` | One `Extractor` per format behind a registry (adding a format = adding a class) |
| `documents/chunker.ts` | Page-bounded chunking with exact character offsets |
| `documents/documentService.ts` | Ingestion pipeline orchestration |
| `analysis/providers/*` | `AnalysisProvider` interface; `AnthropicProvider` and `MockProvider` |
| `analysis/schemas.ts` | Zod schemas for model output (sent as the structured-output format and re-validated) |
| `analysis/prompts.ts` | Prompts; documents wrapped in tagged, untrusted-data boundaries |
| `analysis/normalization.ts` | Canonical attribute keys and value normalisation (dates, money, names, IDs) |
| `analysis/provenance.ts` | Quote verification and the provenance gate |
| `analysis/analysisService.ts` | Two-stage orchestration, concurrency, partitioning, persistence |
| `db/*` | Schema (`schema.sql`), connection, repositories (prepared statements, transactions) |
| `http/*` | Routes, request validation, central error handling |

### How provenance is preserved

1. Documents are **never merged into one prompt**. Stage 1 analyses each document on its own and the model only sees chunk ids such as `C3`, never database ids.
2. Every fact carries `documentId`, `chunkId`, `page` and a **verbatim quote**. The server re-locates each quote in the stored chunk text (whitespace- and case-insensitive). If the quote is found it is marked `verified`; if not, the fact is kept but flagged ⚠ in the UI.
3. Stage 2 receives only the fact sheet (`F1…Fn`, grouped by `D1…Dn`). Every comparison row, discrepancy and insight must cite fact ids. The server drops unknown ids and discards findings with no valid citation, and it works out which documents support a finding from the cited facts, not from what the model claims.
4. The UI separates **extracted facts** from **AI interpretation**. Comparison-table cells show only extracted values, and the assessment column is interpretation. Badges mark each one, and clicking any value or source chip opens the document viewer with the quote highlighted.

### Data model (`server/src/db/schema.sql`)

`documents` (metadata, hash, status, warnings) → `document_chunks` (page, offsets, text) · `analyses` (instruction, status, stage, provider, result snapshot) → `analysis_documents` (snapshot of names) · `extracted_facts` (one row per fact with its source). The schema is applied automatically on start-up. Deleting a document removes its chunks but keeps past analysis snapshots for auditability.

### API

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/health` | Engine, model, OCR flag |
| `POST` | `/api/documents` | `multipart/form-data`, field `files` (≤10). `201` with `{documents, rejected}`; `422` if every file was rejected |
| `GET` | `/api/documents` · `/api/documents/:id` | List; detail includes chunks (used by the source viewer) |
| `DELETE` | `/api/documents/:id` | `204` |
| `POST` | `/api/analyses` | `{instruction, documentIds}` → `202` + record; poll the record |
| `GET` | `/api/analyses` · `/api/analyses/:id` | History; full record with `result` |

Errors always look like `{ "error": { "code", "message", "details?" } }`.

---

## Completed functionality

- Multi-file drag-and-drop upload with client pre-checks and authoritative server validation.
- Formats: **PDF** (page-aware), **DOCX**, **CSV** (rows become "Label: value" lines), **TXT/Markdown**, **PNG/JPEG** via OCR.
- Graceful handling of bad input. Each file gets its own outcome:
  - *Rejected, never stored:* unsupported type, extension/content mismatch, empty file, binary or invalid encoding, oversize file.
  - *Stored as failed with the reason:* corrupted or password-protected PDF, PDF with no text layer, unreadable DOCX, OCR failure. These can't be selected for analysis.
- Free-text analysis instruction with one-click examples.
- Independent per-document analysis, then collective synthesis.
- Output views: consolidated summary and insights, structured comparison table, discrepancies by severity, missing-information report, key-value extraction (filterable), and a short per-document summary.
- Source chips on every finding. Clicking one opens a document viewer that jumps to the chunk and highlights the quote.
- Copy any section, or the full report as Markdown (tables, findings and a citation list).
- Analysis history, background processing with stage progress, and recovery of analyses interrupted by a server restart.
- The built-in engine works offline. It aligns synonyms ("Turnover" = "Revenue"), normalises values (`£1.25m` = `GBP 1,250,000`, `30/06/2026` = `30 June 2026`), and tells apart *same-entity* analyses (conflicts are discrepancies) from *multi-entity* comparisons (differences are informational, with derived ratios such as net margin and leverage).

### Sample synthetic documents (`samples/`)

All names, numbers and organisations are fictional.

- `application-review/`: a licence renewal application (TXT), a company registry extract (PDF), a two-page operator licence (PDF), and accountant figures (CSV). It contains planted problems: a misspelt holder name, a licence number with transposed digits, 14 vs 41 in the address, a licence that expired before the application date, a revenue mismatch (5.2 %), and a different vehicle count.
- `company-comparison/`: two fictional companies (Markdown and CSV) for financial-position comparison.
- `invalid/`: a fake PDF, an empty file, an unsupported extension, binary data saved as `.txt`, and a corrupted PDF.

---

## Tests

`npm test` runs the Vitest suite in `server/tests`:

- `api.test.ts`: end-to-end over HTTP with an in-memory database. It uploads the samples, checks each invalid file's outcome, checks that the PDF is extracted page by page, runs both sample scenarios, and asserts that every discrepancy cites existing, verified facts from the right documents. It also checks that comparing companies produces no false discrepancies, and covers input validation.
- `provenance.test.ts`: quote verification and relocation; fabricated citations are removed and uncited findings dropped.
- `normalization.test.ts`: canonical keys, and parsing and comparison of dates, money and names.
- `fileValidator.test.ts`: magic-number and encoding checks and size limits.
- `chunker.test.ts`: the offset invariant `fullText.slice(start, end) === chunk.text` and page boundaries.

Tests use the mock provider, so they are deterministic and need no network.

---

## Assumptions

- Numeric dates are **day-first** (DD/MM/YYYY, UK convention).
- Amounts without a currency are compared by value only. Different explicit currencies are never treated as equal, and there is no FX conversion.
- One user, one trusted environment: there is no authentication (see productionisation).
- "Missing information" means two things: information the instruction asks for that a document lacks, and attributes stated by most documents but absent from others.
- When the instruction doesn't say whether the documents describe one entity or several, the built-in engine decides from the company names in the documents.

## Known limitations

- The built-in engine is rule-based. It reads "Label: value" structures, CSV tables and obligation sentences well, but it does not understand free-form prose the way the LLM provider does.
- OCR (tesseract.js) downloads its language data on first use, which needs internet access. Accuracy depends on scan quality, and low-confidence results are flagged.
- Scanned PDFs (no text layer) are not OCR'd automatically; upload the page images instead.
- Analyses run in-process. A restart marks running jobs as failed rather than resuming them.
- SQLite with a single writer is fine for one node; horizontal scaling needs the changes below.
- Very large documents are capped by `MAX_DOCUMENT_CHARS` (default 1M characters) and truncated with a visible warning.

## Security considerations

- **Uploads:** memory storage only (no files on disk, so no path traversal or leftover files); size, file-count and part limits; extension allow-list **and** magic-number sniffing (the client MIME type is ignored); strict UTF-8 decoding with binary detection; filenames sanitised and used for display only.
- **Parsing:** pdf.js and mammoth run on untrusted input inside try/catch with friendly errors; page, row and character caps bound memory use.
- **Prompt injection:** document text is wrapped in tagged boundaries that are escaped so content cannot close them, and the system prompt treats it as untrusted data. The model can only reference ids the server issued, and the server checks them.
- **API:** Helmet security headers, restrictive CORS, 100 KB JSON limit, per-IP rate limits on upload and analysis, Zod validation on every input, UUID-validated path parameters, parameterised SQL only.
- **Errors and logs:** a central handler returns stable error codes and never sends stack traces. Logs are structured and contain ids and counts, never document content or keys.
- **Secrets:** read from the environment only; `.env` is git-ignored.
- **Data:** only synthetic data is included. Uploaded content is stored as extracted text in SQLite, which should be encrypted at rest in production.

## How I would productionise it

1. **AuthN/Z and tenancy:** OIDC login, a `tenant_id`/owner on every row, row-level authorisation checks, audit log.
2. **Storage:** PostgreSQL (the schema maps 1:1) with migrations (e.g. Kysely/Drizzle); original files in encrypted object storage (S3 + KMS) behind pre-signed URLs; retention and deletion policies.
3. **Async processing:** move extraction and analysis to a durable queue (BullMQ/SQS) with workers, retries, idempotency keys and per-tenant concurrency limits; push progress over SSE/WebSocket instead of polling.
4. **Document hardening:** malware scanning (ClamAV or a cloud scanner) before parsing; run parsers in sandboxed workers with CPU and memory limits; automatic OCR fallback for image-only PDFs.
5. **AI quality and cost:** prompt caching of system prompts, an eval set of labelled synthetic packs for regression-testing prompts and models, token and cost metering per tenant, and a human review workflow for high-severity findings.
6. **Operations:** container image, health and readiness probes, OpenTelemetry traces and metrics, centralised logs with PII redaction, CI (typecheck, tests, dependency audit, SAST), staged deploys.

---

## AI tools disclosure

> **To be completed by the candidate before submission:** list the AI development tools you used (for example Claude Code), what they were used for, and which architectural and implementation decisions you made personally (for example: the two-stage, fact-sheet-based design; the provenance gate; the choice of SQLite and the extractor registry; the offline engine for keyless demos). Be specific and accurate.

## Suggested commit history

If you are recreating the history, small focused commits read best, e.g.: `chore: workspace scaffolding` → `feat(shared): API contract` → `feat(server): config, db schema, repositories` → `feat(server): upload validation and extractors` → `feat(server): chunking and ingestion pipeline` → `feat(analysis): normalisation and heuristic engine` → `feat(analysis): Claude provider with structured outputs` → `feat(analysis): provenance gate and orchestration` → `feat(server): HTTP API, security middleware` → `test(server): unit and API tests` → `feat(client): upload, selection, analysis UI` → `feat(client): results views, source viewer, copy` → `docs: README, samples, env example`.
