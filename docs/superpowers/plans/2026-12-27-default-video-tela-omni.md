# 视频生成默认使用 Tela 全能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 画布新建视频节点、未指定模型的视频生成、视频工作台和配置页默认视频模型都使用 Tela 全能（`omni-video-tela`），并把本机已保存的旧 MiniMax 出厂默认迁过去。

**Architecture:** 抽出 `default-video-model` 纯函数，统一默认 ID、缺省回退、旧出厂默认迁移和视频模型合法性判断。配置 store 默认值与 persist `version: 3` 走这套函数。工作台和配置页改用画布同款 `VideoModelPicker`，Agent 工作台配置列出同一套视频模型 ID。

**Tech Stack:** TypeScript、React、Zustand persist、Vitest（`web/`）、现有 `VideoModelPicker` / `getModelProfile`。

## Global Constraints

- 默认全能模型 ID 必须是 `omni-video-tela`；默认首尾帧回退必须是 `frame-video-tela`。
- 已有 `modelId` 的画布节点不改写。
- MiniMax 仍可手动选择；persist 升到 version 3 之后，用户再选 MiniMax 必须保持 MiniMax。
- 只迁移旧出厂默认字符串：`builtin::MiniMax H3 全能视频`、`MiniMax H3 全能视频`、`builtin::MiniMax H3 首尾帧视频`、`MiniMax H3 首尾帧视频`。
- 不改 `getModelProfile("omni")` / `getModelProfile("omniVideo")` 当前指向 MiniMax 的分类别名。
- 不改 Tela / MiniMax 工作流内容、参考槽位上限或时长尺寸默认值。
- 不启动 `tela serve` / ComfyUI。
- 页面文案保持中文；可感知改动更新 `CHANGELOG.md` Unreleased 与 `docs/content/docs/progress/pending-test.mdx`。
- 所有终端命令加 `rtk` 前缀。工作目录默认 `/Users/wangfei/Desktop/comfy/infinite-canvas/web`。
- 未经用户明确要求，不要 `git commit`。

## 文件

- Create: `web/src/lib/video/default-video-model.ts` — 默认 ID、有效模型解析、旧默认迁移、视频模型合法性。
- Create: `web/src/lib/video/__tests__/default-video-model.test.ts` — 上述纯函数测试。
- Modify: `web/src/stores/use-config-store.ts` — `defaultConfig.videoModel`、persist version 3、merge 保留 Tela ID。
- Modify: `web/src/stores/__tests__/use-config-store.test.ts` — 默认值、迁移、过时模型回退。
- Modify: `web/src/constant/canvas.ts` — 新建视频节点默认 `modelId`。
- Create: `web/src/constant/__tests__/canvas-video-default.test.ts` — 新建节点默认模型。
- Modify: `web/src/components/canvas/canvas-node-prompt-panel.tsx` — 缺省回退与 `videoConfigPatch`。
- Modify: `web/src/components/canvas/canvas-config-node-panel.tsx` — 缺省回退与模式切换。
- Modify: `web/src/components/video-settings-panel.tsx` — 先读 `config.videoModel`，再按模式回退 Tela。
- Modify: `web/src/components/canvas/canvas-video-settings-popover.tsx` — 同上。
- Modify: `web/src/pages/video/index.tsx` — 工作台改用 `VideoModelPicker`，设置面板接收 `modelId`。
- Modify: `web/src/components/layout/app-config-modal.tsx` — 默认视频模型选择器与 `pickDefaultModel`。
- Create: `web/src/components/layout/__tests__/pick-default-video-model.test.ts` — 保存渠道后不把 Tela 冲回 MiniMax。
- Modify: `web/src/lib/agent/agent-site-tools.ts` — 工作台视频配置列出 Tela，当前模型名显示「Tela 全能」。
- Create: `web/src/lib/agent/__tests__/video-workbench-config.test.ts` — Agent 视频配置契约。
- Modify: `CHANGELOG.md`、`docs/content/docs/progress/pending-test.mdx`。

---

### Task 1: 默认视频模型纯函数

**Files:**
- Create: `web/src/lib/video/default-video-model.ts`
- Create: `web/src/lib/video/__tests__/default-video-model.test.ts`

