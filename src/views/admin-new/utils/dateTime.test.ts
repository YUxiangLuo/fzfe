import { describe, expect, test } from "bun:test";
import { formatAdminDateTime } from "./dateTime";

describe("formatAdminDateTime", () => {
    test("uses an unambiguous Chinese 24-hour format", () => {
        expect(formatAdminDateTime(new Date(2026, 7, 1, 9, 5, 6)))
            .toBe("2026/08/01 09:05:06");
    });

    test("renders missing or invalid timestamps as a dash", () => {
        expect(formatAdminDateTime(null)).toBe("-");
        expect(formatAdminDateTime("not-a-date")).toBe("-");
    });
});
