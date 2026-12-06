# 触控板双指平移与刷新只接续不重提 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 触控板双指滑动平移画布；页面刷新后只接续查询原 ComfyUI 任务，绝不静默重新提交。

**Architecture:** 将触控板 `wheel` 判定抽成纯函数，普通滚动平移、捏合/`Ctrl|Meta` 缩放，再接到 `InfiniteCanvas.handleWheel`。刷新接续侧收紧 `isResumableGenerationJob`、补齐中断时文本槽 `jobId` 继承，并用纯函数收集仅 `resume` 任务，让自动恢复与横幅「一键恢复」不再走 `retry` fallback。

**Tech Stack:** TypeScript、React、Vitest（`web/`）、现有 ComfyUI resume/poll API。

## Global Constraints

- 触控板：普通双指滚动 = 平移；`ctrlKey` 捏合与 `Cmd/Ctrl + 滚轮` = 缩放；`[data-canvas-no-zoom]` 等浮层不拦截。
- 不改鼠标中键 / 空格拖拽 / 平移工具；不做触摸屏多指、不新增手势设置。
- 刷新自动恢复与横幅「一键恢复」：有 `jobId` 只 `intent: "resume"`；无 `jobId` 不 `submitJob`。
- `isResumableGenerationJob`：只要存在非空 `jobId` 即可接续。
- 用户主动「重新生成 / 再次生成」仍可新提交；Viewer 不触发自动恢复。
- 本轮不扩大导演台范围，除非审计发现会误提。
- 页面文案保持中文；重大可感知改动更新 `CHANGELOG.md` Unreleased 与 `docs/content/docs/progress/pending-test.mdx`。

## 文件

- Create: `web/src/lib/canvas/canvas-wheel.ts` — 触控板 wheel 动作判定。
- Create: `web/src/lib/canvas/__tests__/canvas-wheel.test.ts` — wheel 判定测试。
- Modify: `web/src/components/canvas/infinite-canvas.tsx` — `handleWheel` 接平移/缩放。
- Modify: `web/src/lib/canvas/canvas-generation-helpers.ts` — `isResumableGenerationJob`、`resetInterruptedGeneration`、新增 `collectInterruptedResumeTasks`。
- Modify: `web/src/lib/canvas/__tests__/canvas-generation-helpers.test.ts` — 对应单测。
- Modify: `web/src/pages/canvas/project.tsx` — 自动恢复与横幅只用 resume 列表；去掉会静默重提的 fallback。
- Audit（按需小改）: `web/src/services/api/comfyui.ts`、`image.ts`、`video.ts`、`audio.ts` 及已有 resume 测试。
- Modify: `CHANGELOG.md`、`docs/content/docs/progress/pending-test.mdx`（必要时核对 `todo.mdx`）。

---

### Task 1: 触控板 wheel 判定与画布接入

**Files:**
- Create: `web/src/lib/canvas/canvas-wheel.ts`
- Create: `web/src/lib/canvas/__tests__/canvas-wheel.test.ts`
- Modify: `web/src/components/canvas/infinite-canvas.tsx`

**Interfaces:**
- Consumes: 无（新建纯函数）。
- Produces:
  - `export type CanvasWheelAction = { type: "pan"; dx: number; dy: number } | { type: "zoom"; deltaY: number } | { type: "ignore" }`
  - `export function resolveCanvasWheelAction(input: { deltaX: number; deltaY: number; ctrlKey: boolean; metaKey: boolean; blocked: boolean }): CanvasWheelAction`
  - 约定：`blocked === true` → `ignore`；`ctrlKey || metaKey` → `zoom`（`deltaY` 原样传入）；否则 → `pan`，`dx = -deltaX`，`dy = -deltaY`。

- [ ] **Step 1: Write the failing test**

