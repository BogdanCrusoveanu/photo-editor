// Saves the open design by itself, see `editor-engine.md § Saving`.

import { ApiError, get, put } from '#lib/api/client.ts';
import type { Design } from '#lib/api/generated/Design.ts';
import type { DesignSummary } from '#lib/api/generated/DesignSummary.ts';
import { createDesign } from '#lib/dashboard/designs.svelte.ts';
import { NAME_CHARS } from '#lib/doc/names.ts';
import type { DesignDoc } from '#lib/doc/types.ts';
import { designPath, openDesign, type Opened } from './open.ts';
import type { EditorStore } from './store.svelte.ts';

export type SaveState = 'saved' | 'saving' | 'offline' | 'failed';
/** What was done to the design outside this tab. */
export type Conflict = 'changed' | 'deleted';

/** How long the design has to stay the same before it is saved. */
const QUIET_MS = 1500;
/** The longest that a change waits while others keep following it. */
const LONGEST_MS = 10_000;
const FIRST_RETRY_MS = 2000;
const LONGEST_RETRY_MS = 60_000;

export class Autosave {
  state = $state.raw<SaveState>('saved');
  /** While set, nothing is saved: the user has to choose first. */
  conflict = $state.raw<Conflict | null>(null);
  /** Whether that choice is on screen. */
  asking = $state(false);

  private readonly store: EditorStore;
  private readonly id: string;
  /** Tells the user why a design was refused. */
  private readonly report: (message: string) => void;
  /**
   * Told of each design that the server has from here on, and with `null` when it turns out to hold
   * another than this tab knows, or none.
   */
  private readonly onserver: (doc: DesignDoc | null) => void;
  private revision: number;
  /** What the server holds, or `null` while that is not known. */
  private saved: DesignDoc | null;
  /** Sent, but the answer never came: the server may hold any of them. */
  private unanswered: DesignDoc[] = [];
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** When the first unsaved change has waited for long enough. */
  private deadline: number | null = null;
  /** Failures in a row, for the time until the next try. */
  private failures = 0;
  /** The last reason that was reported, so that each edit does not repeat it. */
  private reported = '';
  /** The user would not sign in, so the next save is theirs to start. */
  private paused = false;
  private stopped = false;

  constructor(
    store: EditorStore,
    { id, revision }: Pick<Design, 'id' | 'revision'>,
    report: (message: string) => void,
    onserver: (doc: DesignDoc | null) => void = () => {}
  ) {
    this.store = store;
    this.id = id;
    this.revision = revision;
    this.saved = store.doc;
    this.report = report;
    this.onserver = onserver;
  }

  /** Whether there is something that the server may not have. */
  get dirty(): boolean {
    return this.store.doc !== this.saved;
  }

  /** Whether the user should know that something is wrong. */
  get problem(): boolean {
    return this.state === 'offline' || this.state === 'failed';
  }

  /** To be called when the document is another one, and when an open change begins or ends. */
  changed() {
    if (!this.dirty) {
      // An undo went back to what is saved.
      this.clearTimer();
      this.deadline = null;
      this.paused = false;
      this.state = 'saved';
      return;
    }
    this.deadline ??= performance.now() + LONGEST_MS;
    // A running save looks for changes when it is done.
    if (this.running || this.conflict || this.paused) return;
    if (this.state === 'offline') {
      // The next try takes the newest document.
      if (this.timer !== undefined) return;
    } else {
      this.state = 'saving';
    }
    this.wait(Math.min(QUIET_MS, this.deadline - performance.now()));
  }

  /**
   * Saves without waiting, and also what changes in the meantime. Resolves to whether the server has
   * everything. With a conflict it asks the user instead.
   */
  async saveNow(): Promise<boolean> {
    if (this.conflict) {
      this.asking = true;
      return false;
    }
    this.paused = false;
    this.failures = 0;
    this.reported = '';
    // It stays open for as long as the user likes, and would keep everything from being saved.
    if (this.store.mode.kind !== 'normal') this.store.finish();
    while (this.dirty) {
      if (this.store.isChanging) {
        // As soon as the change ends.
        this.clearTimer();
        this.deadline = 0;
        return false;
      }
      await this.run();
      if (this.problem) return false;
    }
    return true;
  }

  /** The browser has a connection again. */
  online() {
    this.failures = 0;
    if (this.state === 'offline') this.wait(0);
  }

  /** Ends a conflict with the version of the server. Ours stays one undo away. */
  async loadOther(): Promise<Opened> {
    const opened = await openDesign(this.id);
    if (opened.state === 'ready') {
      this.store.commit('Load the other version', () => opened.doc);
      this.accept(opened.doc, opened.design.revision);
      this.onserver(opened.doc);
    } else if (opened.state === 'notFound') {
      this.conflict = 'deleted';
    }
    return opened;
  }

