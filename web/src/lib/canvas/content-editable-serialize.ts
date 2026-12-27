/** Serialize a prompt contentEditable tree, preserving Enter-created block newlines and @ chips. */
export function serializeContentEditablePrompt(editor: HTMLElement) {
    return serializeContentEditableNodes(editor.childNodes).replace(/\uFEFF/g, "");
}

export function serializeContentEditableNodes(nodes: NodeListOf<ChildNode> | Node[]) {
    let result = "";
    Array.from(nodes).forEach((node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            result += node.textContent || "";
            return;
        }
        if (!(node instanceof HTMLElement)) return;
        const refNodeId = node.dataset.refNodeId || node.dataset.referenceNodeId;
        if (refNodeId) {
            result += `@[node:${refNodeId}]`;
            return;
        }
        if (node.tagName === "BR") {
            result += "\n";
            return;
        }
        // Browsers insert DIV/P for Enter; keep a newline between blocks so formatting survives sync.
        if (["DIV", "P"].includes(node.tagName) && result && !result.endsWith("\n")) result += "\n";
        result += serializeContentEditableNodes(node.childNodes);
    });
    return result;
}
