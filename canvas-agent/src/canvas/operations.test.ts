import assert from "node:assert/strict";
import { test } from "node:test";

import { buildCanvasToolRequest, summarizeDirectorNodes } from "./operations.js";

function opsOf(name: Parameters<typeof buildCanvasToolRequest>[0], input: Record<string, unknown>) {
    const request = buildCanvasToolRequest(name, input, null);
    return (request.input as { ops: Array<Record<string, any>> }).ops;
}

test("generation flow reuses referenced nodes when the prompt only mentions them", () => {
    const ops = opsOf("canvas_generate_image", { prompt: "@[node:text-1]", referenceNodeIds: ["text-1"], title: "Flow", autoRun: true });
    const addedTextNodes = ops.filter((op) => op.type === "add_node" && op.nodeType === "text");
    const config = ops.find((op) => op.type === "add_node" && op.nodeType === "config");
    const runs = ops.filter((op) => op.type === "run_generation");
    assert.equal(addedTextNodes.length, 0);
    assert.equal(ops.filter((op) => op.type === "connect_nodes" && op.fromNodeId === "text-1" && String(op.toNodeId).startsWith("config-")).length, 1);
    assert.match(String(config?.metadata?.prompt), /^@\[node:text-1\]$/);
    assert.equal(runs.length, 1);
});

