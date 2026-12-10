import { HelpCircle, IconNode } from "lucide";
import van from "vanjs-core";
import { Offset } from "./Offset";

const { div } = van.tags;

/**
 * Represents a command that can be triggered by a gesture.
 *
 * @property name - The display name of the gesture command.
 * @property id - The unique identifier for the command to execute.
 * @property gesturePath - A JSON-encoded array of `[x, y]` coordinate pairs.
 */
export interface GestureCommand {
  name: string;
  id: string;
  gesturePath: string;
}

/**
 * Handles gesture recognition and command execution for drawn gestures.
 *
 * Captures mouse/touch drag events on an element and analyzes the drawn
 * path to match against known gesture patterns. Features include:
 * - Path recording and normalization
 * - Gesture pattern matching using angular difference
 * - Visual feedback with temporary trail lines
 * - Success/failure animations
 * - Callback for unrecognized gestures
 *
 * The recognition algorithm:
 * 1. Records touch/mouse positions during drag
 * 2. Normalizes the path (translate to origin, resample to fixed points)
 * 3. Compares angular vectors against stored gesture patterns
 * 4. Matches if difference is below threshold
 * 5. Executes associated command or triggers unknown gesture callback
 */

/**
 * Draws a temporary visual line between two screen positions.
 *
 * The line fades and is removed automatically after `lifeTime` milliseconds.
 *
 * @param start - Starting position of the line.
 * @param end - Ending position of the line.
 * @param lifeTime - Duration in milliseconds before the line is removed.
 */
function drawTempline(start: Offset, end: Offset, lifeTime = 1000): void {
  const delta = end.subtract(start);
  const length = Math.sqrt(delta.x * delta.x + delta.y * delta.y);
  const angle = Math.atan2(delta.y, delta.x) * (180 / Math.PI);

  const line = div({
    class: "mobile-fab-dragline",
    style: `width: ${length}px; height: 8px; transform: rotate(${angle}deg); left: ${start.x}px; top: ${start.y}px; transition: opacity ${lifeTime}ms, height ${lifeTime}ms;`,
  });
  document.body.appendChild(line);
  requestAnimationFrame(() => requestAnimationFrame(() => line.classList.add("is-fading")));
  setTimeout(() => line.remove(), lifeTime);
}
/**
 * Translates a gesture path to the origin and resamples it to 40 points.
 *
 * @param line - Points recorded while the user was drawing.
 * @returns A normalized, evenly resampled gesture path.
 */
function normalizeLine(line: Offset[]): Offset[] {
  if (line.length === 0) return [];
  const start = line[0];
  const translated = line.map(p => p.subtract(start));
  return resample(translated, 40);
}

/**
 * Calculates the total Euclidean length of a line.
 *
 * @param line - Points that form the line.
 * @returns The sum of all segment lengths.
 */
function getLength(line: Offset[]): number {
  let length = 0;
  for (let i = 0; i < line.length - 1; i++) {
    length += line[i].distanceTo(line[i + 1]);
  }
  return length;
}

/**
 * Redistributes line points at equal distances along the path.
 *
 * @param line - Source points of the line.
 * @param n - Number of points to produce.
 * @returns An evenly spaced copy of the line containing `n` points.
 */
function resample(line: Offset[], n: number): Offset[] {
  if (line.length === 0) return [];
  if (line.length === 1) {
    return Array.from({ length: n }, () => new Offset(line[0].x, line[0].y));
  }

  const totalLength = getLength(line);

  if (totalLength === 0) {
    return Array.from({ length: n }, () => new Offset(line[0].x, line[0].y));
  }

  const interval = totalLength / (n - 1);
  const newLine: Offset[] = [line[0]];
  let currentDist = 0;
  let currentPointIndex = 0;

  for (let i = 1; i < n; i++) {
    const targetDist = i * interval;
    while (currentPointIndex < line.length - 1) {
      const p1 = line[currentPointIndex];
      const p2 = line[currentPointIndex + 1];
      const dist = p1.distanceTo(p2);

      if (currentDist + dist >= targetDist) {
        const t = (targetDist - currentDist) / dist;
        const x = p1.x + (p2.x - p1.x) * t;
        const y = p1.y + (p2.y - p1.y) * t;
        newLine.push(new Offset(x, y));
        break;
      }
      currentDist += dist;
      currentPointIndex++;
    }
  }
  while (newLine.length < n) {
    newLine.push(line[line.length - 1]);
  }
  return newLine;
}

