import van, { type State } from "vanjs-core";

/**
 * Creates VanJS-compatible pointer/touch handlers for thresholded drag gestures.
 *
 * The returned props track a single-finger touch, determine the dominant axis,
 * report in-progress deltas, and call the matching completion or cancellation
 * callbacks when the gesture ends. The `style` prop evaluates `stylesetter`
 * with reactive deltas and the current dominant-axis flags.
 *
 * @remarks
 * The default completion threshold is 50 pixels. This helper returns DOM event
 * props; it is not an event-target class and does not expose `.on()` or a
 * `setThreshold()` method. Supply handlers through the options object.
 *
 * @example
 * ```ts
 * const handlers = touchDragger({
 *   threshold: 80,
 *   ondragx: ({ deltaX }) => console.log("horizontal drag", deltaX),
 * });
 * const surface = van.tags.div(handlers);
 * ```
 */
export function touchDragger({
  ondraggingx,
  ondraggingy,
  ondragx,
  ondragy,
  ondragcancel,
  ondragxcancel,
  ondragycancel,
  threshold = 50,
  stylesetter = () => "",
}: {
  ondraggingx?: (e: { deltaX: number }) => void;
  ondraggingy?: (e: { deltaY: number }) => void;
  ondragx?: (e: { deltaX: number }) => void;
  ondragy?: (e: { deltaY: number }) => void;
  ondragcancel?: (e: { deltaX: number; deltaY: number }) => void;
  ondragxcancel?: (e: { deltaX: number; deltaY: number }) => void;
  ondragycancel?: (e: { deltaX: number; deltaY: number }) => void;
  threshold?: number;
  stylesetter?: ({
    deltaX,
    deltaY,
    isX,
    isY,
  }: {
    deltaX: State<number>;
    deltaY: State<number>;
    isX: boolean;
    isY: boolean;
  }) => string;
}) {
  const startX = van.state(0);
  const startY = van.state(0);
  const currentX: State<number> = van.state(0);
  const currentY: State<number> = van.state(0);

  return {
    ontouchstart: (event: TouchEvent): void => {
      if (event.touches.length > 1) return; // Only handle single-finger touches
      event.stopPropagation();
      startX.val = event.touches[0].pageX;
      startY.val = event.touches[0].pageY;
      currentX.val = startX.val;
      currentY.val = startY.val;
    },
    ontouchmove: (event: TouchEvent): void => {
      if (event.touches.length > 1) return; // Only handle single-finger touches
      event.stopPropagation();
      currentX.val = event.touches[0].pageX;
      currentY.val = event.touches[0].pageY;

      if (Math.abs(currentY.val - startY.val) < Math.abs(currentX.val - startX.val)) {
        ondraggingx?.({ deltaX: currentX.val - startX.val });
      } else {
        ondraggingy?.({ deltaY: currentY.val - startY.val });
      }
    },
    ontouchend: (): void => {
      const finalDeltaX = currentX.val - startX.val;
      const finalDeltaY = currentY.val - startY.val;

      startX.val = 0;
      startY.val = 0;
      currentX.val = 0;
      currentY.val = 0;

      if (Math.abs(finalDeltaX) > threshold && Math.abs(finalDeltaY) < Math.abs(finalDeltaX)) {
        ondragx?.({ deltaX: finalDeltaX });
        ondragycancel?.({ deltaX: 0, deltaY: 0 });
      } else if (Math.abs(finalDeltaY) > threshold) {
        ondragy?.({ deltaY: finalDeltaY });
        ondragxcancel?.({ deltaX: 0, deltaY: 0 });
      } else {
        ondragcancel?.({ deltaX: 0, deltaY: 0 });
        ondragxcancel?.({ deltaX: 0, deltaY: 0 });
        ondragycancel?.({ deltaX: 0, deltaY: 0 });
      }
    },
    onpointerdown: (event: PointerEvent): void => {
      event.stopPropagation();
    },
    style: () =>
      stylesetter({
        deltaX: van.derive(() => currentX.val - startX.val),
        deltaY: van.derive(() => currentY.val - startY.val),
        isX: Math.abs(currentX.val - startX.val) > Math.abs(currentY.val - startY.val),
        isY: Math.abs(currentY.val - startY.val) > Math.abs(currentX.val - startX.val),
      }),
  };
}