  /** Ends a conflict with a new design that holds our version. Resolves to its id. */
  async keepCopy(name: string): Promise<string> {
    const { id } = await createDesign(this.store.doc, copyName(name));
    this.forget();
    return id;
  }

  /** Nothing here is left to save: it went into a copy, or the user gave it up. */
  forget() {
    this.clearTimer();
    this.accept(this.store.doc, this.revision);
  }

  /** The editor is closed. A save that is on its way still arrives. */
  stop() {
    this.stopped = true;
    this.clearTimer();
  }

  private clearTimer() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private wait(ms: number) {
    this.clearTimer();
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      // The end of an open change comes back to `changed`.
      if (!this.store.isChanging) void this.run();
    }, ms);
  }

  /** One save at a time: while one is running, that is the one. */
  private run(): Promise<void> {
    if (this.running) return this.running;
    this.clearTimer();
    const { doc } = this.store;
    this.running = this.send(doc).finally(() => {
      this.running = null;
      if (this.store.doc !== doc) this.changed();
    });
    return this.running;
  }

  private async send(doc: DesignDoc): Promise<void> {
    const before = this.saved;
    this.saved = null;
    this.deadline = null;
    // A retry stays "offline" until it gets through.
    if (this.state !== 'offline') this.state = 'saving';
    let revision: number;
    try {
      revision = await this.put(doc);
    } catch (error) {
      if (noAnswer(error)) {
        this.state = 'offline';
        this.wait(Math.min(FIRST_RETRY_MS * 2 ** this.failures++, LONGEST_RETRY_MS));
        return;
      }
      this.state = 'failed';
      if (!(error instanceof ApiError)) throw error;
      if (error.code === 'REVISION_CONFLICT' || error.code === 'NOT_FOUND') {
        this.conflict = error.code === 'NOT_FOUND' ? 'deleted' : 'changed';
        this.asking = true;
        this.onserver(null);
        return;
      }
      // Refused, so the server has what it had before.
      this.saved = before;
      this.paused = error.code === 'UNAUTHENTICATED';
      if (this.paused || error.message === this.reported) return;
      this.reported = error.message;
      this.report(error.message);
      return;
    }
    this.accept(doc, revision);
    this.onserver(doc);
  }

  /** Resolves to the new revision. */
  private async put(doc: DesignDoc): Promise<number> {
    const send = async () => {
      try {
        const body = { revision: this.revision, doc };
        return (await put<DesignSummary>(designPath(this.id), body)).revision;
      } catch (error) {
        // Only here: a save that was refused is not on the server.
        if (noAnswer(error) && !this.unanswered.includes(doc)) this.unanswered.push(doc);
        throw error;
      }
    };
    try {
      return await send();
    } catch (error) {
      const refused = error instanceof ApiError && error.code === 'REVISION_CONFLICT';
      if (!refused || !(await this.findOurs())) throw error;
      return await send();
    }
  }

  /**
   * Whether the server holds a save of this tab whose answer was lost, not one of another tab. If so,
   * the next save goes on top of it.
   */
  private async findOurs(): Promise<boolean> {
    if (this.unanswered.length === 0) return false;
    const { doc, revision } = await get<Design>(designPath(this.id));
    // Ours can only be the very next one. The same design later on was saved by another tab.
    if (revision !== this.revision + 1) return false;
    const held = textOf(doc);
    if (!this.unanswered.some((ours) => textOf(ours) === held)) return false;
    this.revision = revision;
    // The others were made for the revision before, so they can no longer arrive.
    this.unanswered = [];
    return true;
  }

  /** The server holds `doc` as `revision`. */
  private accept(doc: DesignDoc, revision: number) {
    this.saved = doc;
    this.revision = revision;
    this.unanswered = [];
    this.failures = 0;
    this.reported = '';
    this.paused = false;
    this.conflict = null;
    this.asking = false;
    if (!this.dirty) this.deadline = null;
    this.state = 'saved';
  }
}

/** Whether a call failed in a way that leaves open what the server did. It is worth another try. */
const noAnswer = (error: unknown) =>
  error instanceof ApiError && (error.code === 'OFFLINE' || error.status >= 500);

/** The same text for the same document. The server does not keep the order of the fields. */
function textOf(doc: unknown): string {
  return JSON.stringify(doc, (_, value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value
  );
}

/** Named like the copies that the server makes, and shortened to fit in the same way. */
function copyName(name: string): string {
  const ending = ' copy';
  const kept = [...name].slice(0, NAME_CHARS - ending.length).join('');
  return kept.trimEnd() + ending;
}
