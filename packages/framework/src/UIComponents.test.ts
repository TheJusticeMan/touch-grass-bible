// @vitest-environment jsdom
import van from "vanjs-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dropdown, menu } from "./UIComponents";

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
