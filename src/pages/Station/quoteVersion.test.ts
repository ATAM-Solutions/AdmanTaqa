import { describe, expect, it } from "vitest";
import { expectedVersionFor, isQuoteVersionConflict } from "./quoteVersion";

describe("quote version guard (station)", () => {
  it("recognises only the 409 QUOTE_VERSION_CHANGED conflict", () => {
    expect(isQuoteVersionConflict({ response: { status: 409, data: { code: "QUOTE_VERSION_CHANGED" } } })).toBe(true);
    expect(isQuoteVersionConflict({ response: { status: 409, data: { code: "OTHER" } } })).toBe(false);
    expect(isQuoteVersionConflict({ response: { status: 400, data: { code: "QUOTE_VERSION_CHANGED" } } })).toBe(false);
    expect(isQuoteVersionConflict(new Error("x"))).toBe(false);
    expect(isQuoteVersionConflict(null)).toBe(false);
  });
  it("echoes the version of the quotation being looked at; none when the API gave none", () => {
    const quotes = [{ id: 1, version: 3 }, { id: 2 }, { id: 3, version: null }, { id: 4, version: 0 }];
    expect(expectedVersionFor(quotes, 1)).toBe(3);
    expect(expectedVersionFor(quotes, 2)).toBeUndefined();
    expect(expectedVersionFor(quotes, 3)).toBeUndefined();
    expect(expectedVersionFor(quotes, 4)).toBeUndefined();
    expect(expectedVersionFor(quotes, 9)).toBeUndefined();
  });
});
