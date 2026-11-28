import {
  LOG_MAX_AGE_MS,
  LOG_MAX_ENTRIES,
  LogEntry,
  append,
  describe as describeParts,
  prune,
  redact,
} from './log-entries';

describe('error log rules', () => {
  it('removes keys, tokens and positions', () => {
    const text = redact(
      'GET https://api.mapbox.com/directions/v5/driving/8.5417,47.3769;7.4474,46.948' +
        '?access_token=pk.eyJ1IjoiYWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo&alternatives=true ' +
        'Bearer abc.def key=AIzaSyA1234567890abcdefghijk sk-ant-api03-abcdefghijklmnop',
    );
    expect(text).not.toMatch(/47\.3769|8\.5417|eyJ1|AIzaSy|abcdefghijklmnop|abc\.def/);
    expect(text).toContain('access_token=***');
    expect(text).toContain('alternatives=true');
  });

  it('keeps ordinary numbers', () => {
    expect(redact('Timeout after 3000 ms, 1.5 Hz, v11.35.2')).toBe(
      'Timeout after 3000 ms, 1.5 Hz, v11.35.2',
    );
  });

  it('describes errors with the start of the stack', () => {
    const text = describeParts(['Saving failed', new Error('boom'), { code: 3 }]);
    expect(text).toContain('Saving failed');
    expect(text).toContain('boom');
    expect(text).toContain('{"code":3}');
  });

  it('counts a repeated message instead of adding it again', () => {
    let entries: LogEntry[] = [];
    entries = append(entries, 'warn', 'tile failed', 1);
    entries = append(entries, 'warn', 'tile failed', 2);
    entries = append(entries, 'error', 'other', 3);
    expect(entries).toEqual([
      { at: 1, last: 2, level: 'warn', message: 'tile failed', count: 2 },
      { at: 3, last: 3, level: 'error', message: 'other', count: 1 },
    ]);
  });

  it('keeps only the last week and the newest entries', () => {
    const now = LOG_MAX_AGE_MS * 2;
    const old: LogEntry = {
      at: 0,
      last: now - LOG_MAX_AGE_MS,
      level: 'error',
      message: 'old',
      count: 1,
    };
    const fresh: LogEntry = { ...old, last: now - 1000, message: 'fresh' };
    expect(prune([old, fresh], now)).toEqual([fresh]);
    const many = Array.from({ length: LOG_MAX_ENTRIES + 10 }, (_, i) => ({
      ...fresh,
      message: String(i),
    }));
    const kept = prune(many, now);
    expect(kept).toHaveLength(LOG_MAX_ENTRIES);
    expect(kept.at(-1)?.message).toBe(String(LOG_MAX_ENTRIES + 9));
  });
});
