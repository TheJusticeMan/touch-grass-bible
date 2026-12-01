import { IconNode } from "lucide";
import van, { Props, PropsWithKnownKeys, State } from "vanjs-core";
import { highlight, HighlightRule } from "./highlighter";
import { renderIcon } from "./Icons";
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
  value: number | State<number>;
  onchange: (value: number) => void;
  min?: number;
  max?: number;
}): HTMLElement {
  const state = options.value instanceof Object ? options.value : van.state(options.value);

  // van.derive.on("change", value => slider.setValue(value));
  return input({
    class: "ui-slider-input",
    type: "range",
    value: state,
    role: "slider",
    min: options.min ?? 0,
    max: options.max ?? 100,
    onchange: e => {
      const value = parseFloat((e.target as HTMLInputElement).value);
      state.val = value;
      options.onchange(value);
    },
  });
}

/**
 * Reactive DOM row used to display a title, description, and accessory controls.
 *
 * `Item` creates its element once, then reflects changes to its VanJS-backed
 * title, description, visibility, highlighting rules, and accessory components
 * into that element. It is a presentational primitive; selection, command
 * execution, and palette navigation belong to the owner that mounts the row.
 *
 * @remarks
 * Access the rendered root through `element`. Mutator methods return this item
 * to support fluent setup. Use `addComponent()` or `prependComponent()` for
 * accessory DOM such as toggles; replace the `components` array rather than
 * mutating it in place so VanJS observes updates.
 *
 * @example
 * ```ts
 * const row = new Item()
 *   .setTitle("Open settings")
 *   .setDescription("Configure the app")
 *   .setHidden(false);
 * container.append(row.element);
 * ```
 *
 * @see CommandCategory
 * @see highlight
 */
export class Item {
  element: HTMLDivElement;
  description = van.state("");
  title = van.state("");
  components = van.state([] as Array<{ element: HTMLElement }>);
  hidden = van.state(true);

  private highlighter = van.state<HighlightRule[]>([]); // Highlighter for the description
  constructor(l: Props & PropsWithKnownKeys<HTMLDivElement> = {}) {
    this.element = div(
      { class: "command-item", ...l },
      div(
        { class: "command-item-info" },
        () => div({ class: "command-title" }, highlight(this.title.val, this.highlighter.val)),
        () =>
          div(
            { class: () => `command-description ${this.hidden.val ? "hidden" : ""}` },
            highlight(this.description.val, this.highlighter.val),
          ),
      ),
      () =>
        div(
          { class: "command-comp" },
          this.components.val.map(comp => comp.element),
        ),
    );
  }

  setHidden(hide: boolean) {
    this.hidden.val = hide;
    return this;
  }

  highlight(args: HighlightRule[]) {
    this.highlighter.val = args;
    return this;
  }

  setTitle(title: string) {
    this.title.val = title;
    return this;
  }

  setDescription(text: string) {
    this.description.val = text;
    return this;
  }

  addComponent(element: HTMLElement) {
    this.components.val = [...this.components.val, { element }];
    return this;
  }

  prependComponent(element: HTMLElement) {
    this.components.val = [{ element }, ...this.components.val];
    return this;
  }
}

type MenuVanItem = {
  title: string;
  description?: string;
  icon?: IconNode;
  onClick?: (e: MouseEvent) => void;
};

/**
 * Viewport-aware context menu rendered at a pointer or touch location.
 *
 * `MenuVan` maintains a reactive list of menu entries, mounts the menu under the
 * document body, and uses a `ResizeObserver` to choose a visible position and
 * orientation after the content size is known. Selecting an item invokes its
 * optional callback and closes the menu.
 *
 * @remarks
 * Call `showAtMouseEvent()`/`render()` to display the menu. `hide()` removes the
 * document-level dismiss listener, disconnects the observer, and removes the
 * rendered element; call it when the owning feature is torn down as well as on
 * ordinary dismissal. Menu callbacks receive the originating click event.
 *
 * @example
 * ```ts
 * const menu = new MenuVan([{ title: "Copy", onClick: () => copySelection() }]);
 * menu.showAtMouseEvent(pointerEvent);
 * ```
 *
 * @see UIComponents.css
 */
export class MenuVan {
  items: State<MenuVanItem[]>;
  el?: HTMLDivElement;
  resizeObserver?: ResizeObserver;
  anchorX: number = 0;
  anchorY: number = 0;

  constructor(items: MenuVanItem[] = []) {
    this.items = van.state(items);
  }

  addItem(item: MenuVanItem) {
    this.items.val = [...this.items.val, item];
    return this;
  }

  addItems(items: MenuVanItem[]) {
    this.items.val = [...this.items.val, ...items];
    return this;
  }

  clear() {
    this.items.val = [];
    return this;
  }

  render(event: MouseEvent | TouchEvent | PointerEvent) {
    const hasTouches = "touches" in event || "changedTouches" in event;
    const point = hasTouches
      ? ((event as TouchEvent).touches[0] ?? (event as TouchEvent).changedTouches[0])
      : (event as MouseEvent | PointerEvent);
    this.anchorX = point?.clientX ?? 0;
    this.anchorY = point?.clientY ?? 0;

    // 1. Declare reactive states for positioning and direction
    const menuX = van.state(this.anchorX);
    const menuY = van.state(this.anchorY);
    const isLeft = van.state(false);
    const isTop = van.state(false);

    this.el = div(
      {
        // 2. Bind the states directly to the class and style attributes using arrow functions
        class: () =>
          `context-menu ${isLeft.val ? "is-left" : "is-right"} ${isTop.val ? "is-top" : "is-bottom"}`,
        style: () => `--menu-x: ${menuX.val}px; --menu-y: ${menuY.val}px;`,
      },
      () =>
        div(
          this.items.val.map(item =>
            div(
              {
                class: "menu-item",
                onmousedown: e => e.stopPropagation(),
                onclick: e => {
                  e.stopPropagation();
                  item.onClick?.(e);
                  this.hide();
                },
              },
              item.icon ? renderIcon(item.icon) : null,
              div({ class: "menu-title" }, item.title),
              item.description ? div({ class: "menu-description" }, item.description) : null,
            ),
          ),
        ),
    );

    van.add(document.body, this.el);

    this.resizeObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        const targetEl = entry.target as HTMLElement;
        const padding = 8;
        const menuWidth = targetEl.offsetWidth;
        const menuHeight = targetEl.offsetHeight;

        const downY = this.anchorY;
        const upY = this.anchorY - menuHeight;
        const rightX = this.anchorX;
        const leftX = this.anchorX - menuWidth;

        const maxX = window.innerWidth - menuWidth - padding;
        const maxY = window.innerHeight - menuHeight - padding;

        isLeft.val = rightX > maxX && leftX >= padding;
        isTop.val = downY > maxY && upY >= padding;

        menuX.val = Math.max(padding, Math.min(isLeft.val ? leftX : rightX, maxX));
        menuY.val = Math.max(padding, Math.min(isTop.val ? upY : downY, maxY));
      }
    });
    this.resizeObserver.observe(this.el);

    document.addEventListener("mousedown", this.hide);
  }

  hide = (e?: MouseEvent) => {
    if (e && this.el && e.target instanceof Node && this.el.contains(e.target)) return;
    this.el?.remove();
    this.el = undefined;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    document.removeEventListener("mousedown", this.hide);
  };

  showAtMouseEvent(e: MouseEvent | TouchEvent | PointerEvent) {
    this.render(e);
  }
}
