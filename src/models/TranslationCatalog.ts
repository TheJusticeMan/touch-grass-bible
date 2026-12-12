export type TranslationManifestEntry = Readonly<{
  id: string;
  name: string;
  shortName: string;
  language: string | null;
  source: Readonly<{ provider: string; module: string | null; edition: string | null }>;
  rights: Readonly<{ statement: string | null }>;
  asset: Readonly<{ path: string; sha256: string; bytes: number }>;
}>;

export type TranslationCatalog = Readonly<{
  schemaVersion: 1;
  defaultTranslation: string;
  translations: readonly TranslationManifestEntry[];
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`Translation catalog: ${field} must be a non-empty string.`);
  return value.trim();
}

function nullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") throw new Error(`Translation catalog: ${field} must be a string or null.`);
  return value.trim() || null;
}

/** Validate the generated, versioned translation catalog before exposing it to the app. */
export function parseTranslationCatalog(payload: unknown): TranslationCatalog {
  if (!isRecord(payload) || payload.schemaVersion !== 1 || !Array.isArray(payload.translations)) {
    throw new Error("Translation catalog has an unsupported or invalid schema.");
  }
  const defaultTranslation = requiredString(payload.defaultTranslation, "defaultTranslation");
  const ids = new Set<string>();
  const assetPaths = new Set<string>();
  const translations = payload.translations.map((raw, index): TranslationManifestEntry => {
    if (!isRecord(raw) || !isRecord(raw.source) || !isRecord(raw.rights) || !isRecord(raw.asset)) {
      throw new Error(`Translation catalog entry ${index} is malformed.`);
    }
    const id = requiredString(raw.id, `translations[${index}].id`);
    if (id !== id.toUpperCase() || !/^[A-Z0-9][A-Z0-9 ]*$/.test(id)) {
      throw new Error(`Translation catalog entry has an invalid ID: ${id}`);
    }
    const assetPath = requiredString(raw.asset.path, `translations[${index}].asset.path`);
    if (assetPath !== `${id}.json` || assetPath.includes("/") || assetPath.includes("\\")) {
      throw new Error(`Translation catalog entry has an unsafe asset path: ${assetPath}`);
    }
    const sha256 = requiredString(raw.asset.sha256, `translations[${index}].asset.sha256`);
    if (!/^[a-f0-9]{64}$/.test(sha256))
      throw new Error(`Translation catalog entry has an invalid SHA-256: ${id}`);
    const bytes = raw.asset.bytes;
    if (!Number.isSafeInteger(bytes) || (bytes as number) < 1) {
      throw new Error(`Translation catalog entry has an invalid byte length: ${id}`);
    }
    if (ids.has(id) || assetPaths.has(assetPath))
      throw new Error(`Duplicate translation catalog entry: ${id}`);
    ids.add(id);
    assetPaths.add(assetPath);
    return Object.freeze({
      id,
      name: requiredString(raw.name, `translations[${index}].name`),
      shortName: requiredString(raw.shortName, `translations[${index}].shortName`),
      language: nullableString(raw.language, `translations[${index}].language`),
      source: Object.freeze({
        provider: requiredString(raw.source.provider, `translations[${index}].source.provider`),
        module: nullableString(raw.source.module, `translations[${index}].source.module`),
        edition: nullableString(raw.source.edition, `translations[${index}].source.edition`),
      }),
      rights: Object.freeze({
        statement: nullableString(raw.rights.statement, `translations[${index}].rights.statement`),
      }),
      asset: Object.freeze({ path: assetPath, sha256, bytes: bytes as number }),
    });
  });
  if (!ids.has(defaultTranslation))
    throw new Error("Translation catalog default is not present in its entries.");
  return Object.freeze({
    schemaVersion: 1,
    defaultTranslation,
    translations: Object.freeze(translations),
  });
}
