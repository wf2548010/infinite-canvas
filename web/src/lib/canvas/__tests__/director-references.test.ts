import { describe, expect, it } from "vitest";

import { directorAssetSource, materializeDirectorReferences } from "@/lib/canvas/canvas-agent-ops";
import type { AudioAsset, ImageAsset } from "@/stores/use-asset-store";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

const cast = { id: "asset-cast", title: "林夏", storageKey: "image:cast", url: "blob:cast", width: 800, height: 1200 };
const director: CanvasNodeData = {
    id: "dir-1",
    type: CanvasNodeType.Director,
    title: "雨夜",
    position: { x: 500, y: 40 },
    width: 340,
    height: 168,
    metadata: {
        director: {
            title: "雨夜",
            mode: "r2v",
            aspect: "16:9",
            megapixel: "0.5",
            commonPrompt: "",
            commonAssets: [{ id: "asset-cast", name: "林夏", assetId: "asset-cast" }],
            selectedR2v: "s1",
            selectedFl2v: "f1",
            r2v: [],
            fl2v: [],
        },
    },
};

const assetBase = { coverUrl: "", tags: [], createdAt: "", updatedAt: "" };

describe("directorAssetSource", () => {
    it("includes image and audio library assets for director materialization", () => {
        const image: ImageAsset = {
            ...assetBase,
            id: "img-1",
            kind: "image",
            title: "林夏",
            data: { dataUrl: "blob:cast", storageKey: "image:cast", width: 800, height: 1200, bytes: 1, mimeType: "image/png" },
        };
        const audio: AudioAsset = {
            ...assetBase,
            id: "aud-1",
            kind: "audio",
            title: "林夏音色",
            data: { url: "blob:lin.mp3", storageKey: "audio:lin", bytes: 1, mimeType: "audio/mpeg" },
        };
        expect(directorAssetSource(image)).toEqual([{
            id: "img-1",
            title: "林夏",
            storageKey: "image:cast",
            url: "blob:cast",
            width: 800,
            height: 1200,
            mimeType: "image/png",
        }]);
        expect(directorAssetSource(audio)).toEqual([{
            id: "aud-1",
            title: "林夏音色",
            storageKey: "audio:lin",
            url: "blob:lin.mp3",
            mimeType: "audio/mpeg",
        }]);
    });
});

