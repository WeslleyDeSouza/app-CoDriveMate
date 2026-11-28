import { untilStalled } from './stall';

describe('untilStalled', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('passes the result of work that finishes', async () => {
    await expect(untilStalled(() => Promise.resolve(true), 1000, false)).resolves.toBe(true);
  });

  it('gives up on work that reports nothing', async () => {
    const onStall = vi.fn();
    const result = untilStalled(() => new Promise<boolean>(() => undefined), 1000, false, onStall);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBe(false);
    expect(onStall).toHaveBeenCalledOnce();
  });

  it('keeps waiting while there is progress', async () => {
    let alive = () => {};
    let finish: (value: boolean) => void = () => {};
    const result = untilStalled(
      (report) => {
        alive = report;
        return new Promise<boolean>((resolve) => (finish = resolve));
      },
      1000,
      false,
    );
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(900);
      alive();
    }
    finish(true);
    await expect(result).resolves.toBe(true);
  });

  it('passes a failure on', async () => {
    await expect(untilStalled(() => Promise.reject(new Error('x')), 1000, false)).rejects.toThrow(
      'x',
    );
  });
});