test("generation flow still creates a prompt node for prose prompts", () => {
    const ops = opsOf("canvas_generate_image", { prompt: "a cat on a roof", referenceNodeIds: ["text-1"], autoRun: true });
    assert.equal(ops.filter((op) => op.type === "add_node" && op.nodeType === "text").length, 1);
    const config = ops.find((op) => op.type === "add_node" && op.nodeType === "config");
    assert.match(String(config?.metadata?.prompt), /@\[node:text-/);
});

test("canvas_generate_audio creates an audio generation flow with run_generation", () => {
    const ops = opsOf("canvas_generate_audio", { prompt: "轻快的钢琴曲", autoRun: true });
    const config = ops.find((op) => op.type === "add_node" && op.nodeType === "config");
    const runs = ops.filter((op) => op.type === "run_generation");
    assert.equal(String(config?.metadata?.generationMode), "audio");
    assert.equal(runs.length, 1);
    assert.equal(runs[0].mode, "audio");
});

test("canvas_generate_image still produces run_generation", () => {
    const ops = opsOf("canvas_generate_image", { prompt: "a dog", autoRun: true });
    assert.ok(ops.some((op) => op.type === "run_generation"));
});

test("canvas_director_apply creates a director node from shots", () => {
    const ops = opsOf("canvas_director_apply", {
        title: "雨夜",
        mode: "r2v",
        shots: [
            { title: "撑伞", prompt: "走进雨里", seconds: 5 },
            { title: "回头", prompt: "在路灯下回头", seconds: 10, continuity: true },
        ],
    });
    const added = ops.find((op) => op.type === "add_node");
    assert.equal(added?.nodeType, "director");
    assert.equal(added?.title, "雨夜");
    assert.equal(added?.metadata?.director?.r2v?.length, 2);
    assert.equal(added?.metadata?.director?.r2v?.[1]?.continuity, true);
    assert.equal(added?.metadata?.director?.r2v?.[1]?.seconds, 10);
});

test("canvas_director_apply updates the existing director node", () => {
    const request = buildCanvasToolRequest("canvas_director_apply", { nodeId: "dir-1", commonPrompt: "保持短发" }, {
        nodes: [{ id: "dir-1", type: "director", title: "雨夜", position: { x: 0, y: 0 }, width: 340, height: 168, metadata: { director: { title: "雨夜", mode: "r2v", r2v: [{ id: "s1", title: "撑伞", prompt: "走", seconds: 5, run: true }] } } }],
    });
    const ops = (request.input as { ops: Array<Record<string, any>> }).ops;
    assert.equal(ops[0].type, "update_node");
    assert.equal(ops[0].id, "dir-1");
    assert.equal(ops[0].metadata.director.commonPrompt, "保持短发");
    assert.equal(ops[0].metadata.director.r2v[0].id, "s1");
});

test("canvas_director_generate asks the page to start that director node", () => {
    const ops = opsOf("canvas_director_generate", { nodeId: "dir-1", shotIds: ["s2"] });
    assert.deepEqual(ops, [{ type: "run_director", nodeId: "dir-1", shotIds: ["s2"] }]);
});

const castNode = { id: "img-cast", type: "image", title: "林夏", position: { x: 0, y: 0 }, width: 100, height: 100, metadata: { storageKey: "image:cast", content: "blob:cast" } };
const streetNode = { id: "img-street", type: "image", title: "街道", position: { x: 0, y: 200 }, width: 100, height: 100, metadata: { storageKey: "image:street", content: "blob:street" } };

test("canvas_director_apply binds named canvas images and connects them once", () => {
    const request = buildCanvasToolRequest("canvas_director_apply", {
        nodeId: "dir-1",
        references: [
            { name: "林夏", nodeId: "img-cast" },
            { name: "雨夜街道", nodeId: "img-street" },
        ],
    }, {
        nodes: [
            castNode,
            streetNode,
            { id: "dir-1", type: "director", title: "雨夜", position: { x: 400, y: 0 }, width: 340, height: 168, metadata: { director: { title: "雨夜", mode: "r2v", r2v: [{ id: "s1", title: "撑伞", prompt: "走", seconds: 5, run: true }] } } },
        ],
        connections: [{ id: "c1", fromNodeId: "img-street", toNodeId: "dir-1", kind: "input" }],
    });
    const ops = (request.input as { ops: Array<Record<string, any>> }).ops;
    assert.equal(ops[0].type, "update_node");
    assert.deepEqual(ops[0].metadata.director.commonAssets, [
        { id: "img-cast", name: "林夏", nodeId: "img-cast", storageKey: "image:cast", url: "blob:cast" },
        { id: "img-street", name: "雨夜街道", nodeId: "img-street", storageKey: "image:street", url: "blob:street" },
    ]);
    assert.equal(ops.filter((op) => op.type === "add_node").length, 0);
    assert.deepEqual(ops.filter((op) => op.type === "connect_nodes"), [{ type: "connect_nodes", fromNodeId: "img-cast", toNodeId: "dir-1" }]);
});

test("canvas_director_apply records an asset reference without creating a duplicate image node", () => {
    const ops = opsOf("canvas_director_apply", {
        references: [{ name: "林夏", assetId: "asset-cast" }],
    });
    const added = ops.find((op) => op.type === "add_node" && op.nodeType === "director");
    assert.deepEqual(added?.metadata?.director?.commonAssets, [{ id: "asset-cast", name: "林夏", assetId: "asset-cast" }]);
    assert.equal(ops.some((op) => op.nodeType === "image"), false);
});

test("canvas_director_apply rejects more than three shared references", () => {
    assert.throws(() => opsOf("canvas_director_apply", {
        references: [
            { name: "甲", assetId: "a" },
            { name: "乙", assetId: "b" },
            { name: "丙", assetId: "c" },
            { name: "丁", assetId: "d" },
        ],
    }), /3/);
});

test("canvas_director_apply rejects a reference that is not an image node", () => {
    assert.throws(() => buildCanvasToolRequest("canvas_director_apply", {
        references: [{ name: "说明", nodeId: "note-1" }],
    }, {
        nodes: [{ id: "note-1", type: "text", title: "说明", position: { x: 0, y: 0 }, width: 100, height: 100 }],
    }), /图片节点/);
});

const voiceNode = { id: "aud-lin", type: "audio", title: "林夏音色", position: { x: 0, y: 0 }, width: 100, height: 40, metadata: { storageKey: "audio:lin", content: "blob:lin.mp3" } };

test("canvas_director_apply binds a voice sample and keeps its slot", () => {
    const request = buildCanvasToolRequest("canvas_director_apply", {
        nodeId: "dir-1",
        audioMode: "source",
        references: [{ name: "林夏", nodeId: "img-cast", voice: { nodeId: "aud-lin" } }],
    }, {
        nodes: [castNode, voiceNode, { id: "dir-1", type: "director", title: "雨夜", position: { x: 400, y: 0 }, width: 340, height: 168, metadata: { director: { title: "雨夜", mode: "r2v", audioMode: "generate", r2v: [] } } }],
        connections: [],
    });
    const ops = (request.input as { ops: Array<Record<string, any>> }).ops;
    assert.equal(ops[0].metadata.director.audioMode, "source");
    assert.deepEqual(ops[0].metadata.director.commonAssets[0].voice, {
        id: "aud-lin", name: "林夏音色", nodeId: "aud-lin", storageKey: "audio:lin", url: "blob:lin.mp3",
    });
    assert.deepEqual(ops.filter((op) => op.type === "connect_nodes").map((op) => op.fromNodeId).sort(), ["aud-lin", "img-cast"]);
});

test("canvas_director_apply records a library voice without creating an audio node", () => {
    const ops = opsOf("canvas_director_apply", {
        references: [{ name: "林夏", assetId: "asset-cast", voice: { assetId: "asset-voice" } }],
    });
    const added = ops.find((op) => op.type === "add_node" && op.nodeType === "director");
    assert.deepEqual(added?.metadata?.director?.commonAssets[0].voice, { id: "asset-voice", name: "林夏", assetId: "asset-voice" });
    assert.equal(ops.some((op) => op.nodeType === "audio"), false);
});

test("canvas_director_apply rejects a voice that is not an audio node", () => {
    assert.throws(() => buildCanvasToolRequest("canvas_director_apply", {
        references: [{ name: "林夏", nodeId: "img-cast", voice: { nodeId: "img-cast" } }],
    }, { nodes: [castNode] }), /音频节点/);
});

test("canvas_director_apply rejects the same voice on two people", () => {
    assert.throws(() => buildCanvasToolRequest("canvas_director_apply", {
        references: [
            { name: "林夏", nodeId: "img-cast", voice: { nodeId: "aud-lin" } },
            { name: "周晚", nodeId: "img-street", voice: { nodeId: "aud-lin" } },
        ],
    }, { nodes: [castNode, streetNode, voiceNode] }), /同一条音频/);
});

test("canvas_director_apply keeps the saved audio mode when the field is omitted", () => {
    const request = buildCanvasToolRequest("canvas_director_apply", { nodeId: "dir-1", commonPrompt: "保持短发" }, {
        nodes: [{ id: "dir-1", type: "director", title: "雨夜", position: { x: 0, y: 0 }, width: 100, height: 100, metadata: { director: { title: "雨夜", mode: "r2v", audioMode: "source", commonAssets: [{ name: "林夏", voice: { name: "林夏", assetId: "asset-voice" } }], r2v: [{ id: "s1", title: "撑伞", prompt: "走", seconds: 5, run: true }] } } }],
    });
    const director = (request.input as { ops: Array<Record<string, any>> }).ops[0].metadata.director;
    assert.equal(director.audioMode, "source");
    assert.equal(director.commonAssets[0].voice.assetId, "asset-voice");
});

test("canvas_director_apply rejects voice input while in first-last mode", () => {
    assert.throws(() => buildCanvasToolRequest("canvas_director_apply", {
        nodeId: "dir-1",
        audioMode: "source",
    }, {
        nodes: [{ id: "dir-1", type: "director", title: "雨夜", position: { x: 0, y: 0 }, width: 100, height: 100, metadata: { director: { title: "雨夜", mode: "fl2v", fl2v: [] } } }],
    }), /音色参考只用于参考生视频模式/);
});

test("canvas_director_apply rejects reference voice while in first-last mode", () => {
    assert.throws(() => buildCanvasToolRequest("canvas_director_apply", {
        nodeId: "dir-1",
        references: [{ name: "林夏", assetId: "asset-cast", voice: { assetId: "asset-voice" } }],
    }, {
        nodes: [{ id: "dir-1", type: "director", title: "雨夜", position: { x: 0, y: 0 }, width: 100, height: 100, metadata: { director: { title: "雨夜", mode: "fl2v", fl2v: [] } } }],
    }), /音色参考只用于参考生视频模式/);
});

test("canvas_director_get reports the voice binding and audio mode", () => {
    const summary = summarizeDirectorNodes({
        nodes: [{
            id: "dir-1", type: "director", title: "雨夜", position: { x: 0, y: 0 }, width: 100, height: 100,
            metadata: { director: { title: "雨夜", mode: "r2v", audioMode: "source", commonAssets: [{ name: "林夏", nodeId: "img-cast", storageKey: "image:cast", voice: { name: "林夏", nodeId: "aud-lin", storageKey: "audio:lin" } }], r2v: [] } },
        }],
    } as never);
    const director = (summary as { nodes: Array<{ director: { audioMode: string; references: Array<{ voice?: { nodeId: string; ready: boolean } }> } }> }).nodes[0].director;
    assert.equal(director.audioMode, "source");
    assert.deepEqual(director.references[0].voice, { nodeId: "aud-lin", ready: true });
});
