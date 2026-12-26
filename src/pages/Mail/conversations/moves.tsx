/**
 * Moves messages and topics to the archive and back. Part of a topic can be
 * out of reach at that moment (still locked, or sent mail that is loading):
 * it follows once it is known, also when another conversation is open by
 * then, so ConversationSync applies what is left.
 */
import { UndoSnackbar } from "../../../components/common/UndoSnackbar";
import { archiveIdsOf, unarchiveIdsOf, type Conversation } from "../../../conversations/conversationIndex";
import type { ConversationMessage } from "../../../conversations/messages";
import { requestBodies } from "./bodyStore";
import { getConversationState, setConversationState, useConversationState } from "./conversationStore";

type MoveRows = (rows: Array<{ id: string }>) => void;
export interface Mover {
  archive: MoveRows;
  unarchive: MoveRows;
}

/** A topic on its way. */
export interface TopicMove {
  conversation: string;
  topic: string;
  toArchive: boolean;
  /** Newer mail stays where it is. */
  before: number;
  moved: ConversationMessage[];
  /** Moved once, by this or by hand: from then on the user decides. */
  seen: Set<string>;
}

let toastKey = 0;

function run(messages: ConversationMessage[], toArchive: boolean, mover: Mover): void {
  const ids = (toArchive ? archiveIdsOf : unarchiveIdsOf)(messages);
  if (ids.length) (toArchive ? mover.archive : mover.unarchive)(ids.map(id => ({ id })));
}

function announce(message: string, onUndo: () => void): void {
  setConversationState({
    toast: {
      key: (toastKey += 1),
      message,
      onUndo,
      returnFocus: () => document.querySelector<HTMLElement>("[data-conversation-focus]"),
    },
  });
}

/** `undoing` runs the Undo: it can take the open composer away. */
export function moveMessage(message: ConversationMessage, toArchive: boolean, mover: Mover, undoing: (undo: () => void) => void): void {
  getConversationState().moves.forEach(move => move.seen.add(message.key));
  run([message], toArchive, mover);
  announce(toArchive ? "Message archived" : "Message moved back", () => undoing(() => run([message], !toArchive, mover)));
}

const isWaitingFor = (message: ConversationMessage) => !message.status || message.status === "loading" || message.status === "retrying";

const requestLocked = (messages: ConversationMessage[], ownNames: string[]) => {
  const locked = messages.filter(message => !message.status).map(message => message.copies[0]);
  // Newest first.
  if (locked.length) requestBodies(locked.reverse(), ownNames);
};

export function moveTopic(
  source: Conversation,
  topic: { key: string; label: string },
  toArchive: boolean,
  ownNames: string[],
  mover: Mover,
  undoing: (undo: () => void) => void
): void {
  const messages = source.messages.filter(message => source.topicOf.get(message.key) === topic.key);
  const id = `${source.key}|${topic.key}`;
  const move: TopicMove = {
    conversation: source.key,
    topic: topic.key,
    toArchive,
    before: Date.now(),
    moved: messages,
    seen: new Set(messages.map(message => message.key)),
  };
  setConversationState({ moves: new Map(getConversationState().moves).set(id, move) });
  run(messages, toArchive, mover);
  requestLocked(source.messages, ownNames);
  announce(`“${topic.label}” ${toArchive ? "archived" : "moved back"}`, () =>
    undoing(() => {
      const moves = new Map(getConversationState().moves);
      if (moves.get(id) === move) moves.delete(id);
      setConversationState({ moves });
      run(move.moved, !toArchive, mover);
    })
  );
}

/** Takes along what turned up since; called with every new index. */
export function applyMoves(ownNames: string[], mover: Mover): void {
  const { index, moves, sentStatus } = getConversationState();
  if (!moves.size) return;
  const left = new Map(moves);
  moves.forEach((move, id) => {
    const source = (move.toArchive ? index.byKey : index.archivedByKey).get(move.conversation);
    const early = source ? source.messages.filter(message => message.createdAt <= move.before) : [];
    const found = early.filter(message => source?.topicOf.get(message.key) === move.topic && !move.seen.has(message.key));
    found.forEach(message => move.seen.add(message.key));
    move.moved = [...move.moved, ...found];
    run(found, move.toArchive, mover);
    requestLocked(early, ownNames);
    if (sentStatus === "ready" && !early.some(isWaitingFor)) left.delete(id);
  });
  if (left.size !== moves.size) setConversationState({ moves: left });
}

/** What was moved, with Undo. It outlives the conversation it was done in. */
export function MoveToast() {
  const { toast } = useConversationState();
  // Clear of the composer below a conversation.
  return <UndoSnackbar toast={toast} onDone={() => setConversationState({ toast: null })} bottom={72} />;
}
