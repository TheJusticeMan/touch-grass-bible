import { createElement, IconNode } from "lucide";
import van, { ChildDom, State } from "vanjs-core";
import "./UIComponents.css";

const { div, input, option, select } = van.tags;

/** Option used by a native select dropdown. */
export type DropdownOption = {
  label: string;
  value: string;
};

/**
 * Creates a native select backed by a plain or reactive value and option list.
 *
 * @param options - Current selection, available choices, optional accessible name, and callback.
 * @returns The select element.
 */
export function dropdown(options: {
  value: string | State<string>;
  options: DropdownOption[];
  onchange?: (value: string) => void;
  ariaLabel?: string;
}): HTMLSelectElement {
  const value = typeof options.value === "string" ? van.state(options.value) : options.value;
  const element = select(
    {
      class: "ui-select-input",
      ...(options.ariaLabel ? { "aria-label": options.ariaLabel } : {}),
      onchange: event => {
        const selected = (event.currentTarget as HTMLSelectElement).value;
        value.val = selected;
        options.onchange?.(selected);
      },
    },
    ...options.options.map(choice => option({ value: choice.value }, choice.label)),
  );
  van.derive(() => (element.value = value.val));
  return element;
}

/**
 * Creates a checkbox-style switch control that supports a plain or reactive value.
 *
 * @param options - Initial checked state and change callback.
 * @returns The switch input element.
 */
export function toggle(options: {
  checked: boolean | State<boolean>;
  onclick: (e: MouseEvent, state: State<boolean>) => void;
}): HTMLElement {
  const state = options.checked instanceof Object ? options.checked : van.state(options.checked);
  return input({
    class: "ui-toggle-input",
    type: "checkbox",
    checked: state,
    role: "switch",
    onchange: e => (state.val = (e.target as HTMLInputElement).checked),
    onclick: (e: MouseEvent) => (
      (state.val = (e.currentTarget as HTMLInputElement).checked),
      options.onclick(e, state)
    ),
  });
}

/**
 * Creates a range slider control backed by a plain or reactive value.
 *
 * @param options - Value, bounds, and change callback.
 * @returns The range input element.
 */
export function slider(options: {
  value: State<number>;
  onchange: (value: number) => void;
  min?: number;
  max?: number;
}): HTMLElement {
  // van.derive.on("change", value => slider.setValue(value));
  return input({
    class: "ui-slider-input",
    type: "range",
    value: options.value,
    role: "slider",
    min: options.min ?? 0,
    max: options.max ?? 100,
    onchange: e => {
      const value = parseFloat((e.target as HTMLInputElement).value);
      options.value.val = value;
      options.onchange(value);
    },
  });
}

type MenuItem = {
  label: ChildDom;
  description?: ChildDom;
  icon?: IconNode;
  action?: (e: MouseEvent | TouchEvent | PointerEvent | KeyboardEvent) => void;
};

type MenuAnchor = MouseEvent | TouchEvent | PointerEvent | Element;

function getMenuAnchorPoint(anchor: MenuAnchor): { x: number; y: number; width: number; height: number } {
  if ("nodeType" in anchor) {
    const rect = anchor.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  }

  const hasTouches = "touches" in anchor || "changedTouches" in anchor;
  const point = hasTouches
    ? ((anchor as TouchEvent).touches[0] ?? (anchor as TouchEvent).changedTouches[0])
    : (anchor as MouseEvent | PointerEvent);
  return { x: point?.clientX ?? 0, y: point?.clientY ?? 0, width: 0, height: 0 };
}

