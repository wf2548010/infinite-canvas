import crypto from "node:crypto";

import type { ToolName } from "./schemas.js";
import { nextCanvasX } from "./tools.js";
import type { CanvasNode, CanvasNodeType, CanvasSnapshot } from "./types.js";

export type CanvasToolRequest = { name: "canvas_apply_ops"; input: Record<string, unknown> };

/** 将上层画布工具调用转换为前端可执行的批量操作。 */
export function buildCanvasToolRequest(name: ToolName, input: Record<string, unknown>, state: CanvasSnapshot | null): CanvasToolRequest {
    if (name === "canvas_apply_ops") return { name, input };
    if (name === "canvas_create_node") {
        const data = input as { nodeType: CanvasNodeType; title?: string; x?: number; y?: number; width?: number; height?: number; metadata?: Record<string, unknown> };
        return applyOps([{ type: "add_node", nodeType: data.nodeType, title: data.title, position: { x: data.x ?? nextCanvasX(state), y: data.y ?? 0 }, width: data.width, height: data.height, metadata: data.metadata }]);
    }
    if (name === "canvas_create_text_node") {
        const data = input as { text?: string; x?: number; y?: number; title?: string; width?: number; height?: number };
        return applyOps([textNodeOp(data, data.x ?? nextCanvasX(state), data.y ?? 0)]);
    }
    if (name === "canvas_create_text_nodes") {
        const data = input as { items: Array<{ text: string; title?: string; x?: number; y?: number; width?: number; height?: number }>; x?: number; y?: number; gap?: number; direction?: "row" | "column" };
        const x = Number(data.x ?? nextCanvasX(state));
        const y = Number(data.y ?? 0);
        const gap = Number(data.gap ?? 40);
        return applyOps(data.items.map((item, index) => textNodeOp(item, item.x ?? (data.direction === "row" ? x + index * (340 + gap) : x), item.y ?? (data.direction === "row" ? y : y + index * (240 + gap)))));
    }
    if (name === "canvas_create_image_prompt_flow") return applyOps(generationFlowOps({ ...input, mode: "image" }, state));
    if (name === "canvas_create_config_node") {
        const x = Number(input.x ?? nextCanvasX(state));
        const y = Number(input.y ?? 0);
        const configId = `config-${crypto.randomUUID()}`;
        const mode = generationMode(input.mode);
        const prompt = String(input.prompt || "");
        return applyOps([configNodeOp(configId, input, x, y), ...(input.autoRun ? [runGenerationOp(configId, mode, prompt)] : [])]);
    }
    if (name === "canvas_create_generation_flow") return applyOps(generationFlowOps(input, state));
    if (name === "canvas_generate_text" || name === "canvas_generate_image" || name === "canvas_generate_video" || name === "canvas_generate_audio") {
        return applyOps(generationFlowOps({ ...input, mode: name.replace("canvas_generate_", ""), autoRun: true }, state));
    }
    if (name === "canvas_update_node") {
        const data = input as { id: string; patch?: Record<string, unknown>; metadata?: Record<string, unknown> };
        return applyOps([{ type: "update_node", id: data.id, patch: data.patch, metadata: data.metadata }]);
    }
    if (name === "canvas_update_node_text") {
        const data = input as { id: string; text: string; title?: string };
        return applyOps([{ type: "update_node", id: data.id, patch: { ...(data.title ? { title: data.title } : {}) }, metadata: { content: data.text, status: "success" } }]);
    }
    if (name === "canvas_move_nodes") {
        const data = input as { items: Array<{ id: string; x?: number; y?: number; dx?: number; dy?: number }> };
        return applyOps(data.items.map((item) => {
            const current = findNode(state, item.id);
            return { type: "update_node", id: item.id, patch: { position: { x: item.x ?? ((current?.position.x || 0) + (item.dx || 0)), y: item.y ?? ((current?.position.y || 0) + (item.dy || 0)) } } };
        }));
    }
    if (name === "canvas_resize_node") {
        const data = input as { id: string; width: number; height: number; freeResize?: boolean };
        return applyOps([{ type: "update_node", id: data.id, patch: { width: data.width, height: data.height }, metadata: data.freeResize === undefined ? undefined : { freeResize: data.freeResize } }]);
    }
    if (name === "canvas_delete_nodes") return applyOps([{ type: "delete_node", ids: (input as { ids: string[] }).ids }]);
    if (name === "canvas_connect_nodes") {
        const data = input as { connections: Array<{ fromNodeId: string; toNodeId: string }> };
        return applyOps(data.connections.map((connection) => ({ type: "connect_nodes", ...connection })));
    }
    if (name === "canvas_select_nodes") return applyOps([{ type: "select_nodes", ids: (input as { ids: string[] }).ids }]);
    if (name === "canvas_set_viewport") return applyOps([{ type: "set_viewport", viewport: (input as { viewport: unknown }).viewport }]);
    if (name === "canvas_run_generation") {
        const data = input as { nodeId: string; mode?: string; prompt?: string };
        return applyOps([runGenerationOp(data.nodeId, generationMode(data.mode), data.prompt)]);
    }
    if (name === "canvas_director_apply") return applyOps(directorApplyOps(input, state));
    if (name === "canvas_director_generate") {
        const data = input as { nodeId?: string; shotIds?: string[] };
        return applyOps([{ type: "run_director", nodeId: data.nodeId || directorNodeId(state), shotIds: data.shotIds }]);
    }
    throw new Error(`未知工具：${name}`);
}

