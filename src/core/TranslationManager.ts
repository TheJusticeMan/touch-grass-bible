import { App, van } from "@touchgrass/framework";
import { BibleRuntime, type BibleSearchHit, type VerseEntry, type VerseLookup } from "../models/BibleRuntime";
import type { ScriptureRange, ScriptureRef } from "../models/Scripture";
import { parseTranslationCatalog, type TranslationManifestEntry } from "../models/TranslationCatalog";
import type { translation } from "../models/VerseRef";

/** Owns validated, complete-in-memory translation runtimes for the application. */
export class TranslationManager {
  readonly availableTranslations: translation[] = ["KJV"];
  readonly loadingTranslations = van.state<translation[]>([]);
  readonly loadedTranslations = van.state<translation[]>([]);
  private readonly pendingLoads = new Map<translation, Promise<BibleRuntime>>();
  private readonly metadataByCode = new Map<translation, TranslationManifestEntry>();
  private readonly loadingSet = new Set<translation>();
  private readonly runtimes = new Map<translation, BibleRuntime>();
  private metadataLoaded = false;

  constructor(private readonly app: App) {}

  normalizeVersion(version: translation): translation {
    return version.trim().toUpperCase();
  }

  getLoadedTranslation(version: translation): BibleRuntime | undefined {
    return this.runtimes.get(this.normalizeVersion(version));
  }

  async ensureLoaded(version: translation): Promise<BibleRuntime> {
    const normalizedVersion = this.normalizeVersion(version);
    const loaded = this.runtimes.get(normalizedVersion);
    if (loaded) return loaded;
    await this.loadTranslation(normalizedVersion);
    const runtime = this.runtimes.get(normalizedVersion);
    if (!runtime) throw new Error(`Translation did not become available after loading: ${normalizedVersion}`);
    return runtime;
  }

  async loadAvailableTranslations(): Promise<void> {
    if (this.metadataLoaded) return;

    try {
      const payload = await this.app.files.loadJSON<unknown>("assets/translations/catalog.json");
      const catalog = parseTranslationCatalog(payload);
      this.metadataByCode.clear();
      for (const entry of catalog.translations) this.metadataByCode.set(entry.id, entry);
      this.availableTranslations.splice(
        0,
        this.availableTranslations.length,
        ...catalog.translations.map(entry => entry.id),
      );
      this.metadataLoaded = true;
    } catch (error) {
      this.metadataByCode.clear();
      this.app.console.error("Failed to load translation catalog.", error);
      throw error;
    }
  }

  getTranslationMetadata(version: translation): TranslationManifestEntry | undefined {
    return this.metadataByCode.get(this.normalizeVersion(version));
  }

  getTranslationDisplayName(version: translation): string {
    const normalized = this.normalizeVersion(version);
    return this.getTranslationMetadata(normalized)?.name ?? normalized;
  }

  getTranslationShortName(version: translation): string {
    const normalized = this.normalizeVersion(version);
    return this.getTranslationMetadata(normalized)?.shortName ?? normalized;
  }

  async loadTranslation(version: translation): Promise<void> {
    if (!this.metadataLoaded) await this.loadAvailableTranslations();
    const code = this.normalizeVersion(version);
    if (this.runtimes.has(code)) return;
    if (!this.availableTranslations.includes(code)) throw new Error(`Unknown translation: ${code}`);

    const existing = this.pendingLoads.get(code);
    if (existing) {
      await existing;
      return;
    }

    const manifest = this.metadataByCode.get(code);
    if (!manifest) throw new Error(`Unknown translation: ${code}`);
    this.loadingSet.add(code);
    this.loadingTranslations.val = [...this.loadingSet];
    const loadTask = (async () => {
      const data = await this.app.files.loadJSON<unknown>(`assets/translations/${manifest.asset.path}`);
      const runtime = BibleRuntime.fromLegacyJson(code, data);
      if (code === "KJV" && runtime.coverage !== "complete") {
        throw new Error("KJV must contain all canonical books before the app can start.");
      }
      this.runtimes.set(code, runtime);
      this.loadedTranslations.val = [...new Set([...this.loadedTranslations.val, code])];
      return runtime;
    })();
    this.pendingLoads.set(code, loadTask);

    try {
      await loadTask;
    } catch (error) {
      this.app.console.error(`Failed to load translation ${code}`, error);
      throw error;
    } finally {
      this.loadingSet.delete(code);
      this.loadingTranslations.val = [...this.loadingSet];
      this.pendingLoads.delete(code);
    }
  }

  getVerse(reference: Pick<ScriptureRef, "book" | "chapter" | "verse">, version: translation): VerseLookup {
    return this.requireLoaded(version).getVerse(reference);
  }

  getVerseText(
    reference: Pick<ScriptureRef, "book" | "chapter" | "verse">,
    version: translation,
  ): string | undefined {
    return this.requireLoaded(version).getVerseText(reference);
  }

  getRangeText(range: ScriptureRange, version: translation, limit = 10): string | undefined {
    return this.requireLoaded(version).getRangeText(range, limit);
  }

  getChapter(book: string, chapter: number, version: translation): VerseEntry[] | undefined {
    return this.requireLoaded(version).getChapter(book, chapter);
  }

  search(query: string, version: translation, limit = 50): BibleSearchHit[] {
    return this.requireLoaded(version).search(query, limit);
  }

  getRandomVerse(version: translation, random?: () => number): ScriptureRef {
    return this.requireLoaded(version).getRandomVerse(random);
  }

  getDistance(reference: Pick<ScriptureRef, "book" | "chapter" | "verse">, version: translation): number {
    return this.requireLoaded(version).getDistance(reference);
  }

  getReferenceAtDistance(distance: number, version: translation): ScriptureRef {
    return this.requireLoaded(version).getReferenceAtDistance(distance);
  }

  getNextChapter(
    reference: Pick<ScriptureRef, "book" | "chapter" | "verse">,
    version: translation,
  ): ScriptureRef {
    return this.requireLoaded(version).getNextChapter(reference);
  }

  getPreviousChapter(
    reference: Pick<ScriptureRef, "book" | "chapter" | "verse">,
    version: translation,
  ): ScriptureRef {
    return this.requireLoaded(version).getPreviousChapter(reference);
  }

  isLoaded(version: translation): boolean {
    return this.runtimes.has(this.normalizeVersion(version));
  }

  isLoading(version: translation): boolean {
    return this.loadingSet.has(this.normalizeVersion(version));
  }

  private requireLoaded(version: translation): BibleRuntime {
    const code = this.normalizeVersion(version);
    const runtime = this.runtimes.get(code);
    if (!runtime) throw new Error(`Translation is not loaded: ${code}`);
    return runtime;
  }
}
