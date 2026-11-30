# Plugin improvement review prompts

These questions are candidate review topics, not statements that current features are broken. Confirm the relevant plugin and its tests before planning a change. The current app tree uses Knowledge Base and Journal; older references to separate `Bookmarks.ts` or `Notes/` plugins are obsolete.

## AI and asynchronous flows

- `src/plugins/AI/`: Are provider/network errors, cancellation, settings, and disabled prerequisites explained clearly? Do retries avoid stale results and duplicate work?
- `src/plugins/AI/AIChatView.ts` and related CSS/tests: Are streaming state, message history, cancellation, and error recovery observable and cleaned up on view teardown?
- `src/plugins/AI/AIEmbeddingSearch.ts`: Are embedding asset prerequisites and search ranking communicated clearly? Test data-loading and empty/error cases.

## Personal study and reading

- `src/plugins/KnowledgeBase/`: Are topic/verse operations, persistence, search, and workspace views covered after tab/panel movement?
- `src/plugins/Journal/`: Are editable entries, linked verses, autosave/history behavior, and reset/export scope clear?
- `src/plugins/ReadingPlans.ts`: Are plan progress and daily selection behavior tested at day/week boundaries?
- `src/plugins/Translations.ts`: Do selected translation and reader state stay synchronized when changing active views?

## Search, indexes, and extension APIs

- `src/plugins/Search.ts`, `TSK.ts`, `TopicalBible.ts`, and `NavesTopicalBible/`: Are parser edge cases, source labels, loading feedback, and link navigation covered?
- `src/core/ToolsAPI.ts`: Keep argument validation, owner-scoped unregister, duplicate-name handling, and failures tested if tool APIs change.
- `src/core/Plugin.ts`: Keep registration rollback, repeated enable/disable, and cleanup tests current.
- `src/plugins/Settings.ts`: Verify settings import/export/reset semantics and external-plugin UX against the actual data scope.

Use `src/plugins/StudyTools.test.ts`, per-feature tests, and `src/core/ToolsAPI.test.ts` as starting points.
