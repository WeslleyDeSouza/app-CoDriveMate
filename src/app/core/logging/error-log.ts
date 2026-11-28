import { EnvironmentProviders, Injectable, inject, provideAppInitializer } from '@angular/core';
import { KeyValueStore } from '@core/storage';
import { LogEntry, LogLevel, append, describe, prune } from './log-entries';

/** `meta/` keys stay out of the backup. */
const KEY = 'meta/error-log';
const FLUSH_MS = 3000;

/**
 * Keeps the errors and warnings of the last week on the device, to look at and
 * copy on the data page. Nothing is sent anywhere; keys and positions are removed
 * before anything is written.
 */
@Injectable({ providedIn: 'root' })
export class ErrorLog {
  private readonly kv = inject(KeyValueStore);
  private entries: LogEntry[] = [];
  private loaded?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private installed = false;

  /** Starts listening to the console and to uncaught errors. */
  install(): void {
    if (this.installed) return;
    this.installed = true;
    this.load();
    for (const level of ['error', 'warn'] as const) {
      const original = console[level].bind(console);
      console[level] = (...parts: unknown[]) => {
        original(...parts);
        this.add(level, parts);
      };
    }
    // Uncaught errors outside Angular; Angular's own go through console.error.
    window.addEventListener('error', (event) => this.add('error', [event.error ?? event.message]));
    window.addEventListener('unhandledrejection', (event) =>
      this.add('error', ['Unhandled rejection', event.reason]),
    );
  }

  /** The entries of the last week, oldest first. */
  async all(): Promise<LogEntry[]> {
    await this.load();
    this.entries = prune(this.entries, Date.now());
    return [...this.entries];
  }

  add(level: LogLevel, parts: readonly unknown[]): void {
    try {
      this.entries = prune(append(this.entries, level, describe(parts), Date.now()), Date.now());
      this.schedule();
    } catch {
      // The log must never break the app.
    }
  }

  private load(): Promise<void> {
    this.loaded ??= this.kv
      .get<LogEntry[]>(KEY)
      .then((stored) => {
        // Written before loading finished: keep both, the stored ones first.
        const kept = Array.isArray(stored) ? stored : [];
        this.entries = prune([...kept, ...this.entries], Date.now());
      })
      .catch(() => undefined);
    return this.loaded;
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, FLUSH_MS);
  }

  private async flush(): Promise<void> {
    await this.load();
    // Storage full or gone: the entries stay in memory.
    await this.kv.set(KEY, prune(this.entries, Date.now())).catch(() => undefined);
  }
}

/** Starts the error log with the app. */
export function provideErrorLog(): EnvironmentProviders {
  return provideAppInitializer(() => inject(ErrorLog).install());
}
