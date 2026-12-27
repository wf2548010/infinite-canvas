import { describe, expect, it } from "vitest";

import { serializeContentEditablePrompt } from "@/lib/canvas/content-editable-serialize";

function editorWith(...nodes: Node[]) {
    const editor = document.createElement("div");
    editor.append(...nodes);
    return editor;
}

describe("serializeContentEditablePrompt", () => {
    it("keeps newlines between block lines created by Enter", () => {
        const first = document.createElement("div");
        first.textContent = "第一行镜头";
        const second = document.createElement("div");
        second.textContent = "第二行动作";
        expect(serializeContentEditablePrompt(editorWith(first, second))).toBe("第一行镜头\n第二行动作");
    });

    it("serializes BR as newline and keeps reference chips", () => {
        const chip = document.createElement("span");
        chip.dataset.refNodeId = "node-1";
        const br = document.createElement("br");
        expect(serializeContentEditablePrompt(editorWith(document.createTextNode("前"), chip, br, document.createTextNode("后")))).toBe("前@[node:node-1]\n后");
    });

    it("supports composer reference chips via data-reference-node-id", () => {
        const chip = document.createElement("span");
        chip.dataset.referenceNodeId = "node-2";
        expect(serializeContentEditablePrompt(editorWith(chip, document.createTextNode(" text")))).toBe("@[node:node-2] text");
    });
});
