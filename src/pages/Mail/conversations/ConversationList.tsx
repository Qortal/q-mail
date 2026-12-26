/**
 * The inbox as conversations: one row per person or group, newest activity
 * first, with a big picture, the last message and how many are unread.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Box, Button, ButtonBase, Typography } from "@mui/material";
import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ForumOutlinedIcon from "@mui/icons-material/ForumOutlined";
import { useSelector } from "react-redux";
import { filterConversations, newestFirst, type Conversation } from "../../../conversations/conversationIndex";
import { listTime } from "../../../conversations/dates";
import type { ConversationMessage } from "../../../conversations/messages";
import { spokenName } from "../../../components/common/NameText";
import { useInView } from "../../../hooks/useInView";
import { primarySoft } from "../../../hub-theme";
import { EmptyState, ErrorState, ListSkeleton, NoticeBanner } from "../../../layout/states";
import type { RootState } from "../../../state/store";
import { isMessageIdRead, type ReadStateMap } from "../../../utils/readState";
import { mailDateTime } from "../MessageDate";
import { mailDateDetail, spokenMailDate } from "../readerTime";
import { requestBodies } from "./bodyStore";
import { ConversationAvatar } from "./ConversationAvatar";
import { ConversationName, spokenConversation } from "./ConversationName";
import { getConversationState, setConversationState, useConversationState } from "./conversationStore";
import { resolveArchived, resolveOpen, type OpenConversation } from "./openConversation";
import { snippetOf, statusText } from "./messageText";

/** Rows shown at first, and added by "Show more". */
export const CONVERSATION_PAGE = 50;

export const isUnread = (message: ConversationMessage, readState: ReadStateMap): boolean =>
  message.inboxIds.some(id => !isMessageIdRead(id, readState));

export const unreadIn = (conversation: Conversation, readState: ReadStateMap): number =>
  conversation.messages.reduce((count, message) => count + (isUnread(message, readState) ? 1 : 0), 0);

interface RowProps {
  conversation: Conversation;
  ownNames: string[];
  unread: number;
  open: boolean;
  tabbable: boolean;
  /** For "today" and "yesterday"; changes at most once a minute. */
  now: number;
  onOpen: (conversation: Conversation) => void;
  onFocus: (key: string) => void;
}

const ConversationRow = memo(function ConversationRow({ conversation, ownNames, unread, open, tabbable, now, onOpen, onFocus }: RowProps) {
  const { latest, participants } = conversation;
  const [node, setNode] = useState<HTMLElement | null>(null);
  const inView = useInView(node);
  useEffect(() => {
    if (inView && !latest.status) requestBodies([latest.copies[0]], ownNames);
  }, [inView, latest, ownNames]);

  const text = latest.body ? snippetOf(latest.body) : statusText(latest.status);
  const isGroup = participants.length > 1;
  const writer = latest.mine ? "You: " : isGroup ? `${latest.publisher}: ` : "";
  const spokenWriter = latest.mine ? "You: " : isGroup ? `${spokenName(latest.publisher)}: ` : "";
  const label = `${unread ? `${unread} unread. ` : ""}${spokenConversation(participants)}. ${spokenWriter}${text}. ${spokenMailDate(latest.createdAt, now)}`;

  return (
    <Box
      component="li"
      ref={setNode}
      sx={theme => ({
        listStyle: "none",
        borderBottom: `1px solid ${theme.palette.divider}`,
        backgroundColor: open ? primarySoft(theme) : "transparent",
      })}
    >
      <ButtonBase
        data-conversation-row={conversation.key}
        onClick={() => onOpen(conversation)}
        onFocus={() => onFocus(conversation.key)}
        tabIndex={tabbable ? 0 : -1}
        aria-label={label}
        aria-current={open ? "true" : undefined}
        sx={theme => ({
          width: "100%",
          minHeight: 80,
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-start",
          textAlign: "left",
          gap: 1.5,
          px: 2,
          py: 1.25,
          transition: "background-color 150ms ease",
          "&:hover": { backgroundColor: theme.palette.action.hover },
          "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: -2 },
          "@media (prefers-reduced-motion: reduce)": { transition: "none" },
        })}
      >
        <ConversationAvatar participants={participants} ownName={latest.publisher} size={56} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
            <Typography component="span" noWrap sx={{ flex: 1, minWidth: 0, fontSize: "1.05rem", fontWeight: unread ? 700 : 600 }}>
              <ConversationName participants={participants} />
            </Typography>
            <Typography
              component="time"
              variant="body2"
              dateTime={mailDateTime(latest.createdAt)}
              title={mailDateDetail(latest.createdAt)}
              sx={{ flexShrink: 0, color: unread ? "primary.main" : "text.secondary", fontWeight: unread ? 600 : 400 }}
            >
              {listTime(latest.createdAt, now)}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.25 }}>
            <Typography
              component="span"
              noWrap
              sx={{
                flex: 1,
                minWidth: 0,
                fontSize: "0.95rem",
                color: unread ? "text.primary" : "text.secondary",
                fontWeight: unread ? 500 : 400,
                fontStyle: latest.body ? "normal" : "italic",
              }}
            >
              {writer}
              {text}
            </Typography>
            {unread > 0 && (
              <Box
                component="span"
                data-unread-badge=""
                sx={theme => ({
                  flexShrink: 0,
                  minWidth: 24,
                  height: 24,
                  px: 0.75,
                  borderRadius: 999,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "0.875rem",
                  fontWeight: 700,
                  backgroundColor: theme.palette.primary.main,
                  color: theme.palette.primary.contrastText,
                })}
              >
                {unread > 99 ? "99+" : unread}
              </Box>
            )}
          </Box>
        </Box>
      </ButtonBase>
    </Box>
  );
});

