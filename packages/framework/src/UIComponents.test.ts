// @vitest-environment jsdom
import van from "vanjs-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dropdown, menu, sortableList } from "./UIComponents";

const choices = [
  { label: "Nano", value: "gpt-4.1-nano" },
  { label: "Mini", value: "gpt-4.1-mini" },
];

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("menu", () => {
  it("adds a backdrop behind the menu and removes both when the backdrop is tapped", () => {
    const disconnect = vi.fn();
    class TestResizeObserver {
      observe(): void {}
      disconnect = disconnect;
      unobserve(): void {}
    }
    vi.stubGlobal("ResizeObserver", TestResizeObserver);

    menu(new MouseEvent("click", { bubbles: true, clientX: 24, clientY: 36 }), [{ label: "Action" }]);

    const backdrop = document.querySelector<HTMLElement>(".context-menu-backdrop");
    const menuElement = document.querySelector<HTMLElement>(".context-menu");
    expect(backdrop).not.toBeNull();
    expect(menuElement?.querySelector(".menu-title")?.textContent).toBe("Action");
    expect(backdrop?.parentElement).toBe(menuElement?.parentElement);
    expect(backdrop?.parentElement?.classList.contains("context-menu-layer")).toBe(true);
    expect(backdrop?.parentElement?.parentElement).toBe(document.body);

    backdrop!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(document.querySelector(".context-menu-layer")).toBeNull();
    expect(() => backdrop!.dispatchEvent(new MouseEvent("click", { bubbles: true }))).not.toThrow();

    expect(document.querySelector(".context-menu-layer")).toBeNull();
    expect(disconnect).toHaveBeenCalled();
  });

  it("supports anchoring to an element", async () => {
    let observerCallback: ResizeObserverCallback | undefined;
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        observerCallback = callback;
      }
      observe(target: Element): void {
        Object.defineProperty(target, "offsetWidth", { configurable: true, value: 80 });
        Object.defineProperty(target, "offsetHeight", { configurable: true, value: 64 });
        observerCallback?.([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      disconnect(): void {}
      unobserve(): void {}
    }
    vi.stubGlobal("ResizeObserver", TestResizeObserver);

    const anchor = document.createElement("button");
    anchor.getBoundingClientRect = () =>
      ({
        left: 140,
        top: 180,
        width: 36,
        height: 40,
        bottom: 220,
      }) as DOMRect;

    menu(anchor, [{ label: "Action" }]);

    const menuElement = document.querySelector<HTMLElement>(".context-menu");
    expect(menuElement).not.toBeNull();
    await vi.waitFor(() => expect(menuElement?.style.getPropertyValue("--menu-x")).toBe("140px"));
    await vi.waitFor(() => expect(menuElement?.style.getPropertyValue("--menu-y")).toBe("220px"));
  });

  it("keeps the menu attached to the anchor when flipping left", async () => {
    let observerCallback: ResizeObserverCallback | undefined;
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        observerCallback = callback;
      }
      observe(target: Element): void {
        Object.defineProperty(target, "offsetWidth", { configurable: true, value: 80 });
        Object.defineProperty(target, "offsetHeight", { configurable: true, value: 64 });
        observerCallback?.([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      disconnect(): void {}
      unobserve(): void {}
    }
    vi.stubGlobal("ResizeObserver", TestResizeObserver);

    Object.defineProperty(window, "innerWidth", { configurable: true, value: 220 });

    const anchor = document.createElement("button");
    anchor.getBoundingClientRect = () =>
      ({
        left: 180,
        top: 100,
        width: 36,
        height: 40,
      }) as DOMRect;

    menu(anchor, [{ label: "Action" }]);

    const menuElement = document.querySelector<HTMLElement>(".context-menu");
    expect(menuElement).not.toBeNull();
    await vi.waitFor(() => expect(menuElement?.style.getPropertyValue("--menu-x")).toBe("132px"));
  });
});

describe("sortableList", () => {
  it("reorders reactive items from drag-and-drop events", async () => {
    const items = van.state(["Alpha", "Beta", "Gamma"]);
    const list = sortableList(items, item => {
      const row = document.createElement("span");
      row.textContent = item;
      return row;
    });
    van.add(document.body, list);

    const getRows = () =>
      Array.from(document.querySelectorAll(".reorderable-list > div"), row => row.textContent);
    expect(getRows()).toEqual(["Alpha", "Beta", "Gamma"]);

    const transfer = {
      value: "",
      setData(_type: string, value: string) {
        this.value = value;
      },
      getData() {
        return this.value;
      },
    } as DataTransfer;
    const dragStart = new Event("dragstart", { bubbles: true }) as DragEvent;
    Object.defineProperty(dragStart, "dataTransfer", { value: transfer });
    document.querySelector(".reorderable-list > div")!.dispatchEvent(dragStart);

    const drop = new Event("drop", { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(drop, "dataTransfer", { value: transfer });
    document.querySelectorAll(".reorderable-list > div")[2].dispatchEvent(drop);

    await vi.waitFor(() => expect(getRows()).toEqual(["Beta", "Gamma", "Alpha"]));
    expect(items.val).toEqual(["Beta", "Gamma", "Alpha"]);
  });
});

describe("dropdown", () => {
  it("creates an accessible native select backed by reactive value and options", async () => {
    const value = van.state("gpt-4.1-nano");
    const onchange = vi.fn();
    const select = dropdown({ value, options: choices, onchange, ariaLabel: "Chat model" });
    document.body.append(select);

    await vi.waitFor(() => expect(select.options).toHaveLength(2));
    expect(select.tagName).toBe("SELECT");
    expect(select.getAttribute("aria-label")).toBe("Chat model");
    expect(Array.from(select.options, option => option.value)).toEqual(["gpt-4.1-nano", "gpt-4.1-mini"]);
    expect(select.value).toBe("gpt-4.1-nano");

    select.value = "gpt-4.1-mini";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(value.val).toBe("gpt-4.1-mini");
    expect(onchange).toHaveBeenCalledWith("gpt-4.1-mini");
    await vi.waitFor(() => expect(select.value).toBe("gpt-4.1-mini"));

    value.val = "gpt-4.1-nano";
    await vi.waitFor(() => expect(select.value).toBe("gpt-4.1-nano"));
  });
});
