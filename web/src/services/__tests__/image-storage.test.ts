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

vi.mock("@/lib/image-utils", () => ({
    readImageMeta: async () => ({ width: 64, height: 64 }),
}));

describe("resolveImageUrl", () => {
    beforeEach(() => {
        memory.clear();
        vi.resetModules();
    });

    it("does not fall back to ephemeral blob URLs when the stored blob is missing", async () => {
        const { resolveImageUrl } = await import("@/services/image-storage");
        const missingKey = `image:missing-${Date.now()}`;
        const deadBlob = "blob:http://127.0.0.1:3002/already-revoked";

        await expect(resolveImageUrl(missingKey, deadBlob)).resolves.toBe("");
    });

    it("recreates an object URL from IndexedDB instead of trusting a stale blob fallback", async () => {
        const { resolveImageUrl, uploadImage } = await import("@/services/image-storage");
        const uploaded = await uploadImage(new Blob(["png-bytes"], { type: "image/png" }));
        const staleFallback = "blob:http://127.0.0.1:3002/stale-session-url";

        const resolved = await resolveImageUrl(uploaded.storageKey, staleFallback);

        expect(resolved).toMatch(/^blob:/);
        expect(resolved).not.toBe(staleFallback);
        expect(resolved).toBe(uploaded.url);
    });

    it("rebuilds from storage when cacheMiss is requested after the object URL was revoked", async () => {
        const { resolveImageUrl, setImageBlob } = await import("@/services/image-storage");
        const storageKey = `image:recover-${Date.now()}`;
        const firstUrl = await setImageBlob(storageKey, new Blob(["recover"], { type: "image/png" }));
        URL.revokeObjectURL(firstUrl);

        const recovered = await resolveImageUrl(storageKey, "blob:http://127.0.0.1:3002/gone", { cacheMiss: true });
        expect(recovered).toMatch(/^blob:/);
        expect(recovered).not.toBe(firstUrl);
        expect(recovered).not.toBe("blob:http://127.0.0.1:3002/gone");
    });
});
