import { describe, expect, it } from "vitest";
import { SubmissionError, runRevision, runSubmission } from "./quoteSubmission";
import { fileKey } from "./quoteValidation";

const F = (name: string, size = 10) => ({ name, size, type: "application/pdf" });
const err = (code: string) => Object.assign(new Error(code), { code });

function harness(opts: { failUpload?: Record<string, string>; failSubmit?: boolean; failCreate?: boolean } = {}) {
  const calls: string[] = [];
  const failUpload = { ...(opts.failUpload ?? {}) };
  return {
    calls, failUpload,
    deps: {
      create: async (submit: boolean) => { calls.push(`create(${submit})`); if (opts.failCreate) throw err("QUOTE_PRICING_INVALID"); return { id: 7 }; },
      upload: async (id: number, f: { name: string }) => { calls.push(`upload(${id},${f.name})`); if (failUpload[f.name]) throw err(failUpload[f.name]); },
      submitDraft: async (id: number) => { calls.push(`submit(${id})`); if (opts.failSubmit) throw err("QUOTING_CLOSED"); },
    },
  };
}

describe("runSubmission", () => {
  it("no files: one create that already submits", async () => {
    const h = harness();
    const r = await runSubmission({ draftId: null, files: [], stored: new Set(), deps: h.deps });
    expect(r).toEqual({ id: 7, submitted: true });
    expect(h.calls).toEqual(["create(true)"]);
  });
  it("with files: create a draft, upload each, then submit once", async () => {
    const h = harness();
    await runSubmission({ draftId: null, files: [F("a"), F("b")], stored: new Set(), deps: h.deps });
    expect(h.calls).toEqual(["create(false)", "upload(7,a)", "upload(7,b)", "submit(7)"]);
  });
  it("P0 recovery: a failed upload keeps the draft; the retry never creates again and only uploads the files that are not stored", async () => {
    const h = harness({ failUpload: { b: "QUOTE_ATTACHMENT_UPLOAD_FAILED" } });
    const stored = new Set<string>();
    const created: number[] = [];
    const files = [F("a"), F("b"), F("c")];
    const first = await runSubmission({ draftId: null, files, stored, onCreated: (id) => created.push(id), deps: h.deps }).catch((e) => e);
    expect(first).toBeInstanceOf(SubmissionError);
    expect((first as SubmissionError).stage).toBe("upload");
    expect((first as SubmissionError).quoteId).toBe(7);
    expect((first as SubmissionError).fileKey).toBe(fileKey(F("b")));
    expect(created).toEqual([7]);
    expect([...stored]).toEqual([fileKey(F("a"))]);
    // retry: the file now uploads fine
    delete h.failUpload.b;
    h.calls.length = 0;
    await runSubmission({ draftId: 7, files, stored, deps: h.deps });
    expect(h.calls).toEqual(["upload(7,b)", "upload(7,c)", "submit(7)"]);
    expect(h.calls.filter((c) => c.startsWith("create")).length).toBe(0);
    expect(h.calls).not.toContain("upload(7,a)");
  });
  it("a duplicate answered by the server counts as stored (no second copy, no error)", async () => {
    const h = harness({ failUpload: { a: "QUOTE_ATTACHMENT_DUPLICATE" } });
    const stored = new Set<string>();
    await runSubmission({ draftId: 7, files: [F("a")], stored, deps: h.deps });
    expect(stored.has(fileKey(F("a")))).toBe(true);
    expect(h.calls).toEqual(["upload(7,a)", "submit(7)"]);
  });
  it("a failed submit keeps the draft id and the stored files; create errors carry no quote id", async () => {
    const h = harness({ failSubmit: true });
    const e = await runSubmission({ draftId: null, files: [F("a")], stored: new Set(), deps: h.deps }).catch((x) => x);
    expect((e as SubmissionError).stage).toBe("submit"); expect((e as SubmissionError).quoteId).toBe(7);
    const h2 = harness({ failCreate: true });
    const e2 = await runSubmission({ draftId: null, files: [], stored: new Set(), deps: h2.deps }).catch((x) => x);
    expect((e2 as SubmissionError).stage).toBe("create"); expect((e2 as SubmissionError).quoteId).toBeNull();
    expect((e2 as SubmissionError).cause).toMatchObject({ code: "QUOTE_PRICING_INVALID" });
  });
});

describe("save as draft (finalize=false)", () => {
  it("creates a draft and uploads, never submits", async () => {
    const h = harness();
    const r = await runSubmission({ draftId: null, files: [F("a")], stored: new Set(), finalize: false, deps: h.deps });
    expect(r).toEqual({ id: 7, submitted: false });
    expect(h.calls).toEqual(["create(false)", "upload(7,a)"]);
  });
  it("without files: one create(false), no submit", async () => {
    const h = harness();
    expect(await runSubmission({ draftId: null, files: [], stored: new Set(), finalize: false, deps: h.deps })).toEqual({ id: 7, submitted: false });
    expect(h.calls).toEqual(["create(false)"]);
  });
});

describe("runRevision", () => {
  const mk = (failUpload: Record<string, string> = {}, failRevise = false) => {
    const calls: string[] = [];
    return { calls, deps: {
      upload: async (id: number, f: { name: string }) => { calls.push(`upload(${id},${f.name})`); if (failUpload[f.name]) throw err(failUpload[f.name]); },
      revise: async (id: number) => { calls.push(`revise(${id})`); if (failRevise) throw err("QUOTE_NOT_REVISABLE"); },
    } };
  };
  it("no new files: exactly one revise call", async () => {
    const h = mk();
    expect(await runRevision({ quoteId: 5, files: [], stored: new Set(), deps: h.deps })).toEqual({ id: 5 });
    expect(h.calls).toEqual(["revise(5)"]);
  });
  it("uploads new files first, then ONE revise", async () => {
    const h = mk();
    await runRevision({ quoteId: 5, files: [F("a"), F("b")], stored: new Set(), deps: h.deps });
    expect(h.calls).toEqual(["upload(5,a)", "upload(5,b)", "revise(5)"]);
  });
  it("a failed upload stops BEFORE the revision (the quotation stays at the previous version); the retry skips stored files", async () => {
    const h = mk({ b: "QUOTE_ATTACHMENT_UPLOAD_FAILED" });
    const stored = new Set<string>();
    await expect(runRevision({ quoteId: 5, files: [F("a"), F("b")], stored, deps: h.deps })).rejects.toMatchObject({ stage: "upload", quoteId: 5, fileKey: fileKey(F("b")) });
    expect(h.calls).not.toContain("revise(5)");
    const h2 = mk();
    await runRevision({ quoteId: 5, files: [F("a"), F("b")], stored, deps: h2.deps });
    expect(h2.calls).toEqual(["upload(5,b)", "revise(5)"]);
  });
  it("a duplicate answer counts as stored; a refused revision reports stage 'submit'", async () => {
    const h = mk({ a: "QUOTE_ATTACHMENT_DUPLICATE" }, true);
    const e = await runRevision({ quoteId: 5, files: [F("a")], stored: new Set(), deps: h.deps }).catch((x) => x);
    expect(e).toBeInstanceOf(SubmissionError); expect(e.stage).toBe("submit"); expect(e.cause.code).toBe("QUOTE_NOT_REVISABLE");
  });
});
