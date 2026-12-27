import { describe, expect, it } from "vitest";

import { stripEphemeralMediaUrlsFromNodes } from "@/lib/canvas/canvas-generation-helpers";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

describe("stripEphemeralMediaUrlsFromNodes", () => {
    it("clears blob content while keeping durable storageKey", () => {
        const nodes: CanvasNodeData[] = [
            {
                id: "image-1",
                type: CanvasNodeType.Image,
                title: "shot",
                position: { x: 0, y: 0 },
                width: 320,
                height: 240,
                metadata: {
                    content: "blob:http://127.0.0.1:3002/dead",
                    storageKey: "image:keep-me",
                    images: [
                        {
                            id: "a",
                            status: "success",
                            content: "blob:http://127.0.0.1:3002/also-dead",
                            storageKey: "image:slot-a",
                            naturalWidth: 64,
                            naturalHeight: 64,
                            bytes: 10,
                            mimeType: "image/png",
                        },
                    ],
                    generationReferences: [{ nodeId: "ref-1", kind: "image", url: "blob:http://127.0.0.1:3002/ref-dead", storageKey: "image:ref-1" }],
                },
            },
        ];

        const sanitized = stripEphemeralMediaUrlsFromNodes(nodes);
        expect(sanitized[0]?.metadata?.content).toBe("");
        expect(sanitized[0]?.metadata?.storageKey).toBe("image:keep-me");
        expect(sanitized[0]?.metadata?.images?.[0]?.content).toBe("");
        expect(sanitized[0]?.metadata?.images?.[0]?.storageKey).toBe("image:slot-a");
        expect(sanitized[0]?.metadata?.generationReferences?.[0]?.url).toBeUndefined();
        expect(sanitized[0]?.metadata?.generationReferences?.[0]?.storageKey).toBe("image:ref-1");
    });
});
