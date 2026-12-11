// @vitest-environment jsdom
import van from "vanjs-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gesturehandler } from "./GestureHandler";

afterEach(() => {
  document.body.replaceChildren();
});

describe("gesturehandler", () => {
  it("attaches drag move and end listeners to the document", () => {
    const onMatch = vi.fn();
    const onUnknown = vi.fn();
    const button = van.tags.button(
      gesturehandler(
        [
          {
            id: "right",
            name: "Right",
            gesturePath: JSON.stringify([
              [0, 0],
              [100, 0],
            ]),
          },
        ],
        onUnknown,
        onMatch,
      ),
    );
    document.body.append(button);

    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 10, clientY: 20, button: 0 }));

    document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 110, clientY: 20 }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

    expect(onMatch).toHaveBeenCalledWith({
      id: "right",
      name: "Right",
      gesturePath: JSON.stringify([
        [0, 0],
        [100, 0],
      ]),
    });
    expect(onUnknown).not.toHaveBeenCalled();
  });

  it("returns the drag translation and resets it on mouseup", () => {
    const handlers = gesturehandler([], vi.fn());
    const button = van.tags.button(handlers);
    document.body.append(button);

    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 10, clientY: 20, button: 0 }));
    document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 60, clientY: 20 }));

    expect(handlers.style()).toContain("translate:");
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(handlers.style()).toBe("translate: 0px 0px;");
  });
});
