# Framework text highlighter

`packages/framework/src/highlighter.ts` exports the `HighlightRule` type and `highlight(text, patterns)`. It returns VanJS `ChildDom`, so callers can pass the result directly into a VanJS element.

## Rule shape

```ts
import van from "vanjs-core";
import { highlight, type HighlightRule } from "@touchgrass/framework";

const { b, span } = van.tags;
const rules: HighlightRule[] = [
  {
    regEXP: /@(\w+)/,
    callback: value => b(`@${value}`),
  },
  {
    regEXP: /\*\*(.*?)\*\*/,
    children: [{ regEXP: /_(.*?)_/, callback: value => span({ class: "italic" }, value) }],
    callback: content => b(content),
  },
];
```

A leaf rule has a `callback(string) => ChildDom`. A nested rule supplies `children: HighlightRule[]` and receives the recursively highlighted `ChildDom` in its callback. For either rule, the callback input is the first capture group when one exists, otherwise the whole match.

## Matching behavior

- Each call clones the supplied regexes and ensures the global flag is present, avoiding mutation of caller regex `lastIndex` across calls.
- The earliest next match wins. If multiple patterns match at the same position, array order decides because the first pattern is retained on ties.
- Text before and after matches is returned unchanged.
- Zero-length matches advance the cursor by at least one UTF-16 code unit, so the scan cannot get stuck.
- Nested rules re-run `highlight()` on the captured/raw matched content; only the supplied explicit `children` rules are applied in that pass.

Keep patterns safe for the intended input and avoid pathological regular expressions. This helper is a renderer, not a Markdown parser or sanitizer; callbacks should create DOM nodes rather than inject untrusted HTML.
