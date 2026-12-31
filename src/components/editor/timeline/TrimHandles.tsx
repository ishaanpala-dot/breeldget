import type { useDragGesture } from "./useDragGesture";

export function TrimHandles({
  id,
  handlers,
}: {
  id: string;
  handlers: ReturnType<typeof useDragGesture>["handlers"];
}) {
  return (["start", "end"] as const).map((edge) => (
    <div
      key={edge}
      data-testid={`trim-${edge}`}
      aria-hidden
      className={`bg-accent absolute inset-y-0 z-10 w-2 max-w-1/3 cursor-ew-resize touch-none ${edge === "start" ? "left-0 rounded-l" : "right-0 rounded-r"}`}
      {...handlers(id, edge)}
    />
  ));
}