**Interfaces:**
- Consumes: `getModelProfile` from `@/services/api/models`
- Produces:
  - `DEFAULT_VIDEO_OMNI_MODEL_ID = "omni-video-tela"`
  - `DEFAULT_VIDEO_FRAME_MODEL_ID = "frame-video-tela"`
  - `defaultVideoModelId(mode?: string): string`
  - `resolveEffectiveVideoModelId(input: { modelId?: string; videoMode?: string; videoModel?: string; model?: string }): string`
  - `migrateLegacyFactoryVideoModel(value: string | undefined): string | undefined`
  - `isKnownVideoModelValue(value: string | undefined): boolean`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import {
    DEFAULT_VIDEO_FRAME_MODEL_ID,
    DEFAULT_VIDEO_OMNI_MODEL_ID,
    defaultVideoModelId,
    isKnownVideoModelValue,
    migrateLegacyFactoryVideoModel,
    resolveEffectiveVideoModelId,
} from "@/lib/video/default-video-model";

describe("default video model", () => {
    it("defaults omni generation to Tela 全能", () => {
        expect(DEFAULT_VIDEO_OMNI_MODEL_ID).toBe("omni-video-tela");
        expect(defaultVideoModelId()).toBe("omni-video-tela");
        expect(defaultVideoModelId("omni")).toBe("omni-video-tela");
    });

    it("defaults frame fallback to Tela 首尾帧", () => {
        expect(DEFAULT_VIDEO_FRAME_MODEL_ID).toBe("frame-video-tela");
        expect(defaultVideoModelId("frame")).toBe("frame-video-tela");
    });

    it("prefers explicit modelId, then config.videoModel, then Tela fallback", () => {
        expect(resolveEffectiveVideoModelId({ modelId: "omni-video-minimax-h3-fp8", videoModel: "omni-video-tela" })).toBe("omni-video-minimax-h3-fp8");
        expect(resolveEffectiveVideoModelId({ videoModel: "omni-video-tela", videoMode: "omni" })).toBe("omni-video-tela");
        expect(resolveEffectiveVideoModelId({ videoMode: "omni" })).toBe("omni-video-tela");
        expect(resolveEffectiveVideoModelId({ videoMode: "frame" })).toBe("frame-video-tela");
    });

    it("migrates only legacy factory MiniMax defaults", () => {
        expect(migrateLegacyFactoryVideoModel("builtin::MiniMax H3 全能视频")).toBe("omni-video-tela");
        expect(migrateLegacyFactoryVideoModel("MiniMax H3 全能视频")).toBe("omni-video-tela");
        expect(migrateLegacyFactoryVideoModel("builtin::MiniMax H3 首尾帧视频")).toBe("frame-video-tela");
        expect(migrateLegacyFactoryVideoModel("MiniMax H3 首尾帧视频")).toBe("frame-video-tela");
        expect(migrateLegacyFactoryVideoModel("omni-video-minimax-h3-fp8")).toBe("omni-video-minimax-h3-fp8");
        expect(migrateLegacyFactoryVideoModel("omni-video-tela")).toBe("omni-video-tela");
    });

    it("treats Tela and MiniMax profile IDs as known video models", () => {
        expect(isKnownVideoModelValue("omni-video-tela")).toBe(true);
        expect(isKnownVideoModelValue("frame-video-tela")).toBe(true);
        expect(isKnownVideoModelValue("omni-video-minimax-h3-fp8")).toBe(true);
        expect(isKnownVideoModelValue("builtin::Qwen-Image-2.1")).toBe(false);
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `rtk bun run test -- src/lib/video/__tests__/default-video-model.test.ts`

Expected: FAIL，找不到 `@/lib/video/default-video-model`

- [ ] **Step 3: Write minimal implementation**

```ts
import { getModelProfile } from "@/services/api/models";

export const DEFAULT_VIDEO_OMNI_MODEL_ID = "omni-video-tela";
export const DEFAULT_VIDEO_FRAME_MODEL_ID = "frame-video-tela";

const LEGACY_FACTORY_VIDEO_DEFAULTS: Record<string, string> = {
    "builtin::MiniMax H3 全能视频": DEFAULT_VIDEO_OMNI_MODEL_ID,
    "MiniMax H3 全能视频": DEFAULT_VIDEO_OMNI_MODEL_ID,
    "builtin::MiniMax H3 首尾帧视频": DEFAULT_VIDEO_FRAME_MODEL_ID,
    "MiniMax H3 首尾帧视频": DEFAULT_VIDEO_FRAME_MODEL_ID,
};

export function defaultVideoModelId(mode?: string): string {
    return mode === "frame" ? DEFAULT_VIDEO_FRAME_MODEL_ID : DEFAULT_VIDEO_OMNI_MODEL_ID;
}

export function migrateLegacyFactoryVideoModel(value: string | undefined): string | undefined {
    if (!value) return value;
    return LEGACY_FACTORY_VIDEO_DEFAULTS[value] ?? value;
}

export function isKnownVideoModelValue(value: string | undefined): boolean {
    if (!value) return false;
    return getModelProfile(value)?.capability === "video";
}

export function resolveEffectiveVideoModelId(input: {
    modelId?: string;
    videoMode?: string;
    videoModel?: string;
    model?: string;
}): string {
    if (input.modelId) return input.modelId;
    const fromConfig = input.videoModel || input.model;
    if (fromConfig && isKnownVideoModelValue(fromConfig)) {
        return getModelProfile(fromConfig)!.id;
    }
    return defaultVideoModelId(input.videoMode);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `rtk bun run test -- src/lib/video/__tests__/default-video-model.test.ts`

Expected: PASS

---

### Task 2: 配置默认值与 persist 迁移

**Files:**
- Modify: `web/src/stores/use-config-store.ts`
- Modify: `web/src/stores/__tests__/use-config-store.test.ts`

**Interfaces:**
- Consumes: `DEFAULT_VIDEO_OMNI_MODEL_ID`, `migrateLegacyFactoryVideoModel`, `isKnownVideoModelValue`
- Produces: `defaultConfig.videoModel === "omni-video-tela"`；persist `version: 3`

- [ ] **Step 1: Write the failing tests**

在 `use-config-store.test.ts` 追加：

```ts
it("defaults videoModel to Tela 全能", () => {
    expect(defaultConfig.videoModel).toBe("omni-video-tela");
});

it("migrates persisted factory MiniMax video defaults to Tela", () => {
    const persistOptions = (useConfigStore as any).persist.getOptions();
    const migrated = persistOptions.migrate(
        { config: { ...defaultConfig, videoModel: "builtin::MiniMax H3 全能视频" } },
        2,
    );
    expect(migrated.config.videoModel).toBe("omni-video-tela");
});

it("does not rewrite an explicit MiniMax FP8 video model during migrate", () => {
    const persistOptions = (useConfigStore as any).persist.getOptions();
    const migrated = persistOptions.migrate(
        { config: { ...defaultConfig, videoModel: "omni-video-minimax-h3-fp8" } },
        2,
    );
    expect(migrated.config.videoModel).toBe("omni-video-minimax-h3-fp8");
});

it("keeps persisted Tela videoModel during merge", () => {
    const persistOptions = (useConfigStore as any).persist.getOptions();
    const merged = persistOptions.merge(
        { config: { ...defaultConfig, videoModel: "omni-video-tela" } },
        useConfigStore.getState(),
    );
    expect(merged.config.videoModel).toBe("omni-video-tela");
});
```

同时把现有断言改成新默认：

- `falls back to default models when persisted model references obsolete names`：`expect(merged.config.videoModel).toBe("omni-video-tela")`
- `persists all preferences fields across rehydration`：若测试仍写入 `builtin::MiniMax H3 全能视频`，version 3 之后应保持 MiniMax（这是手动选择）。把写入值改成 `omni-video-tela`，并断言回读仍是 `omni-video-tela`，避免和迁移动作搅在一起。

- [ ] **Step 2: Run tests to verify they fail**

Run: `rtk bun run test -- src/stores/__tests__/use-config-store.test.ts`

Expected: FAIL，`defaultConfig.videoModel` 仍是 `builtin::MiniMax H3 全能视频`

- [ ] **Step 3: Write minimal implementation**

在 `use-config-store.ts` 增加：

```ts
import {
    DEFAULT_VIDEO_OMNI_MODEL_ID,
    isKnownVideoModelValue,
    migrateLegacyFactoryVideoModel,
} from "@/lib/video/default-video-model";
```

改默认值：

```ts
videoModel: DEFAULT_VIDEO_OMNI_MODEL_ID,
```

`defaultConfig.models` 里可以继续保留 MiniMax 渠道模型名；本次不把 Tela 塞进 `COMFYUI_BUILTIN_DEFAULT_MODELS`。

persist：

```ts
version: 3,
migrate: (persistedState: any, version: number) => {
    if (version < 1) {
        return {
            ...persistedState,
            config: defaultConfig,
        };
    }
    if (version < 2 && persistedState?.config) {
        if (persistedState.config.videoSeconds === "6") {
            persistedState.config.videoSeconds = "5";
        }
    }
    if (version < 3 && persistedState?.config) {
        persistedState.config.videoModel = migrateLegacyFactoryVideoModel(persistedState.config.videoModel) || defaultConfig.videoModel;
    }
    return persistedState;
},
```

`merge` 的 `resolveOption` 在 capability 为 `"video"` 时，先接受 `isKnownVideoModelValue(value)` 的原始值：

```ts
const resolveOption = (value: string | undefined, fallback: string, capability: ModelCapability) => {
    if (capability === "video" && isKnownVideoModelValue(value)) {
        return value as string;
    }
    const normalized = normalizeModelOptionValue(value, channels);
    if (normalized && modelMatchesCapability({ ...config, channels }, normalized, capability)) {
        return normalized;
    }
    const fallbackNormalized = capability === "video" && isKnownVideoModelValue(fallback)
        ? fallback
        : normalizeModelOptionValue(fallback, channels);
    if (fallbackNormalized && modelMatchesCapability({ ...config, channels }, fallbackNormalized, capability)) {
        return fallbackNormalized;
    }
    const firstMatch = channels.flatMap((c) => c.models.filter((m) => m.capability === capability).map((m) => encodeChannelModel(c.id, m.name)))[0];
    return firstMatch || "";
};
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `rtk bun run test -- src/stores/__tests__/use-config-store.test.ts`

Expected: PASS

---

### Task 3: 配置页默认视频模型不被冲掉

**Files:**
- Modify: `web/src/components/layout/app-config-modal.tsx`
- Create: `web/src/components/layout/__tests__/pick-default-video-model.test.ts`

**Interfaces:**
- Consumes: `isKnownVideoModelValue`, `VideoModelPicker`
- Produces: `export function pickDefaultModel(config: AiConfig, capability: ModelCapability, current: string): string`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { pickDefaultModel } from "@/components/layout/app-config-modal";
import { defaultConfig } from "@/stores/use-config-store";

describe("pickDefaultModel video", () => {
    it("keeps Tela 全能 even though it is not a channel model name", () => {
        expect(pickDefaultModel(defaultConfig, "video", "omni-video-tela")).toBe("omni-video-tela");
    });

    it("keeps MiniMax channel defaults for image models", () => {
        expect(pickDefaultModel(defaultConfig, "image", "builtin::Qwen-Image-2.1")).toBe("builtin::Qwen-Image-2.1");
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `rtk bun run test -- src/components/layout/__tests__/pick-default-video-model.test.ts`

Expected: FAIL，`pickDefaultModel` 未导出，或 Tela 被冲成 MiniMax 渠道模型

- [ ] **Step 3: Write minimal implementation**

把 `pickDefaultModel` 改为 export，并在 video 分支保留已知视频模型：

```ts
export function pickDefaultModel(config: AiConfig, capability: ModelCapability, current: string) {
    if (capability === "video" && isKnownVideoModelValue(current)) {
        return current;
    }
    const options = selectableModelsByCapability(config, capability);
    const normalized = normalizeModelOptionValue(current, config.channels);
    return options.includes(normalized) ? normalized : options[0] || "";
}
```

配置页 video 能力改用 `VideoModelPicker`：

```tsx
{group.capability === "video" ? (
    <VideoModelPicker
        channelId={config.channelId || config.channels[0]?.id}
        modelId={config.videoModel}
        onChange={(_channelId, nextModelId) => updateConfig("videoModel", nextModelId)}
    />
) : (
    <ModelPicker config={config} value={config[group.modelKey]} onChange={(model) => updateConfig(group.modelKey, model)} capability={group.capability} fullWidth />
)}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `rtk bun run test -- src/components/layout/__tests__/pick-default-video-model.test.ts`

Expected: PASS

---

### Task 4: 画布新建节点与缺省回退

**Files:**
- Modify: `web/src/constant/canvas.ts`
- Create: `web/src/constant/__tests__/canvas-video-default.test.ts`
- Modify: `web/src/components/canvas/canvas-node-prompt-panel.tsx`
- Modify: `web/src/components/canvas/canvas-config-node-panel.tsx`
- Modify: `web/src/components/video-settings-panel.tsx`
- Modify: `web/src/components/canvas/canvas-video-settings-popover.tsx`

**Interfaces:**
- Consumes: `defaultVideoModelId`, `resolveEffectiveVideoModelId`, `DEFAULT_VIDEO_OMNI_MODEL_ID`
- Produces: 新建视频节点 `modelId: "omni-video-tela"`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { NODE_SPECS } from "@/constant/canvas";
import { CanvasNodeType } from "@/types/canvas";

describe("canvas video node defaults", () => {
    it("creates video nodes with Tela 全能", () => {
        expect(NODE_SPECS[CanvasNodeType.Video].metadata?.modelId).toBe("omni-video-tela");
        expect(NODE_SPECS[CanvasNodeType.Video].metadata?.videoMode).toBe("omni");
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `rtk bun run test -- src/constant/__tests__/canvas-video-default.test.ts`

Expected: FAIL，当前默认仍是 `omni-video-minimax-h3-fp8-4step-pdmd`

- [ ] **Step 3: Write minimal implementation**

`canvas.ts`：

```ts
metadata: { content: "", status: "idle", seconds: "5", modelId: "omni-video-tela", videoMode: "omni", size: "1280x736" },
```

所有缺省回退改用 helper，禁止再写死 MiniMax：

```ts
resolveEffectiveVideoModelId({
    modelId: node.metadata?.modelId,
    videoMode: node.metadata?.videoMode || config.videoMode,
    videoModel: config.videoModel,
    model: config.model,
})
```

`VideoSettingsPanel` / `CanvasVideoSettingsPopover`：

```ts
const effectiveModelId = resolveEffectiveVideoModelId({
    modelId,
    videoMode,
    videoModel: config?.videoModel,
    model: config?.model,
});
```

`videoConfigPatch` 在 `videoMode` 切换时：若调用方面板已经通过 `onParamChange` 写入了 Tela/MiniMax 的 `modelId`，这里不要再覆盖成 MiniMax。最小改法：`videoConfigPatch` 只返回 `{ videoMode: value }`，模型切换交给 `VideoSettingsPanel.handleSelectMode` 的 `onParamChange`。

`canvas-config-node-panel.tsx` 里工作流切换的非 Tela 回退，改为 `defaultVideoModelId(nextVideoMode)`。

- [ ] **Step 4: Run tests to verify they pass**

Run:

```bash
rtk bun run test -- src/constant/__tests__/canvas-video-default.test.ts src/lib/video/__tests__/default-video-model.test.ts src/components/canvas/__tests__/canvas-tool-prompt-panel.test.tsx
```

Expected: PASS

---

### Task 5: 视频工作台改用 VideoModelPicker

**Files:**
- Modify: `web/src/pages/video/index.tsx`
- Modify: `web/src/components/video-settings-panel.tsx`

**Interfaces:**
- Consumes: `VideoModelPicker`, `resolveEffectiveVideoModelId`
- Produces: 工作台 `videoModel` 读写模型 ID；设置面板收到当前 `modelId`

- [ ] **Step 1: Write the failing test**

在 `web/src/components/__tests__/video-model-picker.test.ts` 追加：

```ts
it("workbench default video model resolves to Tela 全能", () => {
    expect(getModelProfile("omni-video-tela")?.name).toBe("Tela 全能");
    expect(VIDEO_MODEL_PICKER_MODELS.map((model) => model.id)).toContain("omni-video-tela");
});
```

这条会先通过，因为它测的是已有清单。真正锁工作台接线的测试放到 Task 6 的 Agent 配置。本任务以页面改线和手工验收为主，同时补一条设置面板解析测试：

Create: `web/src/components/__tests__/video-settings-model-fallback.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { resolveEffectiveVideoModelId } from "@/lib/video/default-video-model";

describe("video settings model fallback", () => {
    it("uses config.videoModel before mode fallback", () => {
        expect(resolveEffectiveVideoModelId({ videoModel: "omni-video-tela", videoMode: "omni" })).toBe("omni-video-tela");
    });
});
```

- [ ] **Step 2: Run test to verify current helper still passes, then change the page**

Run: `rtk bun run test -- src/components/__tests__/video-settings-model-fallback.test.ts`

Expected: PASS（helper 已在 Task 1 完成）。若有人把工作台继续接到 MiniMax `ModelPicker`，Task 6 会失败。

- [ ] **Step 3: Write minimal implementation**

`pages/video/index.tsx` 的 `GenerationSettings`：

```tsx
import { VideoModelPicker } from "@/components/video-model-picker";
import { resolveEffectiveVideoModelId } from "@/lib/video/default-video-model";

function GenerationSettings({ config, model, updateConfig }: { config: AiConfig; model: string; updateConfig: UpdateAiConfig; openConfigDialog: (shouldPromptContinue?: boolean) => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { t } = useTranslation();
    const modelId = resolveEffectiveVideoModelId({ videoModel: model, videoMode: config.videoMode, model: config.model });

    return (
        <>
            <label className="col-span-2 block min-w-0 sm:col-span-1">
                <span className="mb-1.5 block text-sm font-semibold sm:mb-2 sm:text-base">{t("workbench.model")}</span>
                <VideoModelPicker
                    channelId={config.channelId || config.channels[0]?.id}
                    modelId={modelId}
                    onChange={(_channelId, nextModelId, profile) => {
                        updateConfig("videoModel", nextModelId);
                        updateConfig("videoMode", profile.category === "frameVideo" ? "frame" : "omni");
                    }}
                />
            </label>
            <div className="col-span-2">
                <VideoSettingsPanel
                    config={config}
                    modelId={modelId}
                    videoMode={config.videoMode === "frame" ? "frame" : "omni"}
                    onConfigChange={(key, value) => updateConfig(key, value)}
                    onParamChange={(patch) => {
                        if (patch.modelId) updateConfig("videoModel", patch.modelId);
                        if (patch.videoMode) updateConfig("videoMode", patch.videoMode);
                        if (patch.size) updateConfig("size", patch.size);
                        if (patch.seconds) updateConfig("videoSeconds", patch.seconds);
                    }}
                    theme={theme}
                    showTitle={false}
                    className="space-y-4"
                />
            </div>
        </>
    );
}
```

工作台生成继续走 `config.videoModel`。`getModelProfile("omni-video-tela")` 与 `getWorkflowForModelProfile("omni-video-tela")` 已能解析 Tela 全能工作流。

- [ ] **Step 4: Run related tests**

Run: `rtk bun run test -- src/components/__tests__/video-model-picker.test.ts src/components/__tests__/video-settings-model-fallback.test.ts src/services/api/models/__tests__/tela-dispatch.test.ts`

Expected: PASS

---

### Task 6: Agent 视频工作台配置包含 Tela

**Files:**
- Modify: `web/src/lib/agent/agent-site-tools.ts`
- Create: `web/src/lib/agent/__tests__/video-workbench-config.test.ts`

**Interfaces:**
- Consumes: `VIDEO_MODEL_PICKER_MODELS`, `getModelProfile`, `useConfigStore`
- Produces: `getVideoConfig()` 的 `current.modelName === "Tela 全能"`，`models` 含 `{ value: "omni-video-tela", label: "Tela 全能" }`

`getVideoConfig` 目前未导出。为测试，导出它：

```ts
export function getVideoConfig() { ... }
```

- [ ] **Step 1: Write the failing test**

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { getVideoConfig } from "@/lib/agent/agent-site-tools";
import { defaultConfig, useConfigStore } from "@/stores/use-config-store";

describe("workbench video config", () => {
    beforeEach(() => {
        useConfigStore.getState().setConfig({ ...defaultConfig, videoModel: "omni-video-tela" });
    });

    it("reports Tela 全能 as the current model and lists Tela options", () => {
        const config = getVideoConfig();
        expect(config.current.model).toBe("omni-video-tela");
        expect(config.current.modelName).toBe("Tela 全能");
        expect(config.models.map((item) => item.value)).toContain("omni-video-tela");
        expect(config.models.map((item) => item.label)).toContain("Tela 全能");
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `rtk bun run test -- src/lib/agent/__tests__/video-workbench-config.test.ts`

Expected: FAIL，`getVideoConfig` 未导出，或 `modelName` 仍是 `omni-video-tela` / 列表没有 Tela

- [ ] **Step 3: Write minimal implementation**

```ts
import { VIDEO_MODEL_PICKER_MODELS, getModelProfile } from "@/services/api/models";

export function getVideoConfig() {
    const { config } = useConfigStore.getState();
    const model = config.videoModel || config.model;
    const profile = getModelProfile(model);
    return {
        current: {
            model,
            modelName: profile?.name || modelOptionName(model),
            size: config.size || "1280x720",
            seconds: config.videoSeconds || "5",
            resolution: config.vquality || "720",
            generateAudio: config.videoGenerateAudio !== "false",
            watermark: config.videoWatermark === "true",
        },
        models: VIDEO_MODEL_PICKER_MODELS.map((item) => ({ value: item.id, label: item.name })),
        sizeOptions: videoSizeOptions,
        secondsOptions: videoSecondOptions,
        resolutionOptions: videoResolutionOptions,
    };
}
```

`runVideoWorkbench` 在写入 model 时，若 `isKnownVideoModelValue(input.model)`，直接 `updateConfig("videoModel", getModelProfile(input.model)!.id)`，不要先走会丢掉 Tela ID 的渠道名归一化。

- [ ] **Step 4: Run test to verify it passes**

Run: `rtk bun run test -- src/lib/agent/__tests__/video-workbench-config.test.ts`

Expected: PASS

---

### Task 7: 文档、全量相关测试与页面验收

**Files:**
- Modify: `CHANGELOG.md`
- Modify: `docs/content/docs/progress/pending-test.mdx`

- [ ] **Step 1: Update changelog and pending-test**

`CHANGELOG.md` Unreleased 追加：

```md
+ [调整] 画布新建视频节点、视频工作台和默认视频模型改为 Tela 全能；旧的 MiniMax 出厂默认会迁移到对应 Tela 模型。
```

`docs/content/docs/progress/pending-test.mdx` 顶部「当前版本需验证」追加：

```md
- 刷新后打开 `/video`，模型显示「Tela 全能」，可改选 MiniMax 或 Tela 首尾帧；画布新建视频节点默认为 Tela 全能；已选手动模型的旧节点保持不变。
```

- [ ] **Step 2: Run the related unit tests**

Run:

```bash
rtk bun run test -- src/lib/video/__tests__/default-video-model.test.ts src/stores/__tests__/use-config-store.test.ts src/constant/__tests__/canvas-video-default.test.ts src/components/layout/__tests__/pick-default-video-model.test.ts src/components/__tests__/video-model-picker.test.ts src/components/__tests__/video-settings-model-fallback.test.ts src/lib/agent/__tests__/video-workbench-config.test.ts src/services/api/models/__tests__/tela-dispatch.test.ts
```

Expected: PASS

- [ ] **Step 3: Browser verification**

本地画布已在 `http://127.0.0.1:3002/`。硬刷新后检查：

1. 打开 `/video`，模型显示「Tela 全能」，下拉能看到 Tela 首尾帧和 MiniMax。
2. 画布新建视频节点，模型为「Tela 全能」。
3. 当前画布上已选 Tela 的节点保持原样。
4. 配置页默认视频模型为「Tela 全能」。

---

## Spec coverage

- §1 默认值 → Task 1、2、4
- §2 工作台 → Task 5、6
- §3 配置页与 `pickDefaultModel` → Task 3
- §4 persist 迁移 → Task 2
- §5 测试 → Task 1–6
- 验收 → Task 7
