import { describe, expect, it } from "vitest";
import { dispatchComfyuiModelWorkflow, getModelProfile } from "@/services/api/models";
import { telaFramesFromSeconds } from "@/services/api/models/video-tela";
import omniWorkflow from "@/assets/workflows/tela_omni_api.json";
import frameWorkflow from "@/assets/workflows/tela_frame_api.json";

describe("telaFramesFromSeconds", () => {
    it("snaps to H3 lattice near wall-clock seconds at 24fps", () => {
        expect(telaFramesFromSeconds(5)).toBe(124);
        expect(telaFramesFromSeconds(10)).toBe(243);
        expect(telaFramesFromSeconds(15)).toBe(362);
        expect(telaFramesFromSeconds(10) / 24).toBeCloseTo(10.12, 1);
    });
});

describe("Tela dispatch bindings", () => {
    it("resolves channel-prefixed workflow ids to Tela profiles", () => {
        expect(getModelProfile("local-omni-video-tela")?.id).toBe("omni-video-tela");
        expect(getModelProfile("builtin-frame-video-tela")?.id).toBe("frame-video-tela");
    });

    it("maps duration/size/seed/advanced onto TelaVideoRender and prunes unused refs", () => {
        const profile = getModelProfile("omni-video-tela");
        expect(profile).toBeTruthy();
        const bound = dispatchComfyuiModelWorkflow(profile!, omniWorkflow as Record<string, unknown>, {
            prompt: "hello",
            width: 736,
            height: 1280,
            duration: 5,
            seed: 99,
            assetIds: ["a.png", "b.png"],
            audioAssetIds: ["a.wav"],
            remake: "on",
            refmod: "face:0.8:1",
            pins: "f0,none",
        }) as Record<string, { class_type?: string; inputs?: Record<string, unknown>; _meta?: { title?: string } }>;

        const render = Object.values(bound).find((n) => n.class_type === "TelaVideoRender");
        expect(render?.inputs?.prompt).toBe("hello");
        expect(render?.inputs?.size).toBe("736x1280");
        expect(render?.inputs?.frames).toBe(124);
        expect(render?.inputs?.frames).toBe(telaFramesFromSeconds(5));
        expect(render?.inputs?.seed).toBe(99);
        expect(render?.inputs?.remake).toBe("on");
        expect(render?.inputs?.refmod).toBe("face:0.8:1");
        expect(render?.inputs?.pins).toBe("f0,none");

        const titles = Object.values(bound).map((n) => n._meta?.title);
        expect(titles).toContain("ref_image_01");
        expect(titles).toContain("ref_image_02");
        expect(titles).not.toContain("ref_image_03");
        expect(titles).toContain("ref_audio_01");
        expect(titles).not.toContain("ref_audio_02");
        expect(titles).not.toContain("ref_video_01");
    });

    it("binds first/last frame workflow slots", () => {
        const profile = getModelProfile("frame-video-tela");
        const bound = dispatchComfyuiModelWorkflow(profile!, frameWorkflow as Record<string, unknown>, {
            prompt: "interp",
            width: 736,
            height: 1280,
            duration: 5,
            seed: 1,
            firstFrameAssetId: "first.png",
            lastFrameAssetId: "last.png",
        }) as Record<string, { class_type?: string; inputs?: Record<string, unknown>; _meta?: { title?: string } }>;

        const first = Object.values(bound).find((n) => n._meta?.title === "first_frame");
        const last = Object.values(bound).find((n) => n._meta?.title === "last_frame");
        expect(first?.inputs?.image).toBe("first.png");
        expect(last?.inputs?.image).toBe("last.png");
    });
});
