# 触控板双指平移与刷新只接续不重提

日期：2026-12-06  
状态：用户已确认，进入实现计划

## 背景

无限画布桌面端触控板双指滑动目前走 `wheel` 缩放，无法像 Figma 那样平移画布。页面刷新后虽有中断任务自动恢复，但仍存在无 `jobId` 时 fallback 重提、文本槽未继承 `jobId`、可接续判定过严等问题，可能再次向 ComfyUI `/prompt` 提交新任务。

## 目标

1. **触控板双指滑动平移画布**：普通双指滚动平移；捏合（`ctrlKey` wheel）与 `Cmd/Ctrl + 滚轮` 继续缩放。
2. **刷新只接续、绝不重提**：有 `jobId` 时自动 `query/poll` 原任务；无 `jobId` 或任务丢失时保持中断提示，禁止静默 `submitJob`。用户主动「重新生成」才允许新提交。

## 非目标

- 触摸屏多指手势
- 新手势偏好设置项
- 刷新时取消服务端任务
- 改变鼠标中键 / 空格拖拽 / 平移工具行为
- 改变 Viewer 只读模式（不触发自动恢复）

## §1 触控板手势

改动文件：`web/src/components/canvas/infinite-canvas.tsx` 的 `handleWheel`。

| 输入 | 行为 |
|------|------|
| 普通 `wheel`（双指滑动，`deltaX` / `deltaY`） | 平移：`viewport.x/y += -delta` |
| `ctrlKey === true` 的 `wheel`（触控板捏合） | 缩放（保留指针锚点逻辑） |
| `Cmd/Ctrl + 滚轮`（外接鼠标） | 缩放 |
| 命中 `[data-canvas-no-zoom]` 等浮层 | 不拦截，交给面板滚动 |

平移与缩放路径均 `preventDefault`，避免带动浏览器页面滚动。空格拖拽、中键、平移工具逻辑不变。

## §2 刷新只接续查询

### 目标行为

- 刷新后有 `jobId` → 自动接续查询/轮询原任务
- 无 `jobId` 或服务端任务已丢失 → 保持中断态并提示，绝不静默 `submitJob`
- 用户主动点「重新生成 / 再次生成」才允许新提交（可换新种子）

### 漏洞与修复

1. **`resetInterruptedGeneration`**（`canvas-generation-helpers.ts`）  
   - 图片槽已继承根 `jobId`；**文本槽补齐同样继承**  
   - 凡带 `jobId` 的中断任务写入 `jobResumable: true`

2. **`isResumableGenerationJob`**  
   - 刷新中断常只有 `jobId`、没有 `isTimeout`  
   - 约定改为：只要存在非空 `jobId` 即判定可接续（`Boolean(record?.jobId)`）  
   - `resetInterruptedGeneration` 仍写入 `jobResumable: true` 作为持久化冗余标记，供调试与旧数据兼容，但不作为接续门槛  
   - 保证节点按钮与批量恢复不会把可接续任务误判为 `retry`

3. **自动恢复 / 横幅「一键恢复」**（`project.tsx`）  
   - 去掉 `allowRetryFallback` 导致的自动重提  
   - 无 `jobId` 只提示手动重新生成；有 `jobId` 严格 `intent: "resume"`

4. **API 层**（`comfyui.ts` / `image.ts` / `video.ts` / `audio.ts`）  
   - 传入 `jobId` 时只走 `resumeTask` / poll，禁止 `submitJob`  
   - 用测试断言 resume 路径不调用 `/prompt`

5. **`jobId` 落盘**  
   - 核对图/视/音/文/批量图/`onProgress("submitted")` 是否都及时写入并持久化  
   - 导演台若已有独立接续逻辑则对齐同一契约，本轮不扩大导演台范围除非发现会误提

### 不动的

- 手动「重新生成 / 再次生成」仍可新提交
- Viewer 只读模式不触发恢复

## §3 改动范围与验收

### 文件

- `web/src/components/canvas/infinite-canvas.tsx`
- `web/src/lib/canvas/canvas-generation-helpers.ts`
- `web/src/pages/canvas/project.tsx`
- 相关 API（按需）：`web/src/services/api/comfyui.ts`、`image.ts`、`video.ts`、`audio.ts`
- 测试：手势（补测）、`canvas-generation-helpers`、resume / 自动恢复相关测试

### 验收

1. 触控板双指上下左右滑动 → 画布平移；捏合 → 缩放；面板内滚动不受影响
2. 生成中刷新：有 `jobId` 自动接续，看不到新的 `/prompt`；结果能拉回
3. 无 `jobId` 的中断任务：不自动提交，保留中断提示，仅手动「重新生成」可提交
4. 鼠标中键 / 空格拖拽 / 平移工具行为不变

## 测试要点

- `handleWheel`：普通 delta 平移；`ctrlKey` 缩放；`data-canvas-no-zoom` 跳过
- `resetInterruptedGeneration`：图/文槽均继承 `jobId` 且标记可接续
- `isResumableGenerationJob`：仅有 `jobId` 的中断记录判定为可接续
- 自动恢复：有 `jobId` 调 resume；无 `jobId` 不调 retry / submit
- API：带 `jobId` 的生成请求不调用 `submitJob`
