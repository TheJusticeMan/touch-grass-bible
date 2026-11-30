# Project coding rules

Follow the touched file's existing style and configured ESLint/Prettier rules. These project-specific rules capture behavior and design intent that a formatter cannot express.

## TypeScript and reactive state

- Prefer explicit types for public contracts; use `unknown` or narrow unions instead of `any`.
- Keep small callbacks concise when readable. Use braces for multi-step logic, error paths, and lifecycle cleanup.
- Use fluent mutators for builders, registrars, and lifecycle helpers when the API supports it.
- Use `van.state` and `van.derive` for local/derived reactive state instead of manually mirrored variables. Guard two-way synchronization to avoid loops.
- Replace arrays/objects in VanJS state rather than relying on in-place mutation.
- Return an explicit boolean from command-palette click callbacks: `true` closes the palette, `false` keeps it open.
- Give dynamically reordered palette commands stable keys; async status does not belong in selectable items.

## UI, lifecycle, and accessibility

- Prefer semantic controls (`button`, `input`, etc.) over clickable generic elements. Preserve labels, focus visibility, keyboard operation, and status announcements.
- Pair listeners, timers, observers, and pending work with cleanup in the owning view/component/plugin lifecycle.
- Keep singleton view detach/reuse separate from final destruction and resource disposal.
- Use the shared framework UI primitives when they fit; avoid unowned global listeners and constructor-time side effects.

## CSS

- Define and reuse custom properties for colors, spacing, sizing, radii, and shadows; use semantic tokens where possible.
- Keep app-wide tokens in `src/main.css`, framework controls in `packages/framework/src/*.css`, and plugin-specific styles beside the plugin.
- Preserve keyboard-visible states, touch target sizing, reduced-motion behavior, and responsive/safe-area considerations when changing interactive styles.

## Security and compatibility

- Treat persisted files, imported settings, plugin source, and IPC payloads as untrusted input; validate at the boundary.
- External plugins are trusted arbitrary JavaScript, not sandboxed. Preserve platform gates, path/name checks, and Electron preload isolation.
- Keep the shared framework package independent of app aliases and platform implementations.
- Preserve compatibility with saved workspace/settings data or provide an explicit migration/fallback.