/**
 * Builds a lucide-compatible icon node from a saved gesture path.
 *
 * @param gesture - GestureCommand object containing the gesture path
 * @returns IconNode used by UI components.
 */
export function getGestureIcon(gesture: GestureCommand): IconNode {
  const parsedPath = JSON.parse(gesture.gesturePath) as number[][];

  if (parsedPath.length < 2) return HelpCircle;

  // Normalize and center the path in a 100x100 icon viewport.
  const size = 100;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  parsedPath.forEach(([x, y]) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  });

  const width = maxX - minX || 1;
  const height = maxY - minY || 1;
  const scale = Math.min((size * 0.7) / width, (size * 0.7) / height);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const norm = parsedPath.map(([x, y]) => {
    const nx = (x - centerX) * scale + size / 2;
    const ny = (y - centerY) * scale + size / 2;
    return [nx, ny] as [number, number];
  });

  const pathD = norm.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");

  const iconNode: IconNode = [
    ["path", { d: pathD, stroke: "currentColor", fill: "none", "stroke-width": "2" }],
  ];
  return iconNode;
}

/**
 * Compares two gesture paths by averaging the angular differences of their segments.
 *
 * @param line1 - First normalized gesture path.
 * @param line2 - Second normalized gesture path.
 * @returns The average segment angle difference in radians.
 */
function calculateDifference(line1: Offset[], line2: Offset[]): number {
  const n = Math.min(line1.length, line2.length);
  let diff = 0;
  for (let i = 1; i < n; i++) {
    const angle1 = Math.atan2(line1[i].y - line1[i - 1].y, line1[i].x - line1[i - 1].x);
    const angle2 = Math.atan2(line2[i].y - line2[i - 1].y, line2[i].x - line2[i - 1].x);
    let angleDiff = Math.abs(angle1 - angle2);
    if (angleDiff > Math.PI) {
      angleDiff = 2 * Math.PI - angleDiff;
    }
    diff += angleDiff;
  }
  return diff / n;
}

/**
 * Event bindings and reactive values returned by {@link gesturehandler}.
 */
type GestureHandlerReturnValue = {
  style: () => string;
  class: () => string;
  ontouchstart: (event: TouchEvent) => void;
  onmousedown: (event: MouseEvent) => void;
};

/**
 * Creates mouse and touch gesture event handlers for an element.
 *
 * @param gestureCommands - Known gestures to compare against the drawn path.
 * @param onUnknown - Called when the drawn path is too short or does not match a known gesture.
 * @param onMatch - Called with the best matching gesture command. Defaults to a no-op.
 * @param className - Additional CSS classes to apply to the handled element.
 * @returns Gesture state style/class getters and mouse/touch start handlers.
 */
