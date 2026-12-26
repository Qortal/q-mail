/**
 * Keeps the conversations up to date while the view is on. Draws only the Undo toast.
 *
 * Received mail comes from the mailbox, which already loads and polls it.
 * Sent mail comes from the index the Sent view and the search share, plus the
 * same small "anything new?" search the Sent view uses. Everything here stops
 * when the view is turned off, because the component goes away.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { createConversationIndexer } from "../../../conversations/conversationIndex";
import { CUT_NAME_LENGTH, type BodyEntry, type MailRow } from "../../../conversations/messages";
import { normalizeName } from "../../../conversations/participants";
import { usePolling } from "../../../hooks/usePolling";
import { markRead } from "../../../state/features/mailSlice";
import { isArchivedId, type ArchivedMap } from "../../../utils/archiveState";
import { fetchSentDelta, readDeletedSentIdsForNames } from "../../../utils/sentIndex";
import { peekSentRecipientName, resolveSentRecipientName } from "../../../utils/sentRecipientCache";
import { cachedEarlierMessage } from "../earlierMessages";
import { parseSentRecipientFromIdentifier } from "../mailIdentifier";
import { getMailIndex, publishMailIndex, sentIndexKey, useMailIndex } from "../mailIndexStore";
import { ensureSentIndex } from "../mailIndexes";
import { bodyOfRow, stopBodies, useBodyVersion } from "./bodyStore";
import { setConversationState, switchAccount, useConversationState } from "./conversationStore";
import { applyMoves, MoveToast, type Mover } from "./moves";
import { MAIL_SERVICE_TYPE } from "../../../constants/mail";

const NO_ROWS: MailRow[] = [];

export interface ConversationSyncProps {
  address: string;
  /** All received mail, the archived too. */
  inboxRows: MailRow[];
  /** The archive, by identifier (utils/archiveState.ts). A topic's sent mail is in it as well. */
  archived: ArchivedMap;
  onArchive: Mover["archive"];
  onUnarchive: Mover["unarchive"];
  ownNames: string[];
  /** The names whose sent mail belongs in the conversations. */
  sentNames: string[];
  /** Mail opened this session: already decrypted, so not fetched again. */
  openedMessages: Record<string, any>;
}

export function ConversationSync({ address, inboxRows, archived, onArchive, onUnarchive, ownNames, sentNames, openedMessages }: ConversationSyncProps) {
  const dispatch = useDispatch();
  const { sentNow, sentAttempt, index } = useConversationState();
  const bodyVersion = useBodyVersion();
  const [namesVersion, setNamesVersion] = useState(0);
  const indexer = useRef(createConversationIndexer());
  const sentKey = sentIndexKey(sentNames);
  const sentRows = useMailIndex(sentKey);
  const ownNameSet = useMemo(() => new Set(ownNames.map(normalizeName)), [ownNames]);

  useEffect(() => switchAccount(address), [address]);
  useEffect(
    () => () => {
      stopBodies();
      setConversationState({ moves: new Map(), toast: null });
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    setConversationState({ sentStatus: getMailIndex(sentKey) ? "ready" : "loading" });
    ensureSentIndex(sentNames).then(
      () => !cancelled && setConversationState({ sentStatus: "ready" }),
      () => !cancelled && setConversationState({ sentStatus: "error" })
    );
    return () => {
      cancelled = true;
    };
    // The key stands for the names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentKey, sentAttempt, address]);

  // Mail sent from another device or tab.
  usePolling(
    async () => {
      const known = getMailIndex(sentKey);
      if (!known) return false;
      const fresh = await fetchSentDelta(sentNames, new Set(known.map(row => row.id)), readDeletedSentIdsForNames(sentNames));
      if (!fresh.length) return false;
      const current = getMailIndex(sentKey) || known;
      const ids = new Set(current.map(row => row.id));
      const additions = fresh.filter(row => !ids.has(row.id));
      if (additions.length) publishMailIndex(sentKey, [...additions, ...current]);
      return true;
    },
    { intervalMs: 30_000, maxIntervalMs: 120_000, enabled: Boolean(sentRows) }
  );

  // Long recipient names are cut in the identifier: look the full one up,
  // once per person, or their mail would be split over two conversations.
  useEffect(() => {
    let cancelled = false;
    const asked = new Set<string>();
    (sentRows || NO_ROWS).forEach(row => {
      const { recipientName, recipientAddress } = parseSentRecipientFromIdentifier(row.id);
      if (!recipientName || !recipientAddress || recipientName.length < CUT_NAME_LENGTH) return;
      const key = `${recipientName}|${recipientAddress}`;
      if (asked.has(key) || peekSentRecipientName(recipientName, recipientAddress) !== undefined) return;
      asked.add(key);
      void resolveSentRecipientName(recipientName, recipientAddress).then(() => {
        if (!cancelled) setNamesVersion(value => value + 1);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [sentRows]);

  useEffect(() => {
    void bodyVersion;
    void namesVersion;
    // Deleted in the Sent view during this session.
    const deleted = readDeletedSentIdsForNames(sentNames);
    const bodyOf = (row: MailRow): BodyEntry | undefined => {
      const known = bodyOfRow(row);
      if (known?.status === "loaded" || known?.status === "deleted") return known;
      const opened = cachedEarlierMessage({ name: row.user, identifier: row.id, service: MAIL_SERVICE_TYPE }, openedMessages);
      return opened ? { status: "loaded", message: opened } : known;
    };
    const next = indexer.current.update({
      inboxRows,
      sentRows: [...(sentRows || NO_ROWS), ...sentNow].filter(row => !deleted[row.id]),
      ownNames: ownNameSet,
      bodyOf,
      nameOf: peekSentRecipientName,
      isArchived: id => isArchivedId(archived, id),
    });
    setConversationState({ index: next, ready: true });
    applyMoves(ownNames, { archive: onArchive, unarchive: onUnarchive });
  }, [archived, bodyVersion, inboxRows, namesVersion, onArchive, onUnarchive, openedMessages, ownNameSet, ownNames, sentNames, sentNow, sentRows]);

  // Mail its sender deleted has nothing left to read. The inbox drops it when
  // it is opened; here it only stops counting as unread.
  useEffect(() => {
    const ids = inboxRows.filter(row => bodyOfRow(row)?.status === "deleted").map(row => row.id);
    if (ids.length) dispatch(markRead({ ids }));
  }, [dispatch, inboxRows, index]);

  return <MoveToast />;
}
