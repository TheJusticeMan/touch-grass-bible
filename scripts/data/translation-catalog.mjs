export function createTranslationCatalog(metadata, assetRecords) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("Translation source metadata must be an object.");
  }
  const assetsByFile = new Map(assetRecords.map(asset => [asset.file, asset]));
  const usedFiles = new Set();
  const ids = new Set();
  const translations = [];

  for (const [catalogKey, rawInfo] of Object.entries(metadata)) {
    if (!rawInfo || typeof rawInfo !== "object" || Array.isArray(rawInfo)) {
      throw new Error(`Invalid translation metadata entry: ${catalogKey}`);
    }
    const info = rawInfo;
    const id = String(info.shortname ?? catalogKey)
      .trim()
      .toUpperCase();
    const assetPath = `${id}.json`;
    if (!/^[A-Z0-9][A-Z0-9 ]*$/.test(id)) throw new Error(`Unsafe translation ID: ${id}`);
    if (ids.has(id)) throw new Error(`Duplicate translation ID: ${id}`);
    const asset = assetsByFile.get(assetPath);
    if (!asset) throw new Error(`No translation file exists for catalog entry ${id} (${assetPath}).`);
    ids.add(id);
    usedFiles.add(assetPath);
    translations.push({
      id,
      name: String(info.name ?? id).trim() || id,
      shortName: String(info.shortname ?? id).trim() || id,
      language: typeof info.lang === "string" && info.lang.trim() ? info.lang.trim() : null,
      source: {
        provider: "BibleSuperSearch",
        module: typeof info.module === "string" && info.module.trim() ? info.module.trim() : null,
        edition: typeof info.year === "string" && info.year.trim() ? info.year.trim() : null,
      },
      rights: {
        statement:
          typeof info.copyright_statement === "string" && info.copyright_statement.trim()
            ? info.copyright_statement.trim()
            : null,
      },
      asset: {
        path: assetPath,
        sha256: asset.sha256,
        bytes: asset.bytes,
      },
    });
  }

  for (const file of assetsByFile.keys()) {
    if (!usedFiles.has(file)) throw new Error(`Translation file has no catalog entry: ${file}`);
  }
  if (!ids.has("KJV")) throw new Error("Translation catalog must include KJV.");
  return { schemaVersion: 1, defaultTranslation: "KJV", translations };
}
