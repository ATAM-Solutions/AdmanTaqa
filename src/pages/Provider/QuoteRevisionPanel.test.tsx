import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import enProvider from "@/i18n/locales/en/provider.json";
import arProvider from "@/i18n/locales/ar/provider.json";

vi.mock("@/i18n/config", async () => {
  const { createInstance } = await import("i18next");
  const i = createInstance();
  await i.init({ lng: "en", resources: { en: {} }, interpolation: { escapeValue: false } });
  return { default: i, isRtl: () => false };
});
vi.mock("@/api/config", () => ({ default: {} }));
let perms: string[] = [];
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 1 }, hasPermission: (p: string) => perms.includes(p), permissions: perms }) }));

import QuoteRevisionPanel, { reviseBlockedReason } from "./QuoteRevisionPanel";

async function render(lng: "en" | "ar", p: string[], status: string) {
  perms = p;
  const i = createInstance();
  await i.use(initReactI18next).init({ lng, fallbackLng: "en", ns: ["provider"], defaultNS: "provider", resources: { en: { provider: enProvider }, ar: { provider: arProvider } }, interpolation: { escapeValue: false } });
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}><I18nextProvider i18n={i}><QuoteRevisionPanel rfqId={1} quote={{ id: 5, status }} /></I18nextProvider></QueryClientProvider>,
  );
}

describe("reviseBlockedReason (mirrors the server: only SUBMITTED / REVISED, owner with provider.quotes.revise)", () => {
  it.each([["SUBMITTED", true, null], ["REVISED", true, null], ["SUBMITTED", false, "NO_PERMISSION"], ["SELECTED", true, "SELECTED"], ["REJECTED", true, "REJECTED"],
    ["WITHDRAWN", true, "WITHDRAWN"], ["DRAFT", true, "DRAFT"], ["ACCEPTED", true, "OTHER"], [undefined, true, "OTHER"]] as const)("%s / permission=%s → %s", (st, can, want) => {
    expect(reviseBlockedReason(st, can)).toBe(want);
  });
});

describe("QuoteRevisionPanel", () => {
  it("shows 'Edit quotation' and when it is allowed, for an editable quotation with permission", async () => {
    const html = await render("en", ["provider.quotes.revise"], "SUBMITTED");
    expect(html).toContain('data-testid="quote-edit"'); expect(html).toContain("Edit quotation"); expect(html).toContain("until the station selects");
    expect(html).toContain('data-testid="quote-history-toggle"');
  });
  it("without the permission: no edit button, a clear reason", async () => {
    const html = await render("en", [], "SUBMITTED");
    expect(html).not.toContain('data-testid="quote-edit"'); expect(html).toContain("do not have permission");
  });
  it.each([["SELECTED", "can no longer be edited"], ["REJECTED", "rejected"], ["WITHDRAWN", "withdrawn"]])("%s: not editable, explained", async (st, text) => {
    const html = await render("en", ["provider.quotes.revise"], st);
    expect(html).not.toContain('data-testid="quote-edit"'); expect(html).toContain('data-testid="quote-edit-blocked"'); expect(html).toContain(text);
  });
  it("a draft is completed in the form above, so the panel renders nothing", async () => {
    expect(await render("en", ["provider.quotes.revise"], "DRAFT")).toBe("");
  });
  it("renders in Arabic", async () => {
    const html = await render("ar", ["provider.quotes.revise"], "REVISED");
    expect(html).toContain("تعديل العرض"); expect(html).toContain("سجل التعديلات");
  });
});