export function summarizeDirectorNodes(state: CanvasSnapshot | null, nodeId?: string) {
    const nodes = (state?.nodes || []).filter((node) => node.type === "director" && (!nodeId || node.id === nodeId));
    return { nodes: nodes.map((node) => ({ id: node.id, title: node.title, director: compactDirector(node.metadata?.director) })) };
}

/** 按最大边限制计算附件图片节点尺寸，并保持原始比例。 */
export function fitAttachmentNodeSize(width: number, height: number) {
    const scale = Math.min(1, 640 / width, 640 / height);
    return { width: width * scale, height: height * scale };
}

/** 创建统一的批量画布操作请求。 */
function applyOps(ops: unknown[]): CanvasToolRequest {
    return { name: "canvas_apply_ops", input: { ops } };
}

/** 创建文本节点操作。 */
function textNodeOp(input: { id?: string; text?: string; title?: string; width?: number; height?: number }, x: number, y: number) {
    return { type: "add_node", id: input.id, nodeType: "text", title: input.title, position: { x, y }, width: input.width, height: input.height, metadata: { content: input.text || "", status: "success", fontSize: 14 } };
}

/** 创建生成配置节点操作。 */
function configNodeOp(id: string, input: Record<string, unknown>, x: number, y: number) {
    const mode = generationMode(input.mode);
    const prompt = String(input.prompt || "");
    return {
        type: "add_node",
        id,
        nodeType: "config",
        title: String(input.title || generationTitle(mode)),
        position: { x, y },
        width: typeof input.width === "number" ? input.width : undefined,
        height: typeof input.height === "number" ? input.height : undefined,
        metadata: cleanRecord({
            generationMode: mode,
            composerContent: prompt,
            prompt,
            status: "idle",
            model: input.model,
            size: input.size,
            quality: input.quality,
            count: input.count,
            seconds: input.seconds,
            vquality: input.vquality,
            generateAudio: input.generateAudio,
            watermark: input.watermark,
            audioVoice: input.audioVoice,
            audioFormat: input.audioFormat,
            audioSpeed: input.audioSpeed,
            audioInstructions: input.audioInstructions,
        }),
    };
}

