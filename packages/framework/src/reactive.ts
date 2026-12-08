import van, { State } from "vanjs-core";

export type stateMapping<T extends Record<string, unknown>> = {
  [P in keyof T]: State<T[P]>;
};

export function reactive<T extends Record<string, unknown>>(data: T): stateMapping<T> {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, van.state(value)]),
  ) as stateMapping<T>;
}

export function fromReactive<T extends Record<string, unknown>>(reactiveData: stateMapping<T>): T {
  return Object.fromEntries(Object.entries(reactiveData).map(([key, state]) => [key, state.val])) as T;
}

export function mergeReactive<T extends Record<string, unknown>>(
  target: stateMapping<T>,
  source: Partial<T>,
): stateMapping<T> {
  for (const key in source) void (target[key] && (target[key].val = source[key] as T[typeof key]));
  return target;
}