创建 `web/src/lib/canvas/__tests__/canvas-wheel.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { resolveCanvasWheelAction } from "@/lib/canvas/canvas-wheel";

describe("resolveCanvasWheelAction", () => {
    it("pans on ordinary trackpad scroll", () => {
        expect(resolveCanvasWheelAction({ deltaX: 12, deltaY: -40, ctrlKey: false, metaKey: false, blocked: false })).toEqual({
            type: "pan",
            dx: -12,
            dy: 40,
        });
    });

    it("zooms on pinch (ctrlKey) or cmd/ctrl mouse wheel", () => {
        expect(resolveCanvasWheelAction({ deltaX: 0, deltaY: -100, ctrlKey: true, metaKey: false, blocked: false })).toEqual({
            type: "zoom",
            deltaY: -100,
        });
        expect(resolveCanvasWheelAction({ deltaX: 0, deltaY: 80, ctrlKey: false, metaKey: true, blocked: false })).toEqual({
            type: "zoom",
            deltaY: 80,
        });
    });

    it("ignores wheels over no-zoom overlays", () => {
        expect(resolveCanvasWheelAction({ deltaX: 1, deltaY: 1, ctrlKey: false, metaKey: false, blocked: true })).toEqual({ type: "ignore" });
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && bun run test -- src/lib/canvas/__tests__/canvas-wheel.test.ts`

Expected: FAIL（模块不存在或 `resolveCanvasWheelAction` 未定义）

- [ ] **Step 3: Implement `canvas-wheel.ts`**

```ts
export type CanvasWheelAction =
    | { type: "pan"; dx: number; dy: number }
    | { type: "zoom"; deltaY: number }
    | { type: "ignore" };

export function resolveCanvasWheelAction(input: {
    deltaX: number;
    deltaY: number;
    ctrlKey: boolean;
    metaKey: boolean;
    blocked: boolean;
}): CanvasWheelAction {
    if (input.blocked) return { type: "ignore" };
    if (input.ctrlKey || input.metaKey) return { type: "zoom", deltaY: input.deltaY };
    return { type: "pan", dx: -input.deltaX, dy: -input.deltaY };
}
```

- [ ] **Step 4: Wire `InfiniteCanvas.handleWheel`**

在 `infinite-canvas.tsx` 顶部 import `resolveCanvasWheelAction`。将现有 `handleWheel` 替换为：

```ts
const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const blocked = Boolean(
        target?.closest("[data-canvas-no-zoom],.ant-modal,.ant-popover,.ant-dropdown,.ant-select-dropdown,.ant-picker-dropdown"),
    );
    const action = resolveCanvasWheelAction({
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        blocked,
    });
    if (action.type === "ignore") return;

    if (action.type === "pan") {
        onViewportChange({
            x: viewport.x + action.dx,
            y: viewport.y + action.dy,
            k: viewport.k,
        });
        return;
    }

    // zoom — keep existing pointer-anchored math, using action.deltaY
    const delta = -action.deltaY;
    const factor = Math.pow(1.1, delta / 100);
    const newScale = Math.min(Math.max(viewport.k * factor, 0.05), 5);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;
    const worldX = (mouseX - viewport.x) / viewport.k;
    const worldY = (mouseY - viewport.y) / viewport.k;

    onViewportChange({
        x: mouseX - worldX * newScale,
        y: mouseY - worldY * newScale,
        k: newScale,
    });
};
```

说明：容器上已有 `wheel` `preventDefault` 监听（`passive: false`），平移路径同样会阻止页面滚动；不要删除该 effect。

- [ ] **Step 5: Run tests**

Run: `cd web && bun run test -- src/lib/canvas/__tests__/canvas-wheel.test.ts`

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add web/src/lib/canvas/canvas-wheel.ts web/src/lib/canvas/__tests__/canvas-wheel.test.ts web/src/components/canvas/infinite-canvas.tsx
git commit -m "$(cat <<'EOF'
feat(canvas): pan viewport with trackpad two-finger scroll