export interface ConversationListProps {
  ownNames: string[];
  openConversation: OpenConversation | null;
  /** `archived`: only what is archived of it. */
  onOpen: (conversation: Conversation, archived: boolean) => void;
  /** The list of what is archived shows instead. Mail.tsx keeps it, so Back can leave it. */
  showArchive: boolean;
  onShowArchive: (on: boolean) => void;
  /** Only people whose name contains this. */
  filter?: string;
  /** How loading the received mail is going. */
  status: "loading" | "error" | "ready";
  errorMessage?: string;
  onRetry: () => void;
  emptyHint: ReactNode;
  onCompose: () => void;
}

/** The time now, renewed every minute so "Today" and "Yesterday" stay true. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function ConversationList(props: ConversationListProps) {
  const { ownNames, openConversation, onOpen, showArchive, onShowArchive, filter = "", status, errorMessage, onRetry, emptyHint, onCompose } = props;
  const { index, ready, sentStatus, sentAttempt } = useConversationState();
  const readState = useSelector((state: RootState) => state.mail.readState);
  const now = useNow();
  const [limit, setLimit] = useState(CONVERSATION_PAGE);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const filtering = Boolean(filter.trim());

  const archived = useMemo(() => newestFirst(index.archivedByKey), [index.archivedByKey]);
  const isArchive = showArchive && !filtering && archived.length > 0;
  // It ran empty: the next thing archived must not swap the list.
  const isDone = showArchive && ready && !archived.length;
  useEffect(() => {
    if (isDone) onShowArchive(false);
  }, [isDone, onShowArchive]);
  const openKey = (isArchive ? resolveArchived : resolveOpen)(openConversation, index)?.key;
  const matches = useMemo(
    () => (isArchive ? archived : filterConversations(index.conversations, filter, "Notes to yourself")),
    [archived, filter, index.conversations, isArchive]
  );
  const shown = matches.slice(0, limit);
  useEffect(() => setLimit(CONVERSATION_PAGE), [filter, isArchive]);
  const switchRef = useRef<HTMLButtonElement | null>(null);
  const switchList = (toArchive: boolean) => {
    onShowArchive(toArchive);
    // The pressed button goes away: focus moves to the one that leads back.
    requestAnimationFrame(() => switchRef.current?.focus());
  };

  // Rows re-render only when their own props change, so the handler is stable.
  const onOpenRef = useRef((conversation: Conversation) => onOpen(conversation, isArchive));
  onOpenRef.current = conversation => onOpen(conversation, isArchive);
  const open = useCallback((conversation: Conversation) => onOpenRef.current(conversation), []);

  // One Tab stop for the whole list; the arrow keys move inside it.
  const tabKey = [focusKey, openKey].find(key => key && shown.some(item => item.key === key)) || shown[0]?.key;
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-conversation-row]") || []);
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const target = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, target))].focus();
  };

  const retrySent = () => setConversationState({ sentAttempt: getConversationState().sentAttempt + 1, sentStatus: "loading" });

  const toArchive = !filtering && !isArchive && archived.length > 0 && (
    <Button
      ref={switchRef}
      onClick={() => switchList(true)}
      startIcon={<ArchiveOutlinedIcon />}
      color="inherit"
      sx={{ width: "100%", minHeight: 56, px: 2.5, borderRadius: 0, justifyContent: "flex-start", textTransform: "none", fontWeight: 600, color: "text.secondary" }}
    >
      Archived · {archived.length}
    </Button>
  );

  if (filtering && !matches.length) return null;
  if (!filtering && !isArchive && !index.conversations.length) {
    if (status === "error") return <ErrorState title="Your mail could not be loaded" message={errorMessage} onRetry={onRetry} />;
    if (status === "loading" || !ready || sentStatus === "loading") return <ListSkeleton />;
    return (
      <>
        <EmptyState
          icon={<ForumOutlinedIcon />}
          title={archived.length ? "No conversations here" : "No conversations yet"}
          hint={archived.length ? "Everything is archived." : emptyHint}
          action={
            <Button variant="contained" onClick={onCompose} sx={{ minHeight: 44 }}>
              {archived.length ? "Write a message" : "Write your first message"}
            </Button>
          }
        />
        {toArchive}
      </>
    );
  }

  return (
    <Box sx={{ width: "100%" }}>
      {!filtering && status === "error" && <NoticeBanner text="New mail could not be loaded." actionLabel="Try again" onAction={onRetry} />}
      {!filtering && (sentStatus === "error" || (sentAttempt > 0 && sentStatus === "loading")) && (
        <NoticeBanner
          text="Your sent mail could not be loaded, so only received mail shows here."
          actionLabel="Try again"
          onAction={retrySent}
          busy={sentStatus === "loading"}
          busyLabel="Trying…"
        />
      )}
      {filtering && (
        <Typography component="h2" variant="body2" sx={{ px: 2, pt: 1.5, pb: 0.5, fontWeight: 700, color: "text.secondary" }}>
          People
        </Typography>
      )}
      {isArchive && (
        <Button
          ref={switchRef}
          onClick={() => switchList(false)}
          startIcon={<ArrowBackIcon />}
          sx={theme => ({ width: "100%", minHeight: 48, px: 2.5, borderRadius: 0, justifyContent: "flex-start", textTransform: "none", fontWeight: 600, borderBottom: `1px solid ${theme.palette.divider}` })}
        >
          Back to conversations
        </Button>
      )}
      <Box component="ul" ref={listRef} aria-label={isArchive ? "Archived conversations" : "Conversations"} onKeyDown={onKeyDown} sx={{ m: 0, p: 0 }}>
        {shown.map(conversation => (
          <ConversationRow
            key={conversation.key}
            conversation={conversation}
            ownNames={ownNames}
            unread={isArchive ? 0 : unreadIn(conversation, readState)}
            open={conversation.key === openKey}
            tabbable={conversation.key === tabKey}
            now={now}
            onOpen={open}
            onFocus={setFocusKey}
          />
        ))}
      </Box>
      {matches.length > shown.length && (
        <Box sx={{ display: "flex", justifyContent: "center", py: 2 }}>
          <Button variant="outlined" onClick={() => setLimit(value => value + CONVERSATION_PAGE)} sx={{ minHeight: 44 }}>
            Show more conversations
          </Button>
        </Box>
      )}
      {toArchive}
    </Box>
  );
}
