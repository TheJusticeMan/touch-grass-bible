import { IconActionItem } from "@touch-grass-bible";
import { highlight, HighlightRule, renderIcon, State, van, View } from "@touchgrass/framework";
import { GoToVerseCategoryID, TSKCrossRefCategoryID } from "src/plugins/categoryIDs";
import type { TranslationManager } from "../core/TranslationManager";
import TouchGrassBibleApp from "../main";
import { VerseRef, type translation } from "../models/VerseRef";
import { clampBaseFontSize, createPinchZoomHandler } from "./pinchZoom";
import "./VerseScreen.css";

const { div, h2, i, b, span } = van.tags;

export const VerseHighlightPatterns: HighlightRule[] = [
  { regEXP: /\[(.+?)\]/gi, callback: s => i(s) },
  { regEXP: /(LORD|God)/gi, callback: s => b(s) },
  { regEXP: /^(\d+)/gi, callback: s => span({ class: "number" }, s) },
  { regEXP: /#/gi, callback: () => span({ class: "paragraph-break" }, "\u00B6") },
  { regEXP: /\((.+?)\)$/gi, callback: s => span({ style: "font-style: italic;" }, `(${s})`) },
];

type SerializedVerseScreenState = {
  verse: {
    book: string;
    chapter: number;
    verse: number;
  };
  translation?: translation;
};

type VerseScreenState = {
  verse: VerseRef;
  translation: translation;
};

/**
 * Workspace reader for a selected Scripture verse and translation.
 *
 * `VerseScreen` renders the active chapter plus a bounded window of neighboring
 * chapters, provides verse selection/actions, and incrementally adjusts the DOM
 * cache as the reader scrolls. Verse and translation values participate in app
 * command-palette state so navigation remains synchronized across views.
 *
 * @remarks
 * Translation data may load asynchronously before chapter text is available.
 * The view serializes the verse coordinates and translation code; invalid saved
 * state is logged and falls back to the current view state. `onUnmount()` must
 * destroy the transient scroll-bubble helper.
 *
 * @see VerseRef
 * @see ScrollBubbleLifecycle
 * @see TouchGrassBibleApp
 */
export class VerseScreen extends View<VerseScreenState> {
  readonly viewTypeId = "verse-screen";
  chapters: HTMLElement[] = [];

  private scrollBubbleLifecycle: ScrollBubbleLifecycle | null = null;

  cacheStart: VerseRef | null = null;
  cacheEnd: VerseRef | null = null;

  minimumNumberOfScreensToCache = 20; // the number of screen hights worth of verses to cache above and below the current scroll position
  numberOfChaptersToLoadAtATime = 5; // when loading more chapters, load this many at a time to reduce the number of loads while scrolling
  maxChaptersToCache = 100; // the maximum number of chapters to keep in the DOM at once

  constructor(
    public app: TouchGrassBibleApp,
    public verseActions = van.state<IconActionItem[]>([]),
  ) {
    super("Verse Screen 2", { verse: app.verseState.val, translation: app.translationState.val });
    this.state.verse = this.app.commandPalette.useState(this.app.verseState.val);
    this.state.translation = this.app.commandPalette.useState<translation>(this.app.translationState.val);
    van.derive(() => (this.title.val = `${this.state.verse.val.toString()} - ${this.state.translation.val}`));
  }

  private renderLoadingState(): HTMLElement {
    const currentTranslation = this.state.translation.val;
    const displayName = this.app.translationManager.getTranslationDisplayName(currentTranslation);
    return div(
      { class: "translation-loading" },
      span({ class: "translation-loading-label" }, `Loading ${displayName}...`),
    );
  }

  create(): HTMLElement {
    let isLoading = false;
    void this.app.translationManager.ensureLoaded(this.state.translation.val);

    this.cacheStart = this.state.verse.val;
    this.cacheEnd = this.state.verse.val;
    this.scrollBubbleLifecycle = new ScrollBubbleLifecycle(
      this.state.verse,
      this.app.translationManager,
      () => this.state.translation.val,
    );

    const listen = () => {
      const currentTranslation = this.state.translation.val;
      if (!this.app.translationManager.isLoaded(currentTranslation)) {
        return "alive";
      }

      const verse = this.state.verse.val;
      let foundInCache = false;

      let current = this.cacheStart;

      for (let i = 0; i < this.maxChaptersToCache; i++) {
        if (!current) break;
        if (verse.isSameChapter(current)) {
          foundInCache = true;
          break;
        }
        if (this.cacheEnd?.isSameChapter(current)) break;
        const nextReference = this.app.translationManager.getNextChapter(current, this.state.translation.val);
        current = new VerseRef(nextReference.book, nextReference.chapter, nextReference.verse);
      }

      if (!foundInCache || this.state.translation.val !== this.state.translation.oldVal) {
        this.cacheStart = this.state.verse.val;
        this.cacheEnd = this.state.verse.val;
        this.el.replaceChildren(this.chapter(verse));
        this.loadMoreChapters("down");
        this.loadMoreChapters("up");
      }

      // Scroll to the verse after a short delay to ensure the DOM has updated with the new chapters if needed.
      setTimeout(() => {
        const scroll = this.el.scrollTop;
        this.el
          .querySelector(".verse-container.active")
          ?.scrollIntoView({ behavior: "instant", block: "start" });
        if (foundInCache && Math.abs(this.el.scrollTop - scroll) < window.innerHeight) {
          this.el.style.transform = `translateY(${this.el.scrollTop - scroll}px)`;
          requestAnimationFrame(() => {
            this.el.style.transition = "transform 0.3s ease";
            this.el.style.transform = "";
            setTimeout(() => (this.el.style.transition = ""), 300);
          });
        }
      });
      return "alive";
    };

    return div(
      {
        class: "screen-view content",
        style: "overflow: auto;",
        ...createPinchZoomHandler(scale => {
          this.app.settings.fontSize.val = clampBaseFontSize(scale);
          this.el
            .querySelector(".verse-container.active")
            ?.scrollIntoView({ behavior: "instant", block: "start" });
          return this.app.settings.fontSize.val;
        }, this.app.settings.fontSize.val),
        onscroll: (e: Event) => {
          if (isLoading) return;

          this.scrollBubbleLifecycle?.touch();

          isLoading = true;
          try {
            const target = e.currentTarget as HTMLElement;
            const { scrollTop, scrollHeight, clientHeight } = target;

            if (scrollTop < clientHeight * this.minimumNumberOfScreensToCache) {
              this.loadMoreChapters("up");
            } else if (
              scrollHeight - scrollTop - clientHeight <
              clientHeight * this.minimumNumberOfScreensToCache
            ) {
              this.loadMoreChapters("down");
            }
          } finally {
            setTimeout(() => (isLoading = false));
          }

          this.checkActiveVersePosition();
        },
        dataset: listen,
      },
      () => {
        const selectedTranslation = this.state.translation.val;
        const isReady = this.app.translationManager.isLoaded(selectedTranslation);
        const isLoading = this.app.translationManager.isLoading(selectedTranslation);
        return isReady
          ? this.chapter(this.state.verse.val)
          : isLoading
            ? this.renderLoadingState()
            : this.renderLoadingState();
      },
    );
  }

  isAboveViewport: State<boolean> = van.state(false);
  isBelowViewport: State<boolean> = van.state(false);

  checkActiveVersePosition() {
    const activeVerse = this.el.querySelector(".verse-container.active");
    if (activeVerse) {
      const containerRect = this.el.getBoundingClientRect();
      const rect = activeVerse.getBoundingClientRect();
      this.isAboveViewport.val = rect.bottom < containerRect.top;
      this.isBelowViewport.val = rect.top > containerRect.bottom;
    }
  }

  onUnmount(): void {
    this.scrollBubbleLifecycle?.destroy();
    this.scrollBubbleLifecycle = null;
  }

  chapter(ref: VerseRef) {
    const sameChapter = van.derive(() => this.state.verse.val.isSameChapter(ref));

    return div(
      { class: () => "chapter" },
      () =>
        (sameChapter.val &&
          div({
            class: () =>
              (this.isAboveViewport.val && "above-viewport") ||
              (this.isBelowViewport.val && "below-viewport") ||
              "",
            onclick: () => {
              this.el
                .querySelector(".verse-container.active")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            },
          })) ||
        div(),
      h2(
        {
          class: () => `chapter-title${sameChapter.val ? " active" : ""}`,
          onclick: () => this.app.commandPalette.open({ topCategory: GoToVerseCategoryID }),
        },
        `${ref.book} ${ref.chapter}`,
      ),

      (this.app.translationManager.getChapter(ref.book, ref.chapter, this.state.translation.val) ?? []).map(
        entry => {
          const text = entry.status === "present" ? (entry.text ?? "") : "";
          const verse = new VerseRef(entry.reference.book, entry.reference.chapter, entry.reference.verse);
          return div(
            {
              class: () =>
                this.state.verse.val.isSame(verse) ? "active verse-container" : "verse-container",
            },
            div(
              {
                class: `verse${text?.includes("#") ? " paragraph-break" : ""}`,
                onclick: () => (this.state.verse.val = verse),
                oncontextmenu: (e: MouseEvent) => {
                  e.preventDefault();
                  this.app.verseState.val = verse;
                  this.app.commandPalette.open({ topCategory: TSKCrossRefCategoryID });
                },
              },
              highlight(`${verse.verse} ${text}`, VerseHighlightPatterns),
            ),
            () =>
              this.state.verse.val.isSame(verse)
                ? div(
                    { class: "info-container" },
                    div(
                      { class: "buttons" },
                      this.verseActions.val
                        .filter(action => !action.isAvailable || action.isAvailable({ verse }))
                        .map(action =>
                          div(
                            {
                              class: "icon-button",
                              title: action.name,
                              onclick: (event: MouseEvent) => {
                                event.stopPropagation();
                                const element = ((event.currentTarget as HTMLElement)
                                  .closest(".info-container")
                                  ?.querySelector(".content-placeholder") ||
                                  event.currentTarget) as HTMLElement;
                                element.textContent = "";

                                element.focus();

                                action.onTrigger({ verse, event, element });
                                document.body.addEventListener(
                                  "click",
                                  (e: MouseEvent) => {
                                    e.stopPropagation();
                                    this.verseActions.val = [...this.verseActions.val]; // trigger reactivity to reset the buttons
                                  },
                                  { once: true },
                                );
                              },
                            },
                            renderIcon(action.icon),
                          ),
                        ),
                    ),
                    div({ class: "content-placeholder" }),
                  )
                : div(),
          );
        },
      ),
    );
  }

  loadMoreChapters(direction: "up" | "down") {
    const current = direction === "up" ? this.cacheStart : this.cacheEnd;
    if (!current) return;

    const newChapters: HTMLElement[] = [];
    let nextRef: VerseRef | null = current;
    for (let i = 0; i < this.numberOfChaptersToLoadAtATime; i++) {
      const nextChapter: { book: string; chapter: number; verse: number } =
        direction === "up"
          ? this.app.translationManager.getPreviousChapter(nextRef, this.state.translation.val)
          : this.app.translationManager.getNextChapter(nextRef, this.state.translation.val);
      nextRef = new VerseRef(nextChapter.book, nextChapter.chapter, nextChapter.verse);
      newChapters.push(this.chapter(nextRef));
    }

    if (direction === "up") {
      this.el.prepend(...newChapters.reverse());
      this.cacheStart = nextRef;
    } else {
      this.el.append(...newChapters);
      this.cacheEnd = nextRef;
    }
    this.trimCache(direction);
  }

  trimCache(direction: "up" | "down") {
    const chapters = Array.from(this.el.children);
    if (chapters.length > this.maxChaptersToCache) {
      const excess = chapters.length - this.maxChaptersToCache;
      for (let i = 0; i < excess; i++) {
        if (direction === "up") {
          this.el.removeChild(chapters[chapters.length - 1 - i]);
          const previous = this.app.translationManager.getPreviousChapter(
            this.cacheEnd!,
            this.state.translation.val,
          );
          this.cacheEnd = new VerseRef(previous.book, previous.chapter, previous.verse);
        } else {
          this.el.removeChild(chapters[i]);
          const next = this.app.translationManager.getNextChapter(
            this.cacheStart!,
            this.state.translation.val,
          );
          this.cacheStart = new VerseRef(next.book, next.chapter, next.verse);
        }
      }
    }
  }

  serializeState(): string {
    return JSON.stringify({
      verse: {
        book: this.state.verse.val.book,
        chapter: this.state.verse.val.chapter,
        verse: this.state.verse.val.verse,
      },
      translation: this.state.translation.val,
    } satisfies SerializedVerseScreenState);
  }

  deserializeState(str: string): VerseScreenState {
    try {
      const state = JSON.parse(str) as SerializedVerseScreenState;
      const verse = new VerseRef(state.verse.book, state.verse.chapter, state.verse.verse);
      const translation = state.translation || this.state.translation.val;
      return { verse, translation };
    } catch (error) {
      this.app.console.error("Failed to deserialize VerseScreen state", error);
      return this.getState();
    }
  }
}

/**
 * Owns the transient draggable verse-position bubble used by the reader.
 *
 * `touch()` mounts or refreshes the bubble and schedules auto-hide. Pointer hold
 * previews a verse based on its relative position in `VerseRef` order; pointer
 * release commits that verse, while pointer cancellation releases without
 * committing.
 *
 * @remarks
 * The helper is not attached to a framework view lifecycle automatically. Its
 * owner must call `destroy()` to clear the timer and remove the mounted bubble;
 * `VerseScreen` does so from its unmount hook.
 *
 * @see VerseScreen
 * @see TranslationManager
 */
class ScrollBubbleLifecycle {
  private bubble: HTMLElement | null = null;
  private hideTimer: number | null = null;
  private isHolding = van.state(false);

  constructor(
    private verse: State<VerseRef>,
    private translations: TranslationManager,
    private getTranslation: () => translation,
    private hideDelayMs = 3000,
    private mountTarget: HTMLElement = document.body,
  ) {}

  touch(): void {
    if (!this.bubble) {
      this.bubble = this.createBubble();
      this.mountTarget.appendChild(this.bubble);
    }

    if (this.isHolding.val) return;

    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }

    this.hideTimer = window.setTimeout(() => {
      this.hideTimer = null;
      this.removeBubble();
    }, this.hideDelayMs);
  }

  destroy(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.removeBubble();
  }

  private removeBubble(): void {
    this.bubble?.remove();
    this.bubble = null;
  }

  private createBubble(): HTMLElement {
    const dragVerse = van.state(this.verse.val);

    return div(
      {
        class: "scroll-bubble",
        style: () =>
          `top: ${10 + this.translations.getDistance(dragVerse.val, this.getTranslation()) * 80}vh`,
        onpointerdown: (e: PointerEvent) => {
          e.stopPropagation();
          e.preventDefault();

          const target = e.currentTarget as HTMLElement;
          target.setPointerCapture(e.pointerId);

          this.isHolding.val = true;
          if (this.hideTimer !== null) {
            window.clearTimeout(this.hideTimer);
            this.hideTimer = null;
          }
          dragVerse.val = this.verse.val;
        },
        onpointermove: (moveEvent: PointerEvent) => {
          if (!this.isHolding.val) return;

          const height = window.innerHeight;
          const width = window.innerWidth;
          const sections = 4;
          const sectionPositions = new Array(sections).fill(0);

          const y = moveEvent.clientY / 0.8 - height * 0.1;
          const x = moveEvent.clientX;
          const csection = Math.max(0, Math.min(sections - 1, Math.floor((1 - x / width) * sections)));
          sectionPositions[csection] = y / height - 0.5;
          for (let i = csection + 1; i < sections; i++) if (i !== csection) sectionPositions[i] = 0;

          const distance =
            0.5 + sectionPositions.reduce((acc, newVal, idx) => acc + (newVal || 0) / Math.pow(4, idx), 0);

          const position = this.translations.getReferenceAtDistance(distance, this.getTranslation());
          dragVerse.val = new VerseRef(position.book, position.chapter, 1);
        },
        onpointerup: (e: PointerEvent) => {
          if (!this.isHolding.val) return;
          const target = e.currentTarget as HTMLElement;
          if (target.hasPointerCapture(e.pointerId)) {
            target.releasePointerCapture(e.pointerId);
          }

          this.isHolding.val = false;
          this.verse.val = dragVerse.val;
          this.touch();
        },
        onpointercancel: (e: PointerEvent) => {
          if (!this.isHolding.val) return;
          const target = e.currentTarget as HTMLElement;
          if (target.hasPointerCapture(e.pointerId)) {
            target.releasePointerCapture(e.pointerId);
          }

          this.isHolding.val = false;
        },
      },
      span(
        {
          class: () =>
            this.isHolding.val ? "scroll-bubble-label scroll-bubble-label-visible" : "scroll-bubble-label",
        },
        () => dragVerse.val.toString(),
      ),
      span({
        class: "scroll-bubble-handle",
        "aria-hidden": "true",
        dataset: () => !this.isHolding.val && (dragVerse.val = this.verse.val),
      }),
    );
  }
}