/** 创建包含提示词、配置节点和引用连线的生成流程。 */
function generationFlowOps(input: Record<string, unknown>, state: CanvasSnapshot | null) {
    const mode = generationMode(input.mode);
    const prompt = String(input.prompt || "");
    const x = Number(input.x ?? nextCanvasX(state));
    const y = Number(input.y ?? 0);
    const textId = `text-${crypto.randomUUID()}`;
    const configId = `config-${crypto.randomUUID()}`;
    const referenceNodeIds = Array.isArray(input.referenceNodeIds) ? input.referenceNodeIds.filter((id): id is string => typeof id === "string") : [];
    // When the prompt only @-mentions nodes already passed as references, reuse them instead of minting a duplicate text node.
    const mentionedIds = [...prompt.matchAll(/@\[node:([\w-]+)\]/g)].map((match) => match[1]);
    const reuseReferences = referenceNodeIds.length > 0 && mentionedIds.length > 0
        && mentionedIds.every((id) => referenceNodeIds.includes(id))
        && prompt.replace(/@\[node:[\w-]+\]/g, "").trim() === "";
    const tokens = reuseReferences ? referenceNodeIds.map((id) => `@[node:${id}]`) : [`@[node:${textId}]`, ...referenceNodeIds.map((id) => `@[node:${id}]`)];
    return [
        ...(reuseReferences ? [] : [textNodeOp({ id: textId, text: prompt, title: String(input.title || "提示词") }, x, y)]),
        configNodeOp(configId, { ...input, prompt: tokens.join("\n") }, x + 420, y),
        ...(reuseReferences ? [] : [{ type: "connect_nodes", fromNodeId: textId, toNodeId: configId }]),
        ...referenceNodeIds.map((fromNodeId) => ({ type: "connect_nodes", fromNodeId, toNodeId: configId })),
        { type: "select_nodes", ids: [configId] },
        ...(input.autoRun ? [runGenerationOp(configId, mode, tokens.join("\n"))] : []),
    ];
}

/** 创建触发节点生成的画布操作。 */
function runGenerationOp(nodeId: string, mode: "text" | "image" | "video" | "audio", prompt?: string) {
    return { type: "run_generation", nodeId, mode, prompt };
}

/** 将未知生成模式归一为画布支持的模式。 */
function generationMode(value: unknown): "text" | "image" | "video" | "audio" {
    return value === "text" || value === "video" || value === "audio" ? value : "image";
}

/** 获取生成模式对应的默认节点标题。 */
function generationTitle(mode: "text" | "image" | "video" | "audio") {
    if (mode === "text") return "文本生成";
    if (mode === "video") return "视频生成";
    if (mode === "audio") return "音频生成";
    return "图片生成";
}

/** 按节点 ID 查找当前画布节点。 */
function findNode(state: CanvasSnapshot | null, id: string): CanvasNode | undefined {
    return (state?.nodes || []).find((node) => node.id === id);
}

function directorNodeId(state: CanvasSnapshot | null) {
    const nodes = (state?.nodes || []).filter((node) => node.type === "director");
    const selected = nodes.filter((node) => state?.selectedNodeIds?.includes(node.id));
    const node = selected.length === 1 ? selected[0] : nodes.length === 1 ? nodes[0] : undefined;
    if (!node) throw new Error("请指定导演台节点。");
    return node.id;
}

function directorApplyOps(input: Record<string, unknown>, state: CanvasSnapshot | null) {
    const requestedId = typeof input.nodeId === "string" ? input.nodeId : "";
    const existing = requestedId ? findNode(state, requestedId) : undefined;
    if (requestedId && (!existing || existing.type !== "director")) throw new Error("找不到这个导演台节点。");
    const project = mergeDirectorProject(existing?.metadata?.director, input);
    const mode = project.mode === "fl2v" ? "fl2v" : "r2v";
    const asksForVoice = input.audioMode === "source" || (Array.isArray(input.references) && input.references.some((item) => item && typeof item === "object" && "voice" in (item as object)));
    if (mode === "fl2v" && asksForVoice) throw new Error("音色参考只用于参考生视频模式。");
    const references = directorReferences(input, state);
    if (references) {
        if (project.mode === "fl2v") throw new Error("共用参考图只用于参考生视频模式。");
        project.commonAssets = references.assets;
    }
    const title = project.title;
    const id = existing?.id || `director-${crypto.randomUUID()}`;
    const nodeOps = existing
        ? [{ type: "update_node", id, patch: { title }, metadata: { director: project } }]
        : [{ type: "add_node", id, nodeType: "director", title, position: { x: nextCanvasX(state), y: 0 }, metadata: { status: "idle", director: project } }, { type: "select_nodes", ids: [id] }];
    const connectOps = (references?.nodeIds || []).filter((fromNodeId) => !connected(state, fromNodeId, id)).map((fromNodeId) => ({ type: "connect_nodes", fromNodeId, toNodeId: id }));
    return [...nodeOps, ...connectOps];
}

