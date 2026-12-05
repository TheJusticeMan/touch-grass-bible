export function resolveAvailableTranslation(
  requested: string | undefined,
  defaultTranslation: string,
  availableTranslations: string[],
): string {
  const target = (requested?.trim() || defaultTranslation).toUpperCase();
  const match = availableTranslations.find(code => code.trim().toUpperCase() === target);
  if (!match) throw new Error(`Translation is not available: ${requested ?? target}`);
  return match;
}
