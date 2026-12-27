import type { WorkflowModelProfile } from "./types";
import { MINIMAX_H3_SIZES } from "./video-minimax-h3-omni";

/**
 * Tela 全能参考槽位（与 MiniMax H3 omni 契约对齐：9 图 / 3 视频 / 3 音频）
 */
const TELA_OMNI_SLOT_MAPPING = {
    prompt: "prompt",
    seed: "seed",
    images: "ref_image_01..09",
    videos: "ref_video_01..03",
    audios: "ref_audio_01..03",
    output: "output_video",
};

const TELA_FRAME_SLOT_MAPPING = {
    prompt: "prompt",
    seed: "seed",
    firstFrame: "first_frame",
    lastFrame: "last_frame",
    output: "output_video",
};

/**
 * Tela 全能参考视频（多图/音频/视频 → ComfyUI TelaRefPack → TelaVideoRender → tela serve）
 */
export const videoTelaOmniProfile: WorkflowModelProfile = {
    id: "omni-video-tela",
    name: "Tela 全能",
    capability: "video",
    protocol: "comfyui",
    category: "omniVideo",
    steps: 0,
    precision: "fp8",
    vramTier: "24GB",
    capabilityConfig: {
        version: 1,
        references: {
            promptMaxChars: 20000,
            minImages: 0,
            maxImages: 9,
            maskSupported: false,
            minVideos: 0,
            maxVideos: 3,
            maxAudios: 3,
        },
        size: {
            parameter: "size",
            values: MINIMAX_H3_SIZES,
            default: "736x1280",
            allowCustom: false,
        },
        duration: {
            selection: "range",
            min: 1,
            max: 15,
            step: 1,
            tags: [5, 10, 15],
            default: 5,
        },
        vram: {
            tier: "24GB",
            recommendedDuration: {
                min: 3,
                max: 5,
                description: "Tela serve INT8，推荐 24G 显存；支持最多 9 图 + 3 视频 + 3 音频",
            },
        },
        features: {
            remake: { supported: true, default: false },
            refmod: { supported: true, default: false },
            pins: { supported: true, default: false },
        },
    },
    slotMapping: TELA_OMNI_SLOT_MAPPING,
    description: "Tela (MiniMax-H3 C++/CUDA) 全能参考视频，经 ComfyUI TelaRefPack + TelaVideoRender → tela serve。",
    supportedTools: {
        faceRefine: false,
        depthVideo: false,
    },
};

/** @deprecated Use videoTelaOmniProfile — kept for alias resolution */
export const videoTelaOmniT2vProfile = videoTelaOmniProfile;
/** @deprecated Use videoTelaOmniProfile — kept for alias resolution */
export const videoTelaOmniI2vProfile = videoTelaOmniProfile;

/**
 * Tela 首尾帧插值视频
 */
export const videoTelaFrameProfile: WorkflowModelProfile = {
    id: "frame-video-tela",
    name: "Tela 首尾帧",
    capability: "video",
    protocol: "comfyui",
    category: "frameVideo",
    steps: 0,
    precision: "fp8",
    vramTier: "24GB",
    capabilityConfig: {
        version: 1,
        references: {
            promptMaxChars: 20000,
            minImages: 0,
            maxImages: 2,
            maskSupported: false,
            minVideos: 0,
            maxVideos: 0,
            maxAudios: 0,
        },
        size: {
            parameter: "size",
            values: MINIMAX_H3_SIZES,
            default: "736x1280",
            allowCustom: false,
        },
        duration: {
            selection: "range",
            min: 1,
            max: 15,
            step: 1,
            tags: [5, 10, 15],
            default: 5,
        },
        vram: {
            tier: "24GB",
            recommendedDuration: {
                min: 3,
                max: 5,
                description: "Tela serve 首尾帧插值，经 first_frame / last_frame → /v1/videos",
            },
        },
        features: {
            remake: { supported: true, default: false },
            refmod: { supported: true, default: false },
            pins: { supported: true, default: false },
        },
    },
    slotMapping: TELA_FRAME_SLOT_MAPPING,
    description: "Tela 首尾帧插值视频，TelaVideoRender first_frame/last_frame → tela serve。",
    supportedTools: {
        faceRefine: false,
        depthVideo: false,
    },
};

export const TELA_VIDEO_WORKFLOW_MODELS: WorkflowModelProfile[] = [
    videoTelaOmniProfile,
    videoTelaFrameProfile,
];

/**
 * Map canvas duration (seconds) to MiniMax-H3 lattice frames (always 5 + 17k).
 * Matches the H3 Comfy math: snap round(seconds*24) so wall-clock ≈ seconds at 24fps.
 */
export function telaFramesFromSeconds(seconds: number): number {
    const s = Number.isFinite(seconds) && seconds > 0 ? seconds : 5;
    const target = Math.max(5, Math.round(s * 24));
    return target + ((5 - (target % 17)) % 17);
}
