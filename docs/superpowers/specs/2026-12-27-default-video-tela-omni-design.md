# 视频生成默认使用 Tela 全能

日期：2026-12-27  
状态：用户已确认，进入实现计划

## 背景

当前视频默认仍是 MiniMax H3：

- 全局配置 `videoModel` 为 `builtin::MiniMax H3 全能视频`
- 画布新建视频节点 `modelId` 为 `omni-video-minimax-h3-fp8-4step-pdmd`
- 未写 `modelId` 的画布回退也指向 MiniMax FP8 4 步
- 视频工作台 `/video` 使用渠道 `ModelPicker`，列表里只有 MiniMax 全能/首尾帧，没有 Tela

用户要求：画布和视频工作台的视频生成都默认使用 **Tela 全能**（`omni-video-tela`）。已保存的旧 MiniMax 默认也迁到 Tela。已经写了 `modelId` 的画布节点保持不动。MiniMax 仍可手动选择。

## 目标

1. 新开画布视频节点、未指定模型的视频生成、视频工作台，默认都是 Tela 全能。
2. 工作台能选出与画布相同的视频模型清单：MiniMax H3 FP8 四款 + Tela 全能 + Tela 首尾帧。
3. 本机已保存的旧 MiniMax 默认视频模型，启动后变成对应的 Tela 模型。
4. 配置页「默认视频模型」显示并保存 Tela 模型 ID，编辑渠道后不会把 Tela 默认冲回 MiniMax。

## 非目标

- 不改已经写了 `modelId` 的现有画布节点
- 不删除 MiniMax 模型，也不禁止手动改回 MiniMax
- 不改 Tela / MiniMax 的工作流内容、参考槽位上限或生成参数默认值（时长、尺寸仍按现有 profile）
- 不启动或配置 `tela serve` / ComfyUI
- 不改分类别名 `omni` / `omniVideo` 当前指向 MiniMax 的解析（避免扩大无关回退面）

## 方案

采用统一模型 ID：默认值、选择器、生成请求都使用 `omni-video-tela` / `frame-video-tela`，与画布 `VideoModelPicker` 一致。

## §1 默认值

| 位置 | 现值 | 新值 |
|------|------|------|
| `defaultConfig.videoModel` | `builtin::MiniMax H3 全能视频` | `omni-video-tela` |
| 新建视频节点 `metadata.modelId` | `omni-video-minimax-h3-fp8-4step-pdmd` | `omni-video-tela` |
| 新建视频节点 `videoMode` | `omni` | `omni`（不变） |
| 画布/设置面板在缺少 `modelId` 时的全能回退 | MiniMax FP8 4 步 | `omni-video-tela` |
| 画布/设置面板在缺少 `modelId` 且模式为首尾帧时的回退 | MiniMax 首尾帧 FP8 4 步 | `frame-video-tela` |

切换全能 / 首尾帧时：

- 当前模型属于 Tela → 全能用 `omni-video-tela`，首尾帧用 `frame-video-tela`
- 当前模型属于 MiniMax → 继续在 MiniMax 全能/首尾帧之间切换（现有 4 步 / 20 步逻辑保留）

`VideoSettingsPanel` 与 `CanvasVideoSettingsPopover` 解析有效模型时，优先使用传入的 `modelId`，其次 `config.videoModel`，最后才按模式回退到 Tela 默认。禁止在读到 `config.videoModel` 之前先写死 MiniMax。

## §2 视频工作台

`/video` 的模型选择改为画布同款 `VideoModelPicker`。

- 打开工作台时，当前模型为配置中的 `videoModel`；若为空则显示 Tela 全能
- 用户改选后写回 `videoModel`（值为模型 ID，例如 `omni-video-tela`）
- 生成请求继续走 `config.videoModel`；`getModelProfile("omni-video-tela")` 与 `getWorkflowForModelProfile("omni-video-tela")` 已能解析到 Tela 全能工作流
- `VideoSettingsPanel` 必须收到当前 `modelId`，这样尺寸/时长控件跟 Tela profile 走

工作台 Agent 读取到的当前模型名称应为「Tela 全能」，可选列表包含 Tela。

## §3 配置页与渠道保存

配置页「默认视频模型」对 video 能力改用 `VideoModelPicker`（或等价地列出同一套视频模型 ID），当前值显示「Tela 全能」。

`pickDefaultModel` 在 capability 为 video 时：

- 若当前值能解析为视频 profile（含 `omni-video-tela`、`frame-video-tela`、MiniMax 视频 ID），予以保留
- 不得因为该 ID 不在 `channel.models` 名称列表里，就改回第一项 MiniMax

图片 / 文本 / 音频的默认模型选择逻辑不变。

## §4 已保存配置迁移

将配置 store `version` 从 `2` 升到 `3`。`version < 3` 时，仅迁移「旧出厂默认」字符串，不改用户后来手动选过的其他模型：

| 已保存 `videoModel` | 迁移后 |
|---------------------|--------|
| `builtin::MiniMax H3 全能视频` | `omni-video-tela` |
| `MiniMax H3 全能视频` | `omni-video-tela` |
| `builtin::MiniMax H3 首尾帧视频` | `frame-video-tela` |
| `MiniMax H3 首尾帧视频` | `frame-video-tela` |
| 已经是 `omni-video-tela` / `frame-video-tela` | 不变 |
| 其他明确选择的 MiniMax FP8 ID | 不变 |

迁移只跑一次。迁移完成后，用户若再手动选 MiniMax，应保持 MiniMax。

`merge` 时 `omni-video-tela` 必须被识别为合法视频模型（`getModelProfile` 已支持），不能因为不在渠道模型名列表里被 fallback 掉。

画布节点迁移不在本次范围：已有 `modelId` 的节点不改写。

## §5 测试

按 TDD：先写失败测试，再改实现。至少覆盖：

1. `defaultConfig.videoModel === "omni-video-tela"`
2. 新建视频节点默认 `modelId === "omni-video-tela"` 且 `videoMode === "omni"`
3. 缺少 `modelId` 时，全能回退为 `omni-video-tela`，首尾帧回退为 `frame-video-tela`
4. 工作台可选模型包含 Tela 全能，且默认当前模型为 Tela 全能
5. persist `version < 3` 且旧默认是 `builtin::MiniMax H3 全能视频` 时，合并后为 `omni-video-tela`
6. 已保存为 `omni-video-minimax-h3-fp8` 这类非出厂默认值时，不强制改成 Tela
7. 配置保存 / `pickDefaultModel` 不会把 `omni-video-tela` 冲成 MiniMax

现有「过时模型名回退到默认视频模型」的测试，期望值改为 `omni-video-tela`。

## 验收

1. 刷新后打开视频工作台，模型显示「Tela 全能」，可改选 MiniMax 或 Tela 首尾帧。
2. 画布新建视频节点，模型为「Tela 全能」。
3. 当前画布上已经选了 Tela 的节点保持原样。
4. 配置页默认视频模型为「Tela 全能」。
5. 相关单测通过。
