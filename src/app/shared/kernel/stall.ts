/**
 * Runs `work` and settles with `fallback` once it has not reported any progress
 * for `limitMs`. Work that only waits on others (a native download, a server)
 * cannot block its caller forever this way. The work itself is not stopped;
 * its late result is ignored.
 */
export function untilStalled<T>(
  work: (alive: () => void) => Promise<T>,
  limitMs: number,
  fallback: T,
  onStall?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finish();
    };
    const alive = () => {
      if (settled) return;
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          settle(() => {
            onStall?.();
            resolve(fallback);
          }),
        limitMs,
      );
    };
    alive();
    work(alive).then(
      (value) => settle(() => resolve(value)),
      (error: unknown) => settle(() => reject(error)),
    );
  });
}