export function menu(anchor: MenuAnchor, menuItems: MenuItem[] = []) {
  const items = van.state(menuItems);
  const { x: anchorX, y: anchorY, width: anchorWidth, height: anchorHeight } = getMenuAnchorPoint(anchor);

  const selectedindex = van.state(-1);

  // 1. Declare reactive states for positioning and direction
  const menuX = van.state(anchorX);
  const menuY = van.state(anchorY);
  const isLeft = van.state(false);
  const isTop = van.state(false);

  const menuLayerEl = div(
    { class: "context-menu-layer" },
    div({
      class: "context-menu-backdrop",
      "aria-hidden": "true",
      onclick: (event: MouseEvent) => {
        event.stopPropagation();
        hideMenu();
      },
    }),
    div(
      {
        // 2. Bind the states directly to the class and style attributes using arrow functions
        class: () =>
          `context-menu ${isLeft.val ? "is-left" : "is-right"} ${isTop.val ? "is-top" : "is-bottom"}`,
        style: () => `--menu-x: ${menuX.val}px; --menu-y: ${menuY.val}px;`,
        onmouseleave: () => (selectedindex.val = -1),
      },
      () =>
        div(
          items.val.map((item, index) =>
            div(
              {
                class: () => `menu-item${index === selectedindex.val ? " selected" : ""}`,
                onmousedown: e => e.stopPropagation(),
                onmouseenter: () => (selectedindex.val = index),
                onclick: e => {
                  e.stopPropagation();
                  item.action?.(e);
                  hideMenu();
                },
              },
              item.icon ? renderIcon(item.icon) : null,
              div({ class: "menu-title" }, item.label),
              item.description ? div({ class: "menu-description" }, item.description) : null,
            ),
          ),
        ),
    ),
  );

  const resizeObserver = new ResizeObserver(entries => {
    for (const entry of entries) {
      const targetEl = entry.target as HTMLElement;
      const padding = 8;
      const menuWidth = targetEl.offsetWidth;
      const menuHeight = targetEl.offsetHeight;

      const downY = anchorY + anchorHeight;
      const upY = anchorY - menuHeight;
      const rightX = anchorX;
      const leftX = anchorX + anchorWidth - menuWidth;

      const maxX = window.innerWidth - menuWidth - padding;
      const maxY = window.innerHeight - menuHeight - padding;

      isLeft.val = rightX > maxX && leftX >= padding;
      isTop.val = downY > maxY && upY >= padding;

      menuX.val = Math.max(padding, Math.min(isLeft.val ? leftX : rightX, maxX));
      menuY.val = Math.max(padding, Math.min(isTop.val ? upY : downY, maxY));
    }
  });

  const hideMenu = () => {
    if (menuLayerEl.parentElement === document.body) document.body.removeChild(menuLayerEl);
    resizeObserver.disconnect();
    document.removeEventListener("mousedown", hideMenu);
    document.removeEventListener("keydown", keydownHandler);
  };

  const keydownHandler = (e: KeyboardEvent) => {
    if (e.key === "Escape") hideMenu();
    if (e.key === "ArrowDown") selectedindex.val += 1;
    if (e.key === "ArrowUp") selectedindex.val -= 1;
    if (selectedindex.val < 0) selectedindex.val = items.val.length - 1;
    if (selectedindex.val >= items.val.length) selectedindex.val = 0;
    if (e.key === "Enter" && selectedindex.val >= 0 && selectedindex.val < items.val.length) {
      items.val[selectedindex.val].action?.(e);
      hideMenu();
    }
  };

  van.add(document.body, menuLayerEl);

  document.addEventListener("mousedown", hideMenu);
  document.addEventListener("keydown", keydownHandler);

  resizeObserver.observe(menuLayerEl.children[1]);

  return items;
}

export const renderIcon = (i: IconNode) => createElement(i, { "stroke-width": 1 });

/**
 * Reorder and display an array of elements
 *
 * @param items The state array containing the items to be reordered
 * @param renderItem A function that renders each item with the given element props
 * @returns A DOM element representing the reorderable list
 *
 * @example
 * const testItems = van.state(["Item 1", "Item 2", "Item 3"]);
 * van.add(
 *   document.body,
 *   sortableList(testItems, (elementProps, item) => div(elementProps, item)),
 * );
 */
export function sortableList<T>(
  items: State<T[]>,
  renderItem: (item: T, index: number) => HTMLElement,
): ChildDom {
  const currentIndex = van.state<number>(-1);

  return () =>
    div(
      { class: "reorderable-list" },
      ...items.val.map((item, index) =>
        div(
          {
            draggable: true,
            class: () => (currentIndex.val === index ? "drop-target active" : "drop-target"),
            ondragstart: (e: DragEvent) => e.dataTransfer?.setData("text/plain", `${index}`),
            ondragover: (e: DragEvent) => (e.preventDefault(), (currentIndex.val = index)),
            ondrop: (e: DragEvent) => {
              e.preventDefault();

              currentIndex.val = -1;

              const fromIndex = Number.parseInt(e.dataTransfer?.getData("text/plain") ?? "", 10);
              if (
                !Number.isInteger(fromIndex) ||
                fromIndex < 0 ||
                fromIndex >= items.val.length ||
                fromIndex === index
              ) {
                return;
              }

              const newItems = [...items.val];
              const [item] = newItems.splice(fromIndex, 1);
              newItems.splice(index, 0, item);
              items.val = newItems;
            },
            ondragend: () => (currentIndex.val = -1),
          },
          renderItem(item, index),
        ),
      ),
    );
}
