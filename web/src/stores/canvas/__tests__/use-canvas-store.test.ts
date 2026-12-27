import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setItem = vi.fn(async () => undefined);
const getItem = vi.fn(async () => null);
const removeItem = vi.fn(async () => undefined);

vi.mock("@/lib/localforage-storage", () => ({
    localForageStorage: {
        getItem: (...args: unknown[]) => getItem(...args),
        setItem: (...args: unknown[]) => setItem(...args),
        removeItem: (...args: unknown[]) => removeItem(...args),
    },
}));

describe("useCanvasStore draft persistence", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setItem.mockClear();
        getItem.mockReset();
        getItem.mockResolvedValue(null);
        removeItem.mockClear();
        vi.resetModules();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("does not write the canvas draft until the debounce window elapses", async () => {
        const { useCanvasStore } = await import("@/stores/canvas/use-canvas-store");
        await useCanvasStore.persist.rehydrate();
        setItem.mockClear();

        useCanvasStore.getState().createProject("pending draft");
        expect(setItem).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(399);
        expect(setItem).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(setItem).toHaveBeenCalledTimes(1);
        const [, raw] = setItem.mock.calls[0] as [string, string];
        const saved = JSON.parse(raw);
        expect(saved.state.projects[0].title).toBe("pending draft");
    });

    it("flushes a pending canvas draft immediately so refresh cannot drop it", async () => {
        const { flushCanvasStorePersistence, useCanvasStore } = await import("@/stores/canvas/use-canvas-store");
        await useCanvasStore.persist.rehydrate();
        setItem.mockClear();

        const id = useCanvasStore.getState().createProject("unsaved draft");
        useCanvasStore.getState().updateProject(id, {
            nodes: [
                {
                    id: "node-1",
                    type: "config",
                    title: "提示词",
                    position: { x: 0, y: 0 },
                    width: 320,
                    height: 200,
                    metadata: { composerContent: "还没点生成的草稿", prompt: "" },
                },
            ],
        });
        expect(setItem).not.toHaveBeenCalled();

        await flushCanvasStorePersistence();

        expect(setItem).toHaveBeenCalled();
        const [, raw] = setItem.mock.calls.at(-1) as [string, string];
        const saved = JSON.parse(raw);
        const project = saved.state.projects.find((item: { id: string }) => item.id === id);
        expect(project.nodes[0].metadata.composerContent).toBe("还没点生成的草稿");
    });

    it("flushes pending canvas drafts on pagehide", async () => {
        const { useCanvasStore } = await import("@/stores/canvas/use-canvas-store");
        await useCanvasStore.persist.rehydrate();
        setItem.mockClear();

        useCanvasStore.getState().createProject("pagehide draft");
        expect(setItem).not.toHaveBeenCalled();

        window.dispatchEvent(new Event("pagehide"));
        await Promise.resolve();
        await Promise.resolve();

        expect(setItem).toHaveBeenCalled();
        const [, raw] = setItem.mock.calls.at(-1) as [string, string];
        expect(JSON.parse(raw).state.projects[0].title).toBe("pagehide draft");
    });
});