EOF
)"
```

---

### Task 2: 中断标记与可接续判定

**Files:**
- Modify: `web/src/lib/canvas/canvas-generation-helpers.ts`
- Modify: `web/src/lib/canvas/__tests__/canvas-generation-helpers.test.ts`

**Interfaces:**
- Consumes: 现有 `resetInterruptedGeneration`、`isResumableGenerationJob`、`isInterruptedGenerationError`。
- Produces:
  - `isResumableGenerationJob(record?): boolean` → `Boolean(record?.jobId)`
  - `resetInterruptedGeneration`：文本槽继承根 `jobId`；节点/图/文在有 `jobId` 时写 `jobResumable: true`

- [ ] **Step 1: Update failing expectations first**

把 `describe("isResumableGenerationJob")` 改为：

```ts
describe("isResumableGenerationJob", () => {
    it("resumes whenever a jobId is present", () => {
        expect(isResumableGenerationJob({ jobId: "job-1", isTimeout: true })).toBe(true);
        expect(isResumableGenerationJob({ jobId: "job-1", jobResumable: true })).toBe(true);
        expect(isResumableGenerationJob({ jobId: "job-1" })).toBe(true);
        expect(isResumableGenerationJob({ isTimeout: true })).toBe(false);
        expect(isResumableGenerationJob(null)).toBe(false);
    });
});
```

在 `describe("resetInterruptedGeneration with jobId persistence")` 追加：

```ts
it("inherits root jobId to interrupted texts and marks resumable", () => {
    const node = makeNode(
        CanvasNodeType.Text,
        {
            status: "loading",
            jobId: "job-text-1",
            texts: [
                { id: "t1", content: "", status: "loading" },
                { id: "t2", content: "ok", status: "success" },
            ],
        },
        "text-interrupted",
    );
    const [reset] = resetInterruptedGeneration([node]);
    expect(reset.metadata?.status).toBe("error");
    expect(reset.metadata?.jobId).toBe("job-text-1");
    expect(reset.metadata?.jobResumable).toBe(true);
    expect(reset.metadata?.texts?.[0]).toMatchObject({
        status: "error",
        jobId: "job-text-1",
        jobResumable: true,
    });
    expect(reset.metadata?.texts?.[1].status).toBe("success");
    expect(reset.metadata?.texts?.[1].jobId).toBeUndefined();
});

