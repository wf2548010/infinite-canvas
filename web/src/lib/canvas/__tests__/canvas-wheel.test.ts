import { describe, expect, it } from "vitest";
import { resolveCanvasWheelAction } from "@/lib/canvas/canvas-wheel";

describe("resolveCanvasWheelAction", () => {
    it("pans on ordinary trackpad scroll", () => {
        expect(resolveCanvasWheelAction({ deltaX: 12, deltaY: -40, ctrlKey: false, metaKey: false, blocked: false })).toEqual({
            type: "pan",
            dx: -12,
            dy: 40,
        });
    });

    it("zooms on pinch (ctrlKey) or cmd/ctrl mouse wheel", () => {
        expect(resolveCanvasWheelAction({ deltaX: 0, deltaY: -100, ctrlKey: true, metaKey: false, blocked: false })).toEqual({
            type: "zoom",
            deltaY: -100,
        });
        expect(resolveCanvasWheelAction({ deltaX: 0, deltaY: 80, ctrlKey: false, metaKey: true, blocked: false })).toEqual({
            type: "zoom",
            deltaY: 80,
        });
    });

    it("ignores wheels over no-zoom overlays", () => {
        expect(resolveCanvasWheelAction({ deltaX: 1, deltaY: 1, ctrlKey: false, metaKey: false, blocked: true })).toEqual({ type: "ignore" });
    });
});
