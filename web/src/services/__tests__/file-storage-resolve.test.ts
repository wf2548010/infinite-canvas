import { beforeEach, describe, expect, it, vi } from "vitest";

const memory = new Map<string, Blob>();

vi.mock("localforage", () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => memory.get(key) ?? null,
            setItem: async (key: string, value: Blob) => {
                memory.set(key, value);
            },
            removeItem: async (key: string) => {
                memory.delete(key);
            },
            iterate: async (cb: (value: Blob, key: string) => void) => {
                for (const [key, value] of memory.entries()) cb(value, key);
            },
        }),
    },
}));

describe("resolveMediaUrl", () => {
    beforeEach(() => {
        memory.clear();
        vi.resetModules();
    });

    it("does not fall back to ephemeral blob URLs when the stored blob is missing", async () => {
        const { resolveMediaUrl } = await import("@/services/file-storage");
        const missingKey = `video:missing-${Date.now()}`;
        await expect(resolveMediaUrl(missingKey, "blob:http://127.0.0.1:3002/dead-video")).resolves.toBe("");
    });

    it("rebuilds from storage when cacheMiss is requested after the object URL was revoked", async () => {
        const { resolveMediaUrl, setMediaBlob } = await import("@/services/file-storage");
        const storageKey = `video:recover-${Date.now()}`;
        const firstUrl = await setMediaBlob(storageKey, new Blob(["video"], { type: "video/mp4" }));
        URL.revokeObjectURL(firstUrl);

        const recovered = await resolveMediaUrl(storageKey, "blob:http://127.0.0.1:3002/gone", { cacheMiss: true });
        expect(recovered).toMatch(/^blob:/);
        expect(recovered).not.toBe(firstUrl);
    });
});
