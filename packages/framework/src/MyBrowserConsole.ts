export interface BrowserConsole extends Console {
  enabled: boolean;
  consoleName: string;
  header(style?: string, ...args: unknown[]): void;
}

export interface BrowserConsoleConstructor {
  new (enabled?: boolean, consoleName?: string): BrowserConsole;
}

class BrowserConsoleImpl {
  constructor(
    public enabled = true,
    public consoleName = "Console:",
  ) {
    return new Proxy(this, {
      get(target, property, receiver) {
        if (typeof property !== "string" || property in target) {
          return Reflect.get(target, property, receiver);
        }

        if (property === "header") {
          return (style = "", ...args: unknown[]) => {
            if (target.enabled) {
              console.log(`%c${target.consoleName}`, style, ...args);
            }
          };
        }

        const method = Reflect.get(console, property);
        if (typeof method !== "function") return () => {};

        return (conditionOrArg?: unknown, ...args: unknown[]) => {
          if (!target.enabled) return;

          if (property === "assert") {
            console.assert(
              Boolean(conditionOrArg),
              ...(typeof args[0] === "string" && args[0].includes("%")
                ? [`${target.consoleName} ${args[0]}`, ...args.slice(1)]
                : [target.consoleName, ...args]),
            );
            return;
          }

          const methodArgs =
            conditionOrArg === undefined
              ? [target.consoleName]
              : typeof conditionOrArg === "string" && conditionOrArg.includes("%")
                ? [`${target.consoleName} ${conditionOrArg}`, ...args]
                : [target.consoleName, conditionOrArg, ...args];

          Reflect.apply(method, console, methodArgs);
        };
      },
    });
  }
}

/**
 * A proxy wrapper for the browser console that can enable or disable logging,
 * caches wrapped methods, preserves format specifiers (%c, %s, etc.), and
 * prefixes console output with a custom name.
 *
 * @example
 * ```typescript
 * const myConsole = new BrowserConsole(true, 'From app');
 * myConsole.log('Hello, world!');
 * // Output: From app Hello, world!
 *
 * myConsole.log('%cStyled output', 'color: #00ffff; font-weight: bold;');
 * // Output: From app Styled output (styled in cyan)
 * ```
 */
export const BrowserConsole = BrowserConsoleImpl as unknown as BrowserConsoleConstructor;
