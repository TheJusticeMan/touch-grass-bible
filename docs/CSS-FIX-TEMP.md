# CSS contribution guide

This guide replaces the old temporary CSS-fix notes. It describes ownership and safe verification; it is not a fresh visual audit or a promise that every legacy rule already follows these conventions.

## Stylesheet ownership

- `src/main.css` - app-level tokens and global reader/base styles.
- `packages/framework/src/App.css` - shared shell.
- `packages/framework/src/CommandPalette.css` - palette layout and states.
- `packages/framework/src/UIComponents.css` - reusable controls and menus.
- `packages/framework/src/Workspace/Workspace.css` - panel, tab, split, and floating-view layout.
- Feature styles live beside their source, for example `src/ui/VerseScreen.css` and CSS under `src/plugins/`.

Check the actual tree before adding a path; older docs may name files that have moved.

## Working conventions

- Reuse semantic CSS custom properties for colors, spacing, dimensions, radii, shadows, and motion where the current token system has them. Add a token rather than repeating a value across components.
- Keep selectors scoped to the owning shell, framework component, or plugin. Avoid global rules that suppress scroll, text selection, focus, or native form affordances without a documented need.
- Include hover, pressed, disabled, and `:focus-visible` states for interactive controls; account for touch sizing, reduced motion, narrow viewports, and safe areas when relevant.
- Preserve class names and DOM structure consumed by the VanJS renderer and workspace behavior. Change CSS and the component markup together when the contract changes.
- Keep color contrast and keyboard focus visible on translucent surfaces.

## Verification

`npm run lint:css` builds the Capacitor-targeted bundle before linting `dist/main.css`; it invokes data preparation and may need network access. Check the exact target stylesheet and rendered state for UI changes, then run `npm run lint` when appropriate. Do not commit generated `dist/` output unless the task specifically requires it.