it("marks interrupted images with inherited jobId as resumable", () => {
    const node = makeNode(
        CanvasNodeType.Image,
        {
            status: "loading",
            jobId: "job-456",
            images: [
                {
                    id: "img-1",
                    status: "loading",
                    content: "",
                    storageKey: "",
                    naturalWidth: 100,
                    naturalHeight: 100,
                    bytes: 0,
                    mimeType: "image/png",
                },
            ],
        },
        "node-interrupted",
    );
    const [reset] = resetInterruptedGeneration([node]);
    expect(reset.metadata?.jobResumable).toBe(true);
    expect(reset.metadata?.images?.[0]).toMatchObject({ jobId: "job-456", jobResumable: true });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd web && bun run test -- src/lib/canvas/__tests__/canvas-generation-helpers.test.ts -t "isResumableGenerationJob|jobId persistence|inherits root jobId to interrupted texts"`

Expected: FAIL（`jobId` only 仍为 false；文本无 `jobId`/`jobResumable`）

- [ ] **Step 3: Implement helpers**

将 `isResumableGenerationJob` 改为：

```ts
export function isResumableGenerationJob(record?: { jobId?: string; isTimeout?: boolean; jobResumable?: boolean } | null): boolean {
    return Boolean(record?.jobId);
}
```

更新 `resetInterruptedGeneration` 中断分支（保留其余结构）：

```ts
if (isInterrupted) {
    const rootJobId = node.metadata?.jobId;
    const markJob = (jobId?: string) => (jobId ? { jobId, jobResumable: true as const } : {});
    return {
        ...node,
        metadata: {
            ...node.metadata,
            status: "error" as const,
            errorDetails: i18n.t("canvas.generation.interrupted"),
            ...markJob(rootJobId),
            images: node.metadata.images?.map((image) =>
                image.status === "loading" || isInterruptedGenerationError(image.errorDetails)
                    ? {
                          ...image,
                          status: "error" as const,
                          errorDetails: i18n.t("canvas.generation.interrupted"),
                          ...markJob(image.jobId || rootJobId),
                      }
                    : image,
            ),
            texts: node.metadata.texts?.map((text) =>
                text.status === "loading" || isInterruptedGenerationError(text.errorDetails)
                    ? {
                          ...text,
                          status: "error" as const,
                          errorDetails: i18n.t("canvas.generation.interrupted"),
                          ...markJob(text.jobId || rootJobId),
                      }
                    : text,
            ),
        },
    };
}
```

注意：若 `CanvasNodeText` 类型尚无 `jobResumable`，在 `web/src/types/canvas.ts` 对应图片/文本 slot 与节点 metadata 上确认字段已存在或补充可选 `jobResumable?: boolean`（项目已有该字段用于图片/节点则复用，勿另起名字）。

- [ ] **Step 4: Run tests**

Run: `cd web && bun run test -- src/lib/canvas/__tests__/canvas-generation-helpers.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/canvas/canvas-generation-helpers.ts web/src/lib/canvas/__tests__/canvas-generation-helpers.test.ts web/src/types/canvas.ts
git commit -m "$(cat <<'EOF'
fix(canvas): treat any jobId as resumable after refresh interrupt

EOF
)"
```

---

### Task 3: 自动恢复与横幅只收集 resume 任务

**Files:**
- Modify: `web/src/lib/canvas/canvas-generation-helpers.ts`
- Modify: `web/src/lib/canvas/__tests__/canvas-generation-helpers.test.ts`
- Modify: `web/src/pages/canvas/project.tsx`

**Interfaces:**
- Consumes: `hasInterruptedGeneration`、`isInterruptedGenerationError`、节点 `metadata.jobId` / 图片 `jobId`。
- Produces:
  - `export type InterruptedResumeTask = { nodeId: string; imageId?: string }`
  - `export function collectInterruptedResumeTasks(nodes: CanvasNodeData[]): InterruptedResumeTask[]`
  - 规则：只处理 `hasInterruptedGeneration(node)` 的节点；若有中断图片槽，仅对带 `jobId`（槽或根）的图片产出 `{ nodeId, imageId }`；否则若节点根 `jobId` 存在产出 `{ nodeId }`；无 `jobId` 的中断项跳过。
- `handleBatchRetryInterrupted`：自动恢复与横幅 `onResumeAll` 改为基于 `collectInterruptedResumeTasks`，一律 `intent: "resume"`；删除（或停用）这两个入口的 `allowRetryFallback=true`。底部多选「重试中断」若保留用户主动重提，可继续对无 `jobId` 项走 `retry`，但横幅与自动恢复禁止。

- [ ] **Step 1: Write the failing test**

在 `canvas-generation-helpers.test.ts` import 中加入 `collectInterruptedResumeTasks`，并追加：

```ts
describe("collectInterruptedResumeTasks", () => {
    it("only returns resume targets that still have a jobId", () => {
        const withImageJob = makeNode(
            CanvasNodeType.Image,
            {
                status: "error",
                errorDetails: "页面刷新后生成已中断，请重新生成。",
                images: [
                    {
                        id: "img-ok",
                        status: "error",
                        errorDetails: "页面刷新后生成已中断，请重新生成。",
                        jobId: "job-img",
                        content: "",
                        storageKey: "",
                        naturalWidth: 1,
                        naturalHeight: 1,
                        bytes: 0,
                        mimeType: "image/png",
                    },
                    {
                        id: "img-miss",
                        status: "error",
                        errorDetails: "页面刷新后生成已中断，请重新生成。",
                        content: "",
                        storageKey: "",
                        naturalWidth: 1,
                        naturalHeight: 1,
                        bytes: 0,
                        mimeType: "image/png",
                    },
                ],
            },
            "img-node",
        );
        const withRootJob = makeNode(
            CanvasNodeType.Video,
            {
                status: "error",
                errorDetails: "页面刷新后生成已中断，请重新生成。",
                jobId: "job-video",
            },
            "video-node",
        );
        const withoutJob = makeNode(
            CanvasNodeType.Audio,
            {
                status: "error",
                errorDetails: "页面刷新后生成已中断，请重新生成。",
            },
            "audio-node",
        );

        expect(collectInterruptedResumeTasks([withImageJob, withRootJob, withoutJob])).toEqual([
            { nodeId: "img-node", imageId: "img-ok" },
            { nodeId: "video-node" },
        ]);
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && bun run test -- src/lib/canvas/__tests__/canvas-generation-helpers.test.ts -t "collectInterruptedResumeTasks"`

Expected: FAIL（函数未导出）

- [ ] **Step 3: Implement `collectInterruptedResumeTasks`**

在 `canvas-generation-helpers.ts` 靠近 `countInterruptedTasks` 处添加：

```ts
export type InterruptedResumeTask = { nodeId: string; imageId?: string };

export function collectInterruptedResumeTasks(nodes: CanvasNodeData[]): InterruptedResumeTask[] {
    const tasks: InterruptedResumeTask[] = [];
    for (const node of nodes) {
        if (!hasInterruptedGeneration(node)) continue;
        const interruptedImages = node.metadata?.images?.filter(
            (img) => img.status === "error" && isInterruptedGenerationError(img.errorDetails),
        );
        if (interruptedImages && interruptedImages.length > 0) {
            for (const img of interruptedImages) {
                if (img.jobId || node.metadata?.jobId) {
                    tasks.push({ nodeId: node.id, imageId: img.id });
                }
            }
            continue;
        }
        if (node.metadata?.jobId) {
            tasks.push({ nodeId: node.id });
        }
    }
    return tasks;
}
```

- [ ] **Step 4: Wire `project.tsx`**

1. Import `collectInterruptedResumeTasks`。
2. 将自动恢复 effect 改为：

```ts
useEffect(() => {
    if (!projectLoaded || autoResumeTriggered || isViewerRef.current) return;
    if (interruptedTaskCount > 0) {
        setAutoResumeTriggered(true);
        void (async () => {
            const resumeTargets = collectInterruptedResumeTasks(nodesRef.current);
            setIsResumingInterrupted(true);
            try {
                await Promise.allSettled(
                    resumeTargets.map((task) => {
                        const node = nodesRef.current.find((item) => item.id === task.nodeId);
                        if (!node) return Promise.resolve();
                        return Promise.resolve(handleRetryNode(node, task.imageId, "resume"));
                    }),
                );
            } finally {
                setIsResumingInterrupted(false);
            }
            setTimeout(() => {
                const remaining = countInterruptedTasks(nodesRef.current.filter(hasInterruptedGeneration));
                if (remaining > 0) setAutoResumeFailed(true);
            }, 500);
        })();
    }
}, [projectLoaded, autoResumeTriggered, interruptedTaskCount, handleRetryNode]);
```

3. 横幅：

```ts
onResumeAll={() => {
    const resumeTargets = collectInterruptedResumeTasks(nodesRef.current);
    void (async () => {
        setIsResumingInterrupted(true);
        try {
            await Promise.allSettled(
                resumeTargets.map((task) => {
                    const node = nodesRef.current.find((item) => item.id === task.nodeId);
                    if (!node) return Promise.resolve();
                    return Promise.resolve(handleRetryNode(node, task.imageId, "resume"));
                }),
            );
        } finally {
            setIsResumingInterrupted(false);
        }
    })();
}}
```

4. 简化或删除 `handleBatchRetryInterrupted` 的 `allowRetryFallback` 参数：  
   - 若底部工具栏 `onRetryInterrupted` 仍需「无 jobId 则用户主动 retry」，保留独立函数，例如仅工具栏调用时 `allowRetryFallback=true`；**横幅与自动恢复不得再传 `true`**。  
   - 最稳妥：自动/横幅改用上面的 `collectInterruptedResumeTasks` 路径；`handleBatchRetryInterrupted` 仅留给工具栏多选主动重试。

- [ ] **Step 5: Run tests**

Run: `cd web && bun run test -- src/lib/canvas/__tests__/canvas-generation-helpers.test.ts`

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add web/src/lib/canvas/canvas-generation-helpers.ts web/src/lib/canvas/__tests__/canvas-generation-helpers.test.ts web/src/pages/canvas/project.tsx
git commit -m "$(cat <<'EOF'
fix(canvas): auto-resume refresh interrupts without resubmit fallback

EOF
)"
```

---

### Task 4: 审计 API resume 路径（有 jobId 禁止 /prompt）

**Files:**
- Audit: `web/src/services/api/comfyui.ts`、`image.ts`、`video.ts`、`audio.ts`
- Test: `web/src/services/api/__tests__/comfyui.test.ts`、`audio-resume.test.ts`（及视频 resume 若已有）
- 仅在发现漏洞时修改实现

**Interfaces:**
- Consumes: 各生成入口的可选 `jobId`；已有 `if (!jobId) { submitJob... }` 分支。
- Produces: 保证带 `jobId` 的调用只 query/poll；测试断言不出现 `POST .../prompt`。

- [ ] **Step 1: Inventory**

搜索 `web/src/services/api` 内 `if (!jobId)` / `submitJob` / `jobId:` 传参路径，列出图/视/音/文四条 resume 入口。确认每条都已有「resume 不打 /prompt」测试；缺的补测。

- [ ] **Step 2: Add any missing failing test**

若视频或文本缺 resume 断言，在对应 `__tests__` 文件追加与 `audio-resume.test.ts` 同结构的用例：传入已有 `jobId`，`expect(.../prompt).toBe(false)`。

示例骨架（按实际导出函数名调整）：

```ts
it("resumes an existing job without posting /prompt", async () => {
    // mock history/queue success for existingJobId
    await requestWhatever({ ..., jobId: existingJobId, onProgress });
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/prompt"))).toBe(false);
});
```

- [ ] **Step 3: Run resume-related tests**

Run: `cd web && bun run test -- src/services/api/__tests__/audio-resume.test.ts src/services/api/__tests__/comfyui.test.ts -t "resume|existing job"`

Expected: PASS；若 FAIL，在对应 `request*` 中修复「有 jobId 仍 submit」的分支，再重跑。

- [ ] **Step 4: Spot-check jobId persistence on submit**

快速核对 `project.tsx` 里 `onProgress("submitted", { jobId })` 是否覆盖图/视/音/文/批量；若某路径提交成功却不写 `jobId`，补上与现有分支一致的 `setNodes` 更新（最小改动）。导演台本轮仅在确认会误提时才改。

- [ ] **Step 5: Commit（仅当有代码/测试变更）**

```bash
git add web/src/services/api
git commit -m "$(cat <<'EOF'
fix(api): harden resume paths so jobId never resubmits

EOF
)"
```

若审计无改动则跳过本 commit。

---

### Task 5: 文档与待测清单

**Files:**
- Modify: `CHANGELOG.md`
- Modify: `docs/content/docs/progress/pending-test.mdx`
- Check: `docs/content/docs/progress/todo.mdx`（无相关待办则不改）

- [ ] **Step 1: CHANGELOG**

在 `## Unreleased` 追加：

```md
+ [调整] 触控板双指滑动改为平移画布，捏合或 Cmd/Ctrl+滚轮仍缩放。
+ [修复] 页面刷新后中断任务只接续查询原 jobId，自动恢复与一键恢复不再静默重新提交。
```

- [ ] **Step 2: pending-test**

在 `docs/content/docs/progress/pending-test.mdx` 顶部「当前版本需验证」列表追加一条（中文）：

```md
- 触控板平移与刷新只接续：
  - 笔记本触控板双指上下左右滑动应平移画布；捏合应缩放；节点底部提示词面板内滚动不受影响。
  - 生成进行中刷新页面：有 jobId 的任务自动接续，开发者工具 Network 不应出现新的 `POST /prompt`；结果能拉回节点。
  - 无 jobId 的中断任务保持中断提示，不自动提交；仅手动「重新生成」才新提交。
  - 鼠标中键、空格拖拽、平移工具行为与改前一致。
```

- [ ] **Step 3: 核对 todo.mdx**

若无对应待办可勾除，保持不动。

- [ ] **Step 4: Commit**

```bash
git add CHANGELOG.md docs/content/docs/progress/pending-test.mdx
git commit -m "$(cat <<'EOF'
docs: note trackpad pan and resume-only refresh for pending test

EOF
)"
```

---

## Self-Review

1. **Spec coverage:** §1 手势 → Task 1；§2 jobId/文本继承/`isResumable` → Task 2；自动恢复与横幅禁 fallback → Task 3；API 禁 submit → Task 4；验收文档 → Task 5。非目标（触摸屏、设置项、取消服务端任务、导演台扩大）均未写入实现任务。
2. **Placeholders:** 无 TBD；测试与实现代码均为完整片段。
3. **Type consistency:** `resolveCanvasWheelAction` / `CanvasWheelAction`、`InterruptedResumeTask` / `collectInterruptedResumeTasks`、`isResumableGenerationJob` 在任务间命名一致。
