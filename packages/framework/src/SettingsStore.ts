import { deepMerge } from "./deepMerge";

type SettingsStoreOptions<T extends object> = {
  defaultValue: T;
  fileManager: {
    loadConfigObject: <U>(name: string) => Promise<U>;
    saveConfigObject: <U>(name: string, content: U) => Promise<void>;
  };
  fileName: string;
  defaultSaveDelayMs?: number;
};

/**
 * Small typed facade for loading, merging, and saving one settings object.
 *
 * A store combines the configured defaults, caller-provided base values, and
 * persisted values, with persisted fields taking precedence. It keeps the latest
 * value in memory and supports both immediate persistence and a resettable
 * delayed save for frequently changing settings.
 *
 * @typeParam T - Settings object shape; this class does not perform runtime schema validation.
 * @remarks
 * `saveAfterDelay()` replaces the pending timer and starts a save when it fires;
 * `dispose()` cancels a pending timer but does not flush it. Hosts should decide
 * when to dispose and should handle write failures through the file manager's
 * behavior or an explicit immediate `save()` call.
 *
 * @example
 * ```ts
 * const store = new SettingsStore({ defaultValue, fileManager, fileName: "reader" });
 * const settings = await store.load();
 * await store.save({ ...settings, fontSize: 18 });
 * ```
 *
 * @see deepMerge
 */
export class SettingsStore<T extends object> {
  private currentValue: T;
  private saveTimeoutId: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: SettingsStoreOptions<T>) {
    this.currentValue = options.defaultValue;
  }

  get value(): T {
    return this.currentValue;
  }

  async load(base: Partial<T> = {}): Promise<T> {
    const loaded = ((await this.options.fileManager.loadConfigObject<Partial<T>>(this.options.fileName)) ||
      {}) as Partial<T> | undefined;
    const loadedSettings = loaded || {};
    this.currentValue = deepMerge(this.options.defaultValue, deepMerge(base, loadedSettings));
    return this.currentValue;
  }

  async save(value: T = this.currentValue): Promise<void> {
    this.currentValue = value;
    await this.options.fileManager.saveConfigObject(this.options.fileName, value);
    return;
  }

  saveAfterDelay(value: T = this.currentValue, delay: number = this.options.defaultSaveDelayMs || 500): void {
    this.currentValue = value;
    if (this.saveTimeoutId !== null) {
      clearTimeout(this.saveTimeoutId);
      this.saveTimeoutId = null;
    }
    this.saveTimeoutId = setTimeout(() => {
      void this.save();
      this.saveTimeoutId = null;
    }, delay);
  }

  dispose(): void {
    if (this.saveTimeoutId !== null) {
      clearTimeout(this.saveTimeoutId);
      this.saveTimeoutId = null;
    }
  }
}
