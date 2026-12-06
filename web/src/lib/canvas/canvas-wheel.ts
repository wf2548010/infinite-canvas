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