export function gesturehandler(
  gestureCommands: GestureCommand[],
  onUnknown: (line: Offset[], gestureCommand: GestureCommand | null) => void,
  onMatch: (gestureCommand: GestureCommand) => void = () => {},
  className: string = "",
): GestureHandlerReturnValue {
  const element = van.state<HTMLElement | null>(null);
  const start = van.state<Offset>(Offset.zero);
  const current = van.state<Offset>(Offset.zero);
  const line = van.state<Offset[]>([]);
  const gestureClass = van.state("");
  const delta = van.derive(() => current.val.subtract(start.val).applyDampening(0.5));

  const removeDocumentListeners = (): void => {
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", endDrag);
    document.removeEventListener("touchmove", onTouchMove);
    document.removeEventListener("touchend", endDrag);
    document.removeEventListener("touchcancel", endDrag);
  };

  const drawGesture = (gestureLine: Offset[]): void => {
    if (!element.val) return;
    const bounds = element.val.getBoundingClientRect();
    const center = new Offset(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    for (let i = 0; i < gestureLine.length - 1; i++) {
      drawTempline(gestureLine[i].add(center), gestureLine[i + 1].add(center), 3000);
    }
  };

  const findGesture = (inputLine: Offset[]): GestureCommand | null => {
    const normalizedInput = normalizeLine(inputLine);
    let bestMatch: GestureCommand | null = null;
    let minDiff = Infinity;

    for (const gesture of gestureCommands) {
      const parsedPath = JSON.parse(gesture.gesturePath) as number[][];
      const normalizedPreset = parsedPath.map(([x, y]) => new Offset(x, y));
      const diff = calculateDifference(normalizedInput, normalizedPreset);

      if (diff < minDiff) {
        minDiff = diff;
        bestMatch = gesture;
      }
    }

    return bestMatch && minDiff < 0.5 ? bestMatch : null;
  };

  const detectGesture = (): void => {
    if (line.val.length < 2 || getLength(line.val) < 100) return;

    const normalizedInput = normalizeLine(line.val);
    const bestMatch = findGesture(line.val);

    if (bestMatch) {
      const parsedBestMatch = JSON.parse(bestMatch.gesturePath) as number[][];
      drawGesture(parsedBestMatch.map(([x, y]) => new Offset(x, y)));
      gestureClass.val = "";
      requestAnimationFrame(() => {
        gestureClass.val = "gesture-success";
        requestAnimationFrame(() => {
          gestureClass.val = "gesture-animating";
          requestAnimationFrame(() => {
            gestureClass.val = "";
          });
        });
      });
      onMatch(bestMatch);
    } else {
      drawGesture(normalizedInput);
      onUnknown(normalizedInput, null);
    }
  };

  const endDrag = (): void => {
    removeDocumentListeners();
    detectGesture();
    start.val = Offset.zero;
    current.val = Offset.zero;
  };

  const addPoint = (event: MouseEvent | TouchEvent, client: Offset): void => {
    if (start.val.equals(Offset.zero) && current.val.equals(Offset.zero)) return;
    event.stopPropagation();
    drawTempline(current.val, client, 1000);
    current.val = client;
    line.val = [...line.val, client];
  };

  const onMouseMove = (event: MouseEvent): void => addPoint(event, new Offset(event.clientX, event.clientY));

  const onTouchMove = (event: TouchEvent): void =>
    addPoint(event, new Offset(event.touches[0].clientX, event.touches[0].clientY));

  const startDrag = (event: MouseEvent | TouchEvent): void => {
    event.stopPropagation();
    removeDocumentListeners();
    element.val = event.currentTarget as HTMLElement;
    let gestureStart: Offset;

    if (event instanceof MouseEvent) {
      if (event.button !== 0) return;
      gestureStart = new Offset(event.clientX, event.clientY);
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", endDrag);
    } else {
      if (event.touches.length === 0) return;
      const touch = event.touches[0];
      gestureStart = new Offset(touch.clientX, touch.clientY);
      document.addEventListener("touchmove", onTouchMove);
      document.addEventListener("touchend", endDrag);
      document.addEventListener("touchcancel", endDrag);
    }

    start.val = gestureStart;
    current.val = gestureStart;
    line.val = [gestureStart];
  };

  return {
    style: () => `translate: ${delta.val.x}px ${delta.val.y}px;`,
    class: () => `${className} ${gestureClass.val}`,
    ontouchstart: startDrag,
    onmousedown: startDrag,
  };
}
