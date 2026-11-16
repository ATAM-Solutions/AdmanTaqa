import { fileKey, type FileLike } from "./quoteValidation";

/** The three API calls of a submission, injected so the recovery logic is testable without a network. */
export interface SubmissionDeps<F extends FileLike> {
  /** Creates the quotation; `submit` is true only when there is nothing to upload. Returns the new quotation id. */
  create: (submit: boolean) => Promise<{ id: number }>;
  upload: (quoteId: number, file: F) => Promise<void>;
  submitDraft: (quoteId: number) => Promise<void>;
}

/** What happened before a failure, so the form can resume exactly there (never create twice, never re-upload a stored file). */
export class SubmissionError extends Error {
  stage: "create" | "upload" | "submit";
  quoteId: number | null;
  fileKey: string | null;
  cause: unknown;
  constructor(stage: SubmissionError["stage"], quoteId: number | null, fileKey: string | null, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.stage = stage; this.quoteId = quoteId; this.fileKey = fileKey; this.cause = cause;
  }
}

const codeOf = (e: unknown) => (e as { code?: string | null } | null)?.code ?? null;

/**
 * create → upload every file NOT yet stored → submit the draft.
 *  - `draftId` set: the quotation already exists (an earlier attempt got that far): it is never created again.
 *  - `stored`: file keys already on the quotation; they are skipped. A file the server reports as a duplicate counts as stored.
 *  - `onStored(key)` is called as soon as a file is safely stored, so a failure later in the loop keeps that knowledge.
 * Returns the quotation id; throws SubmissionError (with the id and failed file) otherwise.
 */
export async function runSubmission<F extends FileLike>(
  { draftId, files, stored, finalize = true, onCreated, onStored, deps }: {
    draftId: number | null; files: F[]; stored: Set<string>;
    /** false = "Save as draft": create + upload, never submit */
    finalize?: boolean;
    onCreated?: (id: number) => void; onStored?: (key: string) => void; deps: SubmissionDeps<F>;
  },
): Promise<{ id: number; submitted: boolean }> {
  let id = draftId;
  if (id == null) {
    try {
      const created = await deps.create(finalize && files.length === 0);
      id = created.id;
      onCreated?.(id);
    } catch (e) { throw new SubmissionError("create", null, null, e); }
    if (files.length === 0) return { id, submitted: finalize };
  }
  for (const file of files) {
    const key = fileKey(file);
    if (stored.has(key)) continue;
    try {
      await deps.upload(id, file);
    } catch (e) {
      if (codeOf(e) !== "QUOTE_ATTACHMENT_DUPLICATE") throw new SubmissionError("upload", id, key, e);
    }
    stored.add(key);
    onStored?.(key);
  }
  if (!finalize) return { id, submitted: false };
  try { await deps.submitDraft(id); } catch (e) { throw new SubmissionError("submit", id, null, e); }
  return { id, submitted: true };
}

/**
 * Revision of an existing SUBMITTED/REVISED quotation: upload the NEW files that are not stored yet, then ONE revise call.
 * A failed upload leaves the quotation untouched (still the previous version); a retry skips the stored files.
 */
export async function runRevision<F extends FileLike>(
  { quoteId, files, stored, onStored, deps }: {
    quoteId: number; files: F[]; stored: Set<string>; onStored?: (key: string) => void;
    deps: { upload: (quoteId: number, file: F) => Promise<void>; revise: (quoteId: number) => Promise<void> };
  },
): Promise<{ id: number }> {
  for (const file of files) {
    const key = fileKey(file);
    if (stored.has(key)) continue;
    try { await deps.upload(quoteId, file); } catch (e) {
      if (codeOf(e) !== "QUOTE_ATTACHMENT_DUPLICATE") throw new SubmissionError("upload", quoteId, key, e);
    }
    stored.add(key); onStored?.(key);
  }
  try { await deps.revise(quoteId); } catch (e) { throw new SubmissionError("submit", quoteId, null, e); }
  return { id: quoteId };
}
