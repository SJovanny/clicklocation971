import { describe, expect, it } from "vitest";
import { formatPhone } from "@/lib/phone";

describe("formatPhone", () => {
  it.each([
    ["0690 81 74 72", "+590 690 81 74 72"],
    ["690817472", "+590 690 81 74 72"],
    ["0690 12 34 56", "+590 690 12 34 56"],
    ["0694 12 34 56", "+594 694 12 34 56"],
    ["06 12 34 56 78", "+33 6 12 34 56 78"],
    ["+590690817472", "+590 690 81 74 72"],
    ["+1 758 452 1234", "+1 758 452 1234"],
  ])("met %s au format international", (typed, stored) => {
    expect(formatPhone(typed)).toBe(stored);
  });

  it.each(["", "abc", "123456", "0000000000", "0690 81 74 7", "0690 81 74 720", "Marie 0690817472"])("refuse « %s »", (typed) => {
    expect(formatPhone(typed)).toBeNull();
  });
});
