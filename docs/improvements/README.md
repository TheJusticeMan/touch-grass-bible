# Candidate improvement reviews

These pages are review prompts, not a prioritized or approved roadmap. They include ideas gathered at different points in the codebase's evolution. Before implementing any item, confirm that the behavior is still missing in current source/tests, identify the owner, and create a task with acceptance criteria.

## Review areas

- [`core.md`](core.md) - bootstrap, settings, scripture models, reader, and persisted data.
- [`framework.md`](framework.md) - shared palette, workspace, state, views, UI, and lifecycle.
- [`plugins.md`](plugins.md) - feature plugins, async UX, and plugin data.
- [`platform.md`](platform.md) - web/Electron/Capacitor adapters, packaging, offline behavior, and security.

## How to use this list

1. Reproduce or demonstrate the issue against the current app.
2. Check whether later work already addressed it.
3. Define a focused test and user-visible outcome before editing.
4. Update or remove the candidate after the work is accepted; do not treat old priority labels as current severity.
