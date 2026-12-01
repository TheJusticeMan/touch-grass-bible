// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import van from "vanjs-core";
import { dropdown } from "./UIComponents";

const choices = [
  { label: "Nano", value: "gpt-4.1-nano" },
  { label: "Mini", value: "gpt-4.1-mini" },
];

afterEach(() => document.body.replaceChildren());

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
