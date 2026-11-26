import { nanoid } from "nanoid";

import i18n from "@/i18n";
import { getNodeSpec, isRegisteredNodeType } from "@/lib/canvas/node-registry";
import { validateInputConnection } from "@/lib/canvas/canvas-node-geometry";
import { readDirectorProject, withDirectorRunSelection, type DirectorMedia } from "@/lib/canvas/director-desk";
import { CanvasNodeType, type CanvasConnection, type CanvasNodeData, type CanvasNodeMetadata, type CanvasNodeTypeId, type ViewportTransform } from "@/types/canvas";
import type { Asset } from "@/stores/use-asset-store";

export type CanvasAgentOp =
    | { type: "add_node"; id?: string; nodeType?: CanvasNodeTypeId; title?: string; position?: { x: number; y: number }; x?: number; y?: number; width?: number; height?: number; metadata?: CanvasNodeMetadata }
    | { type: "update_node"; id: string; patch?: Partial<CanvasNodeData>; metadata?: CanvasNodeMetadata }
    | { type: "delete_node"; id?: string; ids?: string[]; nodeType?: CanvasNodeTypeId }
    | { type: "delete_connections"; id?: string; ids?: string[]; all?: boolean }
    | { type: "connect_nodes"; id?: string; fromNodeId: string; toNodeId: string }
    | { type: "set_viewport"; viewport: ViewportTransform }
    | { type: "select_nodes"; ids: string[] }
    | { type: "run_generation"; nodeId: string; mode?: "text" | "image" | "video" | "audio"; prompt?: string }
    | { type: "run_director"; nodeId: string; shotIds?: string[] };

export type CanvasAgentSnapshot = {
    projectId: string;
    title: string;
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    selectedNodeIds: string[];
    viewport: ViewportTransform;
};

export function summarizeCanvasAgentOps(ops?: CanvasAgentOp[]) {
    const counts = (Array.isArray(ops) ? ops : []).reduce<Record<string, number>>((acc, op) => {
        if (!op?.type) return acc;
        acc[op.type] = (acc[op.type] || 0) + 1;
        return acc;
    }, {});
    return Object.entries(counts)
        .map(([type, count]) => `${opLabel(type)} ${count}`)
        .join("，");
}

export function applyCanvasAgentOps(snapshot: CanvasAgentSnapshot, ops?: CanvasAgentOp[]) {
    let nodes = snapshot.nodes;
    let connections = snapshot.connections;
    let selectedNodeIds = snapshot.selectedNodeIds;
    let viewport = snapshot.viewport;

    (Array.isArray(ops) ? ops : []).forEach((op, index) => {
        if (!op?.type) return;
        if (op.type === "add_node") {
            const nodeType = op.nodeType && isRegisteredNodeType(op.nodeType) ? op.nodeType : CanvasNodeType.Text;
            const spec = getNodeSpec(nodeType);
            const node: CanvasNodeData = {
                id: op.id || `${nodeType}-${Date.now()}-${index}`,
                type: nodeType,
                title: op.title || spec.title,
                position: op.position || { x: op.x ?? index * 36, y: op.y ?? index * 36 },
                width: op.width || spec.width,
                height: op.height || spec.height,
                metadata: { ...spec.metadata, ...op.metadata },
            };
            nodes = [...nodes, node];
            selectedNodeIds = [node.id];
        }
        if (op.type === "update_node") {
            if (!op.id) return;
            nodes = nodes.map((node) => (node.id === op.id ? { ...node, ...op.patch, metadata: { ...node.metadata, ...op.patch?.metadata, ...op.metadata } } : node));
        }
        if (op.type === "delete_node") {
            const ids = new Set(op.ids || (op.id ? [op.id] : op.nodeType ? nodes.filter((node) => node.type === op.nodeType).map((node) => node.id) : []));
            nodes = nodes.filter((node) => !ids.has(node.id));
            connections = connections.filter((conn) => !ids.has(conn.fromNodeId) && !ids.has(conn.toNodeId));
            selectedNodeIds = selectedNodeIds.filter((id) => !ids.has(id));
        }
        if (op.type === "delete_connections") {
            const ids = new Set(op.ids || (op.id ? [op.id] : []));
            connections = op.all ? [] : connections.filter((conn) => !ids.has(conn.id));
        }
        if (op.type === "connect_nodes") {
            if (!op.fromNodeId || !op.toNodeId) return;
            const connection = validateInputConnection(op.fromNodeId, op.toNodeId, nodes, connections);
            if (connection) connections = [...connections, { id: op.id || nanoid(), ...connection, kind: "input" }];
        }
        if (op.type === "set_viewport" && op.viewport) viewport = op.viewport;
        if (op.type === "select_nodes") selectedNodeIds = (op.ids || []).filter((id) => nodes.some((node) => node.id === id));
        if (op.type === "run_director" && op.shotIds?.length) {
            nodes = nodes.map((node) => {
                if (node.id !== op.nodeId || node.type !== CanvasNodeType.Director) return node;
                const director = withDirectorRunSelection(readDirectorProject(node.metadata?.director), op.shotIds);
                return { ...node, metadata: { ...node.metadata, director } };
            });
        }
    });

    return { ...snapshot, nodes, connections, selectedNodeIds, viewport };
}

function opLabel(type: string) {
    return i18n.t(`canvas.agentOps.${type}`, { defaultValue: type });
}

export type DirectorAssetSource = {
    id: string;
    title: string;
    storageKey?: string;
    url: string;
    width?: number;
    height?: number;
    mimeType?: string;
};

