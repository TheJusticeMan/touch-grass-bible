# Core improvement review prompts

Candidate questions for a future, scoped review; these are not confirmed defects or approved priorities. Reproduce against current code/tests before opening implementation work.

## Startup and settings

- `src/main.ts`, `src/config/TGAppSettings.ts`, and `src/core/TranslationManager.ts`: Are settings/data-load failures surfaced with enough context and a usable fallback? Is the `schemaVersion` field used for concrete migrations, and are imported settings validated before assignment?
- `src/plugins/Settings.ts`: Is the scope of export/import/reset clear to users and consistent with what the feature claims? Add tests before changing what data reset removes.

## Scripture and topic models

- `src/models/VerseRef.ts`: Do malformed OSIS input, unknown translations, missing data, and chapter-boundary navigation have explicit expected behavior and regression coverage?
- `src/models/BibleTopics.ts`: Would an OSIS reverse index materially improve `getTopicsFromVerse` for real data sizes? Benchmark first; preserve merge/serialization semantics.
- `src/models/booksOfTheBible.ts`: Would one canonical metadata record reduce duplicated book/code information without breaking existing exports?

## Reader and app state

- `src/ui/VerseScreen.ts` and `src/main.ts`: Are reader mount/unmount, verse actions, app-level state synchronization, and scroll behavior tested through the user-visible flow?
- `src/main.css` and `src/ui/VerseScreen.css`: Are focus, touch targets, text selection, and responsive reader behavior consistent with current accessibility goals?

Use focused tests such as `VerseRef.extended.test.ts`, `BibleTopics.test.ts`, `main.test.ts`, and `pinchZoom.test.ts` when changing these areas.