describe("materializeDirectorReferences", () => {
    it("places an asset as an image node and connects it to the director", () => {
        const result = materializeDirectorReferences({ nodes: [director], connections: [] }, [cast]);
        const image = result.nodes.find((node) => node.type === CanvasNodeType.Image);
        expect(image?.metadata?.assetId).toBe("asset-cast");
        expect(image?.metadata?.storageKey).toBe("image:cast");
        expect(image?.metadata?.content).toBe("blob:cast");
        expect(image && image.position.x < director.position.x).toBe(true);
        expect(result.connections).toEqual([expect.objectContaining({ fromNodeId: image?.id, toNodeId: "dir-1", kind: "input" })]);
        const stored = result.nodes.find((node) => node.id === "dir-1")?.metadata?.director?.commonAssets?.[0];
        expect(stored).toMatchObject({ name: "林夏", assetId: "asset-cast", nodeId: image?.id, storageKey: "image:cast", url: "blob:cast" });
    });

    it("reuses a canvas image that already holds the same asset", () => {
        const existing: CanvasNodeData = {
            id: "img-cast",
            type: CanvasNodeType.Image,
            title: "林夏",
            position: { x: 0, y: 0 },
            width: 120,
            height: 160,
            metadata: { content: "blob:cast", storageKey: "image:cast", status: "success" },
        };
        const result = materializeDirectorReferences({ nodes: [existing, director], connections: [] }, [cast]);
        expect(result.nodes.filter((node) => node.type === CanvasNodeType.Image)).toHaveLength(1);
        expect(result.connections).toEqual([expect.objectContaining({ fromNodeId: "img-cast", toNodeId: "dir-1" })]);
        expect(result.nodes.find((node) => node.id === "img-cast")?.metadata?.assetId).toBe("asset-cast");
    });

    it("does not add a second connection when the image is already linked", () => {
        const existing: CanvasNodeData = {
            id: "img-cast",
            type: CanvasNodeType.Image,
            title: "林夏",
            position: { x: 0, y: 0 },
            width: 120,
            height: 160,
            metadata: { assetId: "asset-cast", content: "blob:cast", storageKey: "image:cast", status: "success" },
        };
        const result = materializeDirectorReferences({
            nodes: [existing, director],
            connections: [{ id: "c1", fromNodeId: "img-cast", toNodeId: "dir-1", kind: "input" }],
        }, [cast]);
        expect(result.connections).toHaveLength(1);
        expect(result.nodes.filter((node) => node.type === CanvasNodeType.Image)).toHaveLength(1);
    });

    it("places a library voice as an audio node and connects it once", () => {
        const withVoice: CanvasNodeData = {
            ...director,
            metadata: {
                director: {
                    ...director.metadata!.director!,
                    commonAssets: [{ id: "asset-cast", name: "林夏", assetId: "asset-cast", nodeId: "img-cast", storageKey: "image:cast", url: "blob:cast", voice: { id: "asset-voice", name: "林夏", assetId: "asset-voice" } }],
                },
            },
        };
        const existingImage: CanvasNodeData = {
            id: "img-cast", type: CanvasNodeType.Image, title: "林夏", position: { x: 0, y: 0 }, width: 120, height: 160,
            metadata: { assetId: "asset-cast", content: "blob:cast", storageKey: "image:cast", status: "success" },
        };
        const voice = { id: "asset-voice", title: "林夏音色", storageKey: "audio:lin", url: "blob:lin.mp3", mimeType: "audio/mpeg" };
        const result = materializeDirectorReferences({ nodes: [existingImage, withVoice], connections: [] }, [cast, voice]);
        const audio = result.nodes.find((node) => node.type === CanvasNodeType.Audio);
        expect(audio?.metadata).toMatchObject({ assetId: "asset-voice", storageKey: "audio:lin", content: "blob:lin.mp3" });
        expect(result.connections).toContainEqual(expect.objectContaining({ fromNodeId: audio?.id, toNodeId: "dir-1", kind: "input" }));
        expect(result.nodes.find((node) => node.id === "dir-1")?.metadata?.director?.commonAssets?.[0]?.voice).toMatchObject({
            assetId: "asset-voice", nodeId: audio?.id, storageKey: "audio:lin", url: "blob:lin.mp3",
        });
    });

    it("reuses an audio node that already holds the voice", () => {
        const withVoice: CanvasNodeData = {
            ...director,
            metadata: {
                director: {
                    ...director.metadata!.director!,
                    commonAssets: [{ id: "asset-cast", name: "林夏", storageKey: "image:cast", url: "blob:cast", voice: { id: "asset-voice", name: "林夏", assetId: "asset-voice" } }],
                },
            },
        };
        const existingAudio: CanvasNodeData = {
            id: "aud-lin", type: CanvasNodeType.Audio, title: "林夏音色", position: { x: 0, y: 0 }, width: 340, height: 120,
            metadata: { content: "blob:lin.mp3", storageKey: "audio:lin", status: "success" },
        };
        const voice = { id: "asset-voice", title: "林夏音色", storageKey: "audio:lin", url: "blob:lin.mp3" };
        const result = materializeDirectorReferences({ nodes: [existingAudio, withVoice], connections: [] }, [voice]);
        expect(result.nodes.filter((node) => node.type === CanvasNodeType.Audio)).toHaveLength(1);
        expect(result.connections).toEqual([expect.objectContaining({ fromNodeId: "aud-lin", toNodeId: "dir-1" })]);
    });
});