export function directorAssetSource(asset: Asset): DirectorAssetSource[] {
    if (asset.kind === "image") {
        return [{
            id: asset.id,
            title: asset.title,
            storageKey: asset.data.storageKey,
            url: asset.data.dataUrl || asset.coverUrl,
            width: asset.data.width,
            height: asset.data.height,
            mimeType: asset.data.mimeType,
        }];
    }
    if (asset.kind === "audio") {
        return [{
            id: asset.id,
            title: asset.title,
            storageKey: asset.data.storageKey,
            url: asset.data.url,
            mimeType: asset.data.mimeType,
        }];
    }
    return [];
}

/** 把导演台里尚未落盘的素材参考图变成图片节点，并连到导演台。画布上已有同一张图时直接复用。 */
export function materializeDirectorReferences(snapshot: Pick<CanvasAgentSnapshot, "nodes" | "connections">, assets: DirectorAssetSource[], hydrated = true) {
    let nodes = snapshot.nodes;
    let connections = snapshot.connections;
    const directors = snapshot.nodes.filter((node) => node.type === CanvasNodeType.Director && node.metadata?.director?.commonAssets?.some((asset) => pendingAsset(asset) || pendingAsset(asset.voice)));
    if (!directors.length) return { nodes, connections };
    if (!hydrated) throw new Error("素材库还在加载。");
    for (const director of directors) {
        const commonAssets = (director.metadata?.director?.commonAssets || []).map((slot, index) => {
            let next = slot;
            if (pendingAsset(next)) {
                const source = assets.find((asset) => asset.id === next.assetId);
                if (!source) throw new Error(`找不到素材「${next.name || next.assetId}」。`);
                let image = nodes.find((node) => node.type === CanvasNodeType.Image && imageMatchesAsset(node, source));
                if (!image) {
                    image = createReferenceImage(source, director, index);
                    nodes = [...nodes, image];
                } else if (image.metadata?.assetId !== source.id) {
                    const stamped = { ...image, metadata: { ...image.metadata, assetId: source.id } };
                    nodes = nodes.map((node) => node.id === image?.id ? stamped : node);
                    image = stamped;
                }
                if (!connections.some((connection) => connection.fromNodeId === image?.id && connection.toNodeId === director.id)) {
                    connections = [...connections, { id: nanoid(), fromNodeId: image.id, toNodeId: director.id, kind: "input" }];
                }
                next = { ...next, nodeId: image.id, storageKey: source.storageKey, url: source.url };
            }
            if (pendingAsset(next.voice)) {
                const source = assets.find((asset) => asset.id === next.voice?.assetId);
                if (!source) throw new Error(`找不到素材「${next.voice?.name || next.voice?.assetId}」。`);
                let audio = nodes.find((node) => node.type === CanvasNodeType.Audio && imageMatchesAsset(node, source));
                if (!audio) {
                    audio = createReferenceAudio(source, director, index);
                    nodes = [...nodes, audio];
                } else if (audio.metadata?.assetId !== source.id) {
                    const stamped = { ...audio, metadata: { ...audio.metadata, assetId: source.id } };
                    nodes = nodes.map((node) => node.id === audio?.id ? stamped : node);
                    audio = stamped;
                }
                if (!connections.some((connection) => connection.fromNodeId === audio?.id && connection.toNodeId === director.id)) {
                    connections = [...connections, { id: nanoid(), fromNodeId: audio.id, toNodeId: director.id, kind: "input" }];
                }
                next = { ...next, voice: { ...next.voice, id: next.voice?.id || source.id, name: next.voice?.name || source.title, nodeId: audio.id, storageKey: source.storageKey, url: source.url } };
            }
            return next;
        });
        nodes = nodes.map((node) => {
            const project = node.metadata?.director;
            if (node.id !== director.id || !project) return node;
            return { ...node, metadata: { ...node.metadata, director: { ...project, commonAssets } } };
        });
    }
    return { nodes, connections };
}

function pendingAsset(asset: DirectorMedia | undefined) {
    if (!asset) return false;
    return Boolean(asset.assetId) && !asset.storageKey && !asset.url;
}

function imageMatchesAsset(node: CanvasNodeData, source: DirectorAssetSource) {
    const metadata = node.metadata;
    if (!metadata) return false;
    if (metadata.assetId === source.id) return true;
    if (source.storageKey && metadata.storageKey === source.storageKey) return true;
    return Boolean(source.url && metadata.content === source.url);
}

function createReferenceAudio(source: DirectorAssetSource, director: CanvasNodeData, index: number): CanvasNodeData {
    return {
        id: `audio-${nanoid()}`,
        type: CanvasNodeType.Audio,
        title: source.title || "音色",
        position: { x: director.position.x - 388, y: director.position.y + index * 148 },
        width: 340,
        height: 120,
        metadata: { content: source.url, storageKey: source.storageKey, assetId: source.id, mimeType: source.mimeType, status: "success" },
    };
}

function createReferenceImage(source: DirectorAssetSource, director: CanvasNodeData, index: number): CanvasNodeData {
    const width = source.width && source.width > 0 ? source.width : 340;
    const height = source.height && source.height > 0 ? source.height : 240;
    const scale = Math.min(1, 320 / Math.max(width, height));
    const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
    return {
        id: `image-${nanoid()}`,
        type: CanvasNodeType.Image,
        title: source.title || "参考图",
        position: { x: director.position.x - size.width - 48, y: director.position.y + index * (size.height + 28) },
        width: size.width,
        height: size.height,
        metadata: { content: source.url, storageKey: source.storageKey, assetId: source.id, mimeType: source.mimeType, status: "success" },
    };
}
