export const DEFAULT_CATEGORY_ORDER: string[] = [
  "knowledge-base-verse-list",
  "tsk-cross-ref",
  "knowledge-base",
  "go-to-verse",
  "topics",
  "bible-search",
  "ai-embedding-search",
  "translations",
  "my-notes",
  "journal",
  "settings",
  "study-assistant",
];

export const COMMAND_PALETTE_CONFIG_NAME = "command-palette";

export type CommandPaletteSettings = {
  categoryOrder: string[];
  disabledPalettes: string[];
};

export const DEFAULT_COMMAND_PALETTE_SETTINGS: CommandPaletteSettings = {
  categoryOrder: DEFAULT_CATEGORY_ORDER,
  disabledPalettes: [],
};