function directorReferences(input: Record<string, unknown>, state: CanvasSnapshot | null) {
    if (!Array.isArray(input.references)) return undefined;
    if (input.references.length > 3) throw new Error("参考生视频最多使用 3 张共用参考图。");
    const seenImages = new Set<string>();
    const seenVoices = new Set<string>();
    const assets = input.references.map((item) => referenceAsset(item, state, seenImages, seenVoices));
    const nodeIds = assets.flatMap((asset) => {
        const row = asset as Record<string, unknown>;
        const voice = row.voice && typeof row.voice === "object" ? row.voice as Record<string, unknown> : undefined;
        return [row.nodeId, voice?.nodeId].filter((id): id is string => typeof id === "string" && Boolean(id));
    });
    return { assets, nodeIds };
}

function referenceAsset(item: unknown, state: CanvasSnapshot | null, seenImages: Set<string>, seenVoices: Set<string>) {
    const reference = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const name = stringOr(reference.name, "");
    if (!name) throw new Error("参考图需要名字。");
    const nodeId = typeof reference.nodeId === "string" ? reference.nodeId : "";
    const assetId = typeof reference.assetId === "string" ? reference.assetId : "";
    if (!nodeId && !assetId) throw new Error("参考图需要指定图片节点或素材。");
    const key = nodeId ? `node:${nodeId}` : `asset:${assetId}`;
    if (seenImages.has(key)) throw new Error("同一张参考图不能绑定两次。");
    seenImages.add(key);
    if (!nodeId) {
        const voiceInput = reference.voice && typeof reference.voice === "object" ? reference.voice as Record<string, unknown> : undefined;
        const voice = voiceInput ? voiceReference(voiceInput, name, state, seenVoices) : undefined;
        const asset = { id: assetId, name, assetId };
        return voice ? { ...asset, voice } : asset;
    }
    const node = findNode(state, nodeId);
    if (!node) throw new Error("找不到参考图节点。");
    if (node.type !== "image") throw new Error("参考图必须是图片节点。");
    const storageKey = typeof node.metadata?.storageKey === "string" ? node.metadata.storageKey : undefined;
    const url = typeof node.metadata?.content === "string" ? node.metadata.content : undefined;
    const asset = { id: node.id, name, nodeId: node.id, ...(storageKey ? { storageKey } : {}), ...(url ? { url } : {}) };
    const voiceInput = reference.voice && typeof reference.voice === "object" ? reference.voice as Record<string, unknown> : undefined;
    const voice = voiceInput ? voiceReference(voiceInput, name, state, seenVoices) : undefined;
    return voice ? { ...asset, voice } : asset;
}

function voiceReference(input: Record<string, unknown>, personName: string, state: CanvasSnapshot | null, seen: Set<string>) {
    const nodeId = typeof input.nodeId === "string" ? input.nodeId : "";
    const assetId = typeof input.assetId === "string" ? input.assetId : "";
    if (!nodeId && !assetId) throw new Error("音色需要指定音频节点或素材。");
    const key = nodeId ? `node:${nodeId}` : `asset:${assetId}`;
    if (seen.has(key)) throw new Error("同一条音频不能绑到两个人物。");
    seen.add(key);
    if (!nodeId) return { id: assetId, name: personName, assetId };
    const node = findNode(state, nodeId);
    if (!node || node.type !== "audio") throw new Error("音色必须是音频节点。");
    const storageKey = typeof node.metadata?.storageKey === "string" ? node.metadata.storageKey : undefined;
    const url = typeof node.metadata?.content === "string" ? node.metadata.content : undefined;
    return { id: node.id, name: node.title || personName, nodeId: node.id, ...(storageKey ? { storageKey } : {}), ...(url ? { url } : {}) };
}

function connected(state: CanvasSnapshot | null, fromNodeId: string, toNodeId: string) {
    return (state?.connections || []).some((connection) => connection.fromNodeId === fromNodeId && connection.toNodeId === toNodeId);
}

