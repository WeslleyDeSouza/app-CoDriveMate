/** Pure rules of the error log: what is kept, for how long, and what is never written. */

export type LogLevel = 'error' | 'warn';

export interface LogEntry {
  /** timestamp in ms of the first occurrence */
  readonly at: number;
  /** timestamp in ms of the last occurrence */
  readonly last: number;
  readonly level: LogLevel;
  readonly message: string;
  /** how often it came in a row */
  readonly count: number;
}

/** Entries older than this are dropped. */
export const LOG_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** A fault that repeats must not fill the device. */
export const LOG_MAX_ENTRIES = 500;
const MAX_MESSAGE = 2000;
const STACK_LINES = 6;

const REDACTIONS: readonly [RegExp, string][] = [
  // Keys and tokens in URLs and headers.
  [/([?&#](?:access_token|api_key|apikey|key|token|secret|subscription-key)=)[^&\s"'#]+/gi, '$1***'],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, '$1 ***'],
  [/\b(?:x-api-key|xi-api-key|authorization)["']?\s*[:=]\s*["']?[^\s"',}]+/gi, '***'],
  [/\bsk-[\w-]{10,}/g, 'sk-***'],
  [/\bpk\.[\w.-]{20,}/g, 'pk.***'],
  [/\bsk\.[\w.-]{20,}/g, 'sk.***'],
  [/\bAIza[\w-]{20,}/g, 'AIza***'],
  // Positions: coordinates have many decimals; nothing else in a message does.
  [/-?\d{1,3}\.\d{4,}/g, '<pos>'],
];

/** The text without keys, tokens and positions. */
export function redact(text: string): string {
  return REDACTIONS.reduce((result, [pattern, by]) => result.replace(pattern, by), text);
}

/** One readable line per console call; errors with the start of their stack. */
export function describe(parts: readonly unknown[]): string {
  const text = parts.map(describeOne).join(' ');
  return redact(text).slice(0, MAX_MESSAGE);
}

function describeOne(part: unknown): string {
  if (part instanceof Error) {
    const stack = part.stack?.split('\n').slice(0, STACK_LINES).join('\n');
    const head = `${part.name}: ${part.message}`;
    return stack && !stack.startsWith(head) ? `${head}\n${stack}` : (stack ?? head);
  }
  if (typeof part === 'string') return part;
  if (part === undefined) return 'undefined';
  try {
    return JSON.stringify(part) ?? String(part);
  } catch {
    return String(part);
  }
}

/** Adds an entry; the same message right after the last counts up instead. */
export function append(
  entries: readonly LogEntry[],
  level: LogLevel,
  message: string,
  now: number,
): LogEntry[] {
  const previous = entries.at(-1);
  if (previous && previous.level === level && previous.message === message) {
    return [...entries.slice(0, -1), { ...previous, last: now, count: previous.count + 1 }];
  }
  return [...entries, { at: now, last: now, level, message, count: 1 }];
}

/** Only the last week and at most the newest entries. */
export function prune(entries: readonly LogEntry[], now: number): LogEntry[] {
  return entries.filter((entry) => now - entry.last < LOG_MAX_AGE_MS).slice(-LOG_MAX_ENTRIES);
}
