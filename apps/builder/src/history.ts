import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The file, in the site folder (the `site` volume): it survives a restart, and nothing serves it (Caddy serves `current`). */
export const HISTORY_FILE = 'build-history.json';

/** How many builds are remembered. */
export const HISTORY_LIMIT = 20;

/** A build's detail (an error's tail, a summary) is cut to this: one failure cannot make the file grow. */
const DETAIL_LIMIT = 4_000;

/** One build the site went through when it ran, how it ended and what the builder said. */
export interface BuildRecord {
  startedAt: string;
  finishedAt: string;
  ok: boolean;
  durationMs: number;
  /** The release it published (a folder name under `releases/`); null when it failed. */
  release: string | null;
  /** What it did, or why it failed (the end of the build's output). */
  detail: string;
}

const isText = (value: unknown): value is string => typeof value === 'string';

function isRecord(value: unknown): value is BuildRecord {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    isText(candidate.startedAt) &&
    isText(candidate.finishedAt) &&
    typeof candidate.ok === 'boolean' &&
    typeof candidate.durationMs === 'number' &&
    Number.isFinite(candidate.durationMs) &&
    candidate.durationMs >= 0 &&
    (candidate.release === null || isText(candidate.release)) &&
    isText(candidate.detail)
  );
}

/**
 * The last builds, newest first, kept in memory and in `build-history.json` so a restart does not forget them: the admin
 * shows whether the site was updated after a save, and when it failed, why. Saving is atomic (a temporary file, then a
 * rename) and never throws: a history that cannot be written is reported and the build goes on.
 */
export class BuildHistory {
  private records: BuildRecord[] = [];
  private readonly directory: string;
  private readonly log: (message: string) => void;

  constructor(directory: string, log: (message: string) => void) {
    this.directory = directory;
    this.log = log;
  }

  /** The records, newest first. */
  get list(): readonly BuildRecord[] {
    return this.records;
  }

  /** Reads the file; a missing one is an empty history, one that is not the history is ignored (and said). */
  async load(): Promise<void> {
    let text: string;
    try {
      text = await readFile(join(this.directory, HISTORY_FILE), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        this.log(`could not read the build history: ${String(error)}`);
      return;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      if (!Array.isArray(parsed)) throw new Error('not a list');
      this.records = parsed.filter(isRecord).slice(0, HISTORY_LIMIT);
    } catch {
      this.log('the build history file is not valid; starting a new one');
    }
  }

  async add(record: BuildRecord): Promise<void> {
    this.records = [{ ...record, detail: record.detail.slice(0, DETAIL_LIMIT) }, ...this.records].slice(
      0,
      HISTORY_LIMIT,
    );
    try {
      const temporary = join(this.directory, `${HISTORY_FILE}.tmp`);
      await writeFile(temporary, JSON.stringify(this.records), { mode: 0o644 });
      await rename(temporary, join(this.directory, HISTORY_FILE));
    } catch (error) {
      this.log(`could not save the build history: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
