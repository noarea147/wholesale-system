/**
 * Runs a one-time action (consuming an emailed link) once per key, even when React mounts the
 * page twice (development) or the person double-clicks: the second caller gets the same promise.
 */
const started = new Map<string, Promise<unknown>>();

export function once<T>(key: string, action: () => Promise<T>): Promise<T> {
  if (!started.has(key)) started.set(key, action());
  return started.get(key) as Promise<T>;
}
