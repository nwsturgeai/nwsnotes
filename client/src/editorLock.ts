/*
 * One editor per long note across windows (Specs/long-form.md, "One editor per note across windows").
 *
 * Only one page (browser tab, window or installed app) of a user may change a long note at a time: the
 * one that "holds" it. The others' editors are locked. The server only relays the pages' messages, to all of
 * the user's pages and the sender too, in one order, so every page sees the same sequence of claims and
 * agrees who came last; this module is each page's side of that.
 *
 * Opening a note, or tapping the padlock of a locked editor, claims it. The holder, seeing the claim,
 * locks, saves, and says `released`; the claimant then reloads the notes and takes over. Waits end early or
 * late as the spec says: a page that doesn't answer is taken over after 3 seconds, one that says it's saving
 * is waited for up to 30, and a tap on the spinner takes over at once. What's wrong after a missed message
 * is caught by the server's "changed elsewhere" check, not here.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { EditorMessage, LiveMessage } from "@nwsnotes/shared";
import { pageUser } from "./api";
import { connectionId, isLiveConnected, sendEditorMessage, subscribeLive } from "./live";
import { isOffline } from "./offline";

/** How long a claimant waits for any answer from the holder, before taking over from a page that has gone quiet. */
export const NO_ANSWER_MS = 3000;
/** How long it waits for the save of a holder that said it's saving. */
export const SAVING_MS = 30_000;

/** What an editor is: the one that may change the note, one locked by another page, or one waiting to take over. */
export type LockStatus = "holding" | "locked" | "taking";

/** What an editor needs to know to draw itself. */
export interface LockView {
  status: LockStatus;
  /** Another page has the note open too. */
  othersOpen: boolean;
  /** The live-updates connection is open: without it, the lock can't be taken over. */
  connected: boolean;
  /**
   * Locked (or waiting) by someone else's page, not one of this person's own: their name, for "Pat Smith is
   * editing this note" (a team's long note: see Specs/teams.md).
   */
  holderName?: string;
}

/** What the lock asks of an editor. */
export interface LockEditor {
  /**
   * The note was claimed by another page: save everything that's unsaved (as Finish does, but the editor stays
   * open; it's already locked by now), and say whether that worked, and the version saved.
   */
  handOver(): Promise<{ ok: true; lastModifiedDateTime: string | undefined } | { ok: false; reason: "question" | "not-saved" }>;
  /** Taking over: reload the notes, until the note is at `lastModifiedDateTime` or newer (undefined: reload once). */
  catchUp(lastModifiedDateTime: string | undefined): Promise<void>;
  /** The version of the note it shows. */
  version(): string | undefined;
  /** Something to tell the user. */
  notice(text: string): void;
}

type InternalStatus = LockStatus | "claiming";

interface Mine {
  noteId: number;
  editor: LockEditor;
  /** `claiming`: the claim is sent, and not yet seen back, so who held the note before it isn't known. Drawn as holding. */
  status: InternalStatus;
  /** Taking: the page whose release is awaited. */
  waitingFor?: string;
  /** Taking, but another page has claimed since: when the wait ends, the release goes to it. */
  forwardTo?: string;
  /** The holder has said it's saving: the longer wait applies. */
  saving: boolean;
  timer?: number;
  /** Where in the stream of messages this page's own "open, holding" came back, to settle two holders. */
  holdingAt?: number;
  view: LockView;
}

const NOTHING: { status: LockStatus; othersOpen: false } = { status: "holding", othersOpen: false };

class EditorLocks {
  private readonly mine = new Map<number, Mine>();
  /** The other pages that have each note open, and whether each holds it. */
  private readonly others = new Map<number, Map<string, boolean>>();
  /** Whose each page that has sent a message is (the server says), by page id. */
  private readonly people = new Map<string, { userId: number; name?: string }>();
  private readonly listeners = new Set<() => void>();
  private connected = isLiveConnected();
  private seq = 0;
  private idle: LockView = { ...NOTHING, connected: this.connected };

