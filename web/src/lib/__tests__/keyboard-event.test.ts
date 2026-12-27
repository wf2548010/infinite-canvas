import { describe, expect, it } from "vitest";

import { isModEnterKey, isPlainEnterKey } from "@/lib/keyboard-event";

describe("prompt enter keys", () => {
    it("treats plain Enter as newline, not submit", () => {
        expect(isPlainEnterKey({ key: "Enter" })).toBe(true);
        expect(isModEnterKey({ key: "Enter" })).toBe(false);
    });

    it("uses Ctrl/Cmd+Enter for submit", () => {
        expect(isModEnterKey({ key: "Enter", ctrlKey: true })).toBe(true);
        expect(isModEnterKey({ key: "Enter", metaKey: true })).toBe(true);
        expect(isModEnterKey({ key: "Enter", shiftKey: true, ctrlKey: true })).toBe(true);
        expect(isModEnterKey({ key: "Enter", ctrlKey: true, isComposing: true })).toBe(false);
    });
});
