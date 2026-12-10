/**
 * `run`, one at a time: called while a run is still going, it hands back that run's promise instead of starting
 * another beside it; once that settles, the next call starts afresh. Plain module, so node:test runs it.
 */
export function oneAtATime<A extends unknown[], T>(run: (...args: A) => Promise<T>): (...args: A) => Promise<T> {
  let going: Promise<T> | null = null;
  return (...args) => (going ??= run(...args).finally(() => { going = null; }));
}