  constructor() {
    subscribeLive(
      (message) => this.onMessage(message),
      (connected) => this.onConnection(connected),
    );
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** What the editor of `noteId` draws itself from. */
  view(noteId: number | undefined): LockView {
    const m = noteId === undefined ? undefined : this.mine.get(noteId);
    return m ? m.view : this.idle;
  }

  /**
   * An editor opened for the existing note: claims it. Returns what to call when the editor closes. Before
   * the connection is open the claim waits for it (the page has only just loaded), unless the app is offline:
   * then there's nobody to ask, and the editor can be used.
   */
  register(noteId: number, editor: LockEditor): () => void {
    const was = this.mine.get(noteId);
    if (was) window.clearTimeout(was.timer);
    const m: Mine = { noteId, editor, status: this.connected || !isOffline() ? "claiming" : "holding", saving: false, view: this.idle };
    this.mine.set(noteId, m);
    if (this.connected) this.send({ type: "claim", noteId });
    this.refresh();
    return () => {
      if (this.mine.get(noteId) !== m) return;
      window.clearTimeout(m.timer);
      this.mine.delete(noteId);
      if (this.connected) this.send({ type: "closed", noteId });
      this.refresh();
    };
  }

  /** The padlock was tapped: a locked editor claims the note; one that's waiting takes over at once. */
  claim(noteId: number): void {
    const m = this.mine.get(noteId);
    if (!m || !this.connected) return;
    if (m.status === "locked" || (m.status === "taking" && m.forwardTo)) {
      window.clearTimeout(m.timer);
      m.forwardTo = undefined;
      m.waitingFor = undefined;
      m.saving = false;
      m.status = "claiming";
      this.send({ type: "claim", noteId });
    } else if (m.status === "taking") {
      window.clearTimeout(m.timer);
      m.status = "holding";
    }
    this.refresh();
  }

  // ---- Messages in ----

  private onMessage(message: LiveMessage): void {
    if (message.type === "data-changed") return;
    if (message.type === "page-gone") {
      this.pageGone(message.page);
      return;
    }
    this.seq += 1;
    const from = message.from;
    const mine = from === connectionId;
    if (message.fromUser !== undefined) this.people.set(from, { userId: message.fromUser, name: message.fromName });
    switch (message.type) {
      case "hello":
        if (!mine) for (const m of this.mine.values()) this.send({ type: "open", noteId: m.noteId, holding: m.status === "holding" });
        break;
      case "open":
        if (mine) {
          const m = this.mine.get(message.noteId);
          if (m && message.holding) m.holdingAt = this.seq;
        } else {
          this.setPage(message.noteId, from, message.holding);
          this.twoHolders(message.noteId, from, message.holding);
        }
        break;
      case "claim":
        this.onClaim(message.noteId, from);
        break;
      case "saving": {
        const m = this.mine.get(message.noteId);
        if (m && message.claim === connectionId && m.status === "taking" && !m.saving) {
          m.saving = true;
          this.startTimer(m, SAVING_MS, "The other window didn't finish saving. If it saves later, you'll be asked which version to keep.");
        }
        break;
      }
      case "released": {
        const m = this.mine.get(message.noteId);
        if (m && message.claim === connectionId && m.status === "taking") this.resolve(m, message.lastModifiedDateTime);
        break;
      }
      case "not-released": {
        // The page that said no still holds the note.
        if (!mine) this.setHolder(message.noteId, from);
        const m = this.mine.get(message.noteId);
        if (m && message.claim === connectionId && m.status === "taking") this.refused(m, message.reason);
        break;
      }
      case "closed": {
        this.removePage(message.noteId, from);
        const m = this.mine.get(message.noteId);
        // The page it was waiting for closed (its Finish saved first): nothing more to wait for.
        if (m && m.status === "taking" && m.waitingFor === from) this.resolve(m, undefined);
        break;
      }
    }
    this.refresh();
  }

  private onClaim(noteId: number, from: string): void {
    const m = this.mine.get(noteId);
    const before = this.holder(noteId);
    if (from !== connectionId) this.setHolder(noteId, from);
    if (!m) return;
    if (from === connectionId) {
      if (m.status !== "claiming") return;
      // The last claim wins: no other page holds it any more, as far as anyone is concerned.
      for (const page of this.others.get(noteId)?.keys() ?? []) this.others.get(noteId)?.set(page, false);
      if (before === undefined || before === connectionId) {
        m.status = "holding";
      } else {
        m.status = "taking";
        m.waitingFor = before;
        m.saving = false;
        this.startTimer(m, NO_ANSWER_MS, "The other window didn't answer. If it saves later, you'll be asked which version to keep.");
      }
      return;
    }
    // Another page's claim: this page has the note open, which it says so the claimant knows.
    const holding = m.status === "holding";
    if (holding) m.status = "locked";
    this.send({ type: "open", noteId, holding: false });
    if (holding) {
      void this.handOver(m, from);
    } else if (m.status === "taking") {
      // Not holding anything yet: the release this page waits for passes on to the new claimant.
      m.forwardTo = from;
      this.send({ type: "saving", noteId, claim: from });
    }
    // Locked, or claiming (its claim came before mine, so mine finds it the holder when it comes back): nothing to do.
  }

  /** This page held the note, and another claimed it: save, then release. */
  private async handOver(m: Mine, to: string): Promise<void> {
    this.send({ type: "saving", noteId: m.noteId, claim: to });
    this.refresh();
    const result = await m.editor.handOver();
    // Closed meanwhile: its `closed` message tells the claimant.
    if (this.mine.get(m.noteId) !== m) return;
    if (result.ok) {
      this.send({ type: "released", noteId: m.noteId, claim: to, lastModifiedDateTime: result.lastModifiedDateTime ?? m.editor.version() ?? new Date(0).toISOString() });
    } else {
      this.send({ type: "not-released", noteId: m.noteId, claim: to, reason: result.reason });
      if (m.status === "locked") m.status = "holding";
    }
    this.refresh();
  }

  /** The release arrived (or what stands for one): take over, reload first. */
  private resolve(m: Mine, lastModifiedDateTime: string | undefined): void {
    window.clearTimeout(m.timer);
    m.waitingFor = undefined;
    m.saving = false;
    if (m.forwardTo) {
      // Another page claimed after this one: the note goes on to it.
      this.send({ type: "released", noteId: m.noteId, claim: m.forwardTo, lastModifiedDateTime: lastModifiedDateTime ?? m.editor.version() ?? new Date(0).toISOString() });
      m.forwardTo = undefined;
      m.status = "locked";
      return;
    }
    void m.editor.catchUp(lastModifiedDateTime).then(() => {
      if (this.mine.get(m.noteId) !== m || m.status !== "taking") return;
      if (m.forwardTo) {
        // Another page claimed while this one was catching up: nothing has been changed here, so the note
        // goes straight on to it, at the version just caught up with.
        this.send({ type: "released", noteId: m.noteId, claim: m.forwardTo, lastModifiedDateTime: m.editor.version() ?? lastModifiedDateTime ?? new Date(0).toISOString() });
        m.forwardTo = undefined;
        m.status = "locked";
      } else {
        m.status = "holding";
      }
      this.refresh();
    });
  }

  /** The holder said it can't hand over. */
  private refused(m: Mine, reason: "question" | "not-saved"): void {
    window.clearTimeout(m.timer);
    m.waitingFor = undefined;
    m.saving = false;
    if (m.forwardTo) {
      this.send({ type: "not-released", noteId: m.noteId, claim: m.forwardTo, reason });
      m.forwardTo = undefined;
    }
    m.status = "locked";
    m.editor.notice(reason === "question" ? "The other window has a question to answer first." : "The other window couldn't save its changes.");
  }

  /** Nothing came for long enough: take over anyway (or pass the note on, if another page claimed after this one). */
  private startTimer(m: Mine, ms: number, notice: string): void {
    window.clearTimeout(m.timer);
    m.timer = window.setTimeout(() => {
      if (this.mine.get(m.noteId) !== m || m.status !== "taking") return;
      if (m.forwardTo) {
        this.resolve(m, undefined);
      } else {
        m.status = "holding";
        m.waitingFor = undefined;
        m.saving = false;
        m.editor.notice(notice);
      }
      this.refresh();
    }, ms);
  }

  private pageGone(page: string): void {
    this.people.delete(page);
    for (const pages of this.others.values()) pages.delete(page);
    for (const m of this.mine.values()) if (m.status === "taking" && m.waitingFor === page) this.resolve(m, undefined);
    this.refresh();
  }

  /** Two pages both say they hold the note (one was disconnected): the one whose message came later hands over. */
  private twoHolders(noteId: number, from: string, holding: boolean): void {
    const m = this.mine.get(noteId);
    if (!holding || !m || m.status !== "holding") return;
    if (m.holdingAt !== undefined && m.holdingAt < this.seq) return;
    m.status = "locked";
    this.setHolder(noteId, from);
    void this.handOver(m, from);
  }

  // ---- Connection ----

  private onConnection(connected: boolean): void {
    this.connected = connected;
    this.idle = { ...NOTHING, connected };
    this.others.clear();
    for (const m of this.mine.values()) {
      m.holdingAt = undefined;
      if (m.status === "claiming" && connected) {
        // Opened before the connection did (or lost with it): claim now.
        this.send({ type: "claim", noteId: m.noteId });
      } else if (m.status === "claiming" || m.status === "taking") {
        // A wait that can't be heard: back to locked, for the padlock to try again.
        window.clearTimeout(m.timer);
        m.forwardTo = undefined;
        m.waitingFor = undefined;
        m.saving = false;
        m.status = "locked";
      }
    }
    if (connected) {
      this.send({ type: "hello" });
      for (const m of this.mine.values()) if (m.status !== "claiming") this.send({ type: "open", noteId: m.noteId, holding: m.status === "holding" });
    }
    this.refresh();
  }

  // ---- What's known of the other pages ----

  private holder(noteId: number): string | undefined {
    const m = this.mine.get(noteId);
    if (m?.status === "holding") return connectionId;
    for (const [page, holding] of this.others.get(noteId) ?? []) if (holding) return page;
    return undefined;
  }

  private setPage(noteId: number, page: string, holding: boolean): void {
    let pages = this.others.get(noteId);
    if (!pages) this.others.set(noteId, (pages = new Map()));
    pages.set(page, holding);
  }

  /** `page` holds the note, and no other does. */
  private setHolder(noteId: number, page: string): void {
    let pages = this.others.get(noteId);
    if (!pages) this.others.set(noteId, (pages = new Map()));
    for (const other of pages.keys()) pages.set(other, false);
    pages.set(page, true);
  }

  private removePage(noteId: number, page: string): void {
    this.others.get(noteId)?.delete(page);
  }

  private send(message: EditorMessage): void {
    sendEditorMessage(message);
  }

  /** Redraws the editors whose view changed. */
  private refresh(): void {
    let changed = false;
    for (const m of this.mine.values()) {
      const status: LockStatus = m.status === "claiming" ? "holding" : m.status;
      const othersOpen = (this.others.get(m.noteId)?.size ?? 0) > 0;
      // Who holds it, when that's someone else (not one of this person's own pages).
      const holderPage = status === "taking" ? m.waitingFor : status === "locked" ? this.holder(m.noteId) : undefined;
      const person = holderPage === undefined ? undefined : this.people.get(holderPage);
      const holderName = person && person.userId !== pageUser() ? person.name : undefined;
      if (m.view.status !== status || m.view.othersOpen !== othersOpen || m.view.connected !== this.connected || m.view.holderName !== holderName) {
        m.view = { status, othersOpen, connected: this.connected, ...(holderName !== undefined && { holderName }) };
        changed = true;
      }
    }
    if (changed) for (const listener of [...this.listeners]) listener();
  }
}

const locks = new EditorLocks();

/**
 * An editor's place in the lock: for the existing note `noteId` (undefined: a new note whose title isn't
 * accepted yet, which no other page has open) it claims the note when the editor opens, and gives it up when
 * it closes. `editor` is read when the lock needs something of the editor, so it can change every render.
 */
export function useEditorLock(noteId: number | undefined, editor: LockEditor): LockView & { claim: () => void } {
  const editorRef = useRef(editor);
  editorRef.current = editor;
  useEffect(() => {
    if (noteId === undefined || noteId <= 0) return;
    return locks.register(noteId, {
      handOver: () => editorRef.current.handOver(),
      catchUp: (version) => editorRef.current.catchUp(version),
      version: () => editorRef.current.version(),
      notice: (text) => editorRef.current.notice(text),
    });
  }, [noteId]);
  const view = useSyncExternalStore(locks.subscribe, () => locks.view(noteId));
  return { ...view, claim: () => noteId !== undefined && locks.claim(noteId) };
}