function mergeDirectorProject(raw: unknown, input: Record<string, unknown>) {
    const existing = raw && typeof raw === "object" ? raw as Record<string, any> : {};
    const mode = input.mode === "fl2v" || input.mode === "r2v" ? input.mode : existing.mode === "fl2v" ? "fl2v" : "r2v";
    const key = mode === "fl2v" ? "fl2v" : "r2v";
    const previous = Array.isArray(existing[key]) ? existing[key] : [];
    const shots = Array.isArray(input.shots)
        ? input.shots.map((shot, index) => directorShot(shot as Record<string, unknown>, index))
        : previous;
    const aspect = input.aspect === "9:16" || input.aspect === "16:9" ? input.aspect : existing.aspect === "9:16" ? "9:16" : "16:9";
    const megapixel = input.megapixel === "0.4" || input.megapixel === "0.5" || input.megapixel === "0.98" ? input.megapixel : existing.megapixel || "0.5";
    return {
        ...existing,
        title: stringOr(input.title, existing.title) || "导演台",
        mode,
        aspect,
        megapixel,
        commonPrompt: typeof input.commonPrompt === "string" ? input.commonPrompt : existing.commonPrompt || "",
        audioMode: input.audioMode === "source" || input.audioMode === "generate"
            ? input.audioMode
            : existing.audioMode === "source" ? "source" : "generate",
        [key]: shots,
    };
}

function directorShot(input: Record<string, unknown>, index: number) {
    const seconds = input.seconds === 10 || input.seconds === 15 ? input.seconds : 5;
    return {
        id: typeof input.id === "string" && input.id ? input.id : `shot-${index + 1}`,
        title: stringOr(input.title, "") || `分镜 ${String(index + 1).padStart(2, "0")}`,
        prompt: typeof input.prompt === "string" ? input.prompt : "",
        seconds,
        run: input.run !== false,
        status: "idle",
        continuity: index > 0 && input.continuity === true,
    };
}

function stringOr(value: unknown, fallback: unknown) {
    return typeof value === "string" && value.trim() ? value.trim() : typeof fallback === "string" ? fallback : "";
}

function compactDirector(raw: unknown) {
    if (!raw || typeof raw !== "object") return null;
    const project = raw as Record<string, any>;
    const shots = (value: unknown) => Array.isArray(value) ? value.map((shot) => ({
        id: shot?.id,
        title: shot?.title,
        prompt: shot?.prompt,
        seconds: shot?.seconds,
        run: shot?.run !== false,
        continuity: Boolean(shot?.continuity),
        status: shot?.status === "generated" ? "generated" : "idle",
        hasVideo: Boolean(shot?.videoStorageKey || shot?.videoUrl),
    })) : [];
    const references = Array.isArray(project.commonAssets) ? project.commonAssets.slice(0, 3).map((asset) => {
        const name = asset?.name || "";
        const nodeId = asset?.nodeId;
        const assetId = asset?.assetId;
        const ready = Boolean(asset?.storageKey || asset?.url);
        const voice = asset?.voice;
        const voiceSummary = voice ? {
            ...(voice.nodeId ? { nodeId: voice.nodeId } : {}),
            ...(voice.assetId ? { assetId: voice.assetId } : {}),
            ready: Boolean(voice.storageKey || voice.url),
        } : undefined;
        return { name, ...(nodeId ? { nodeId } : {}), ...(assetId ? { assetId } : {}), ready, ...(voiceSummary ? { voice: voiceSummary } : {}) };
    }) : [];
    return {
        title: project.title,
        mode: project.mode,
        aspect: project.aspect,
        megapixel: project.megapixel,
        commonPrompt: project.commonPrompt,
        busy: Boolean(project.busy),
        receipt: project.receipt || "",
        audioMode: project.audioMode === "source" ? "source" : "generate",
        references,
        r2v: shots(project.r2v),
        fl2v: shots(project.fl2v),
    };
}

/** 移除对象中未设置的生成参数。 */
function cleanRecord(value: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && item !== ""));
}
