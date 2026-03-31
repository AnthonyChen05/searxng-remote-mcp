import type { LogEntry } from '../types.js';

/**
 * Emit a structured JSON log line to stdout.
 * Using stdout (not stderr) so log aggregators can collect it easily.
 */
export function log(entry: Omit<LogEntry, 'timestamp'>): void {
  const record: LogEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  process.stdout.write(JSON.stringify(record) + '\n');
}

/**
 * Returns a function that, when called, returns the elapsed milliseconds
 * since startTimer() was invoked.
 */
export function startTimer(): () => number {
  const start = Date.now();
  return () => Date.now() - start;
}
