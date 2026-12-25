/**
 * One conversation as a feed of messages, oldest at the top, with its topics
 * as filters and a composer bar below. Older messages load when the user
 * scrolls up to them.
 */
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box, Button, Chip, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import { useSelector } from "react-redux";
import type { Conversation } from "../../../conversations/conversationIndex";
import { dayKey, dayLabel } from "../../../conversations/dates";
import type { ConversationMessage } from "../../../conversations/messages";
import { LoadMoreSentinel, EmptyState, ListSkeleton } from "../../../layout/states";
import { PaneHeader } from "../../../layout/PaneHeader";
import type { RootState } from "../../../state/store";
import { requestBodies, retryBody } from "./bodyStore";
import { planNewTopic, planReply, planReplyTo, type ComposePlan } from "./composePlan";
import { ComposerBar, OpenComposer, type LeaveComposer } from "./ConversationComposer";
import { ConversationAvatar } from "./ConversationAvatar";
import { isUnread, useNow } from "./ConversationList";
import { ConversationName, spokenConversation } from "./ConversationName";
import { useConversationState } from "./conversationStore";
import { resolveOpen, type OpenConversation } from "./openConversation";
import { MessageBubble, type BubbleActions } from "./MessageBubble";

/** Messages shown and decrypted at first, and added each time older ones are asked for. */
export const FEED_PAGE = 30;
/** From here on, messages far off screen are not drawn. */
const DEFER_FROM = 60;
/** This close to the end counts as being at the end. */
const AT_END_PX = 60;

export interface ConversationFeedProps {
  open: OpenConversation;
  ownNames: string[];
  /** One pane at a time: a Back button instead of Close. */
  onePane: boolean;
  /** Settings covers the mailbox: nothing gets marked read. */
  hidden: boolean;
  onClose: () => void;
  onMarkRead: (rows: Array<{ id: string }>) => void;
  onMarkUnread: (rows: Array<{ id: string }>) => void;
  onArchive: (rows: Array<{ id: string }>) => void;
  onForward: (body: any) => void;
  onOpenFull: (user: string, id: string, row: any) => void;
  /** The newest received message on show, for going back to the usual inbox. */
  onNewestReceived: (row: { user: string; id: string } | null) => void;
  /** How to leave the open composer; null while there is none. */
  onComposerChange: (leave: LeaveComposer | null) => void;
}

export function ConversationFeed(props: ConversationFeedProps) {
  const { open, onePane, onClose } = props;
  const { index, ready } = useConversationState();
  const conversation = resolveOpen(open, index);
  if (conversation) return <Feed key={open.token} {...props} conversation={conversation} />;
  return (
    <>
      <PaneHeader title="Conversation" onBack={onePane ? onClose : undefined} backLabel="Back to conversations" actions={onePane ? undefined : <CloseButton onClose={onClose} />} />
      {ready ? (
        <EmptyState
          title="This conversation is empty"
          hint="Its messages were archived or deleted."
          action={
            <Button variant="outlined" onClick={onClose} sx={{ minHeight: 44 }}>
              Back to conversations
            </Button>
          }
        />
      ) : (
        <ListSkeleton rows={4} />
      )}
    </>
  );
}

const CloseButton = ({ onClose }: { onClose: () => void }) => (
  <IconButton onClick={onClose} aria-label="Close conversation" title="Close" sx={{ minWidth: 44, minHeight: 44 }}>
    <CloseIcon />
  </IconButton>
);

interface TopicBarProps {
  conversation: Conversation;
  active: string | null;
  /** Older messages are still locked, so the counts can grow. */
  more: boolean;
  onPick: (key: string | null) => void;
}

const TopicBar = memo(function TopicBar({ conversation, active, more, onPick }: TopicBarProps) {
  const chip = (key: string | null, label: string, count: string) => (
    <Chip
      key={key === null ? "all" : `topic:${key}`}
      label={`${label} · ${count}`}
      onClick={() => onPick(key)}
      aria-pressed={active === key}
      color={active === key ? "primary" : "default"}
      variant={active === key ? "filled" : "outlined"}
      sx={{ height: 36, maxWidth: 280, borderRadius: 999, fontSize: "0.9rem", fontWeight: active === key ? 600 : 500, flexShrink: 0 }}
    />
  );
  const plus = more ? "+" : "";
  return (
    <Box
      role="group"
      aria-label="Topics"
      sx={theme => ({
        display: "flex",
        gap: 1,
        px: 2,
        py: 1,
        flexShrink: 0,
        overflowX: "auto",
        scrollbarWidth: "thin",
        borderBottom: `1px solid ${theme.palette.divider}`,
      })}
    >
      {chip(null, "All", String(conversation.messages.length))}
      {conversation.topics.map(topic => chip(topic.key, topic.label, `${topic.count}${plus}`))}
    </Box>
  );
});

function Feed(props: ConversationFeedProps & { conversation: Conversation }) {
  const { conversation, ownNames, onePane, hidden, onClose, onMarkRead } = props;
  const { messages, topics, topicOf, participants } = conversation;
  const readState = useSelector((state: RootState) => state.mail.readState);
  const now = useNow();
  const [topic, setTopic] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ id: number; plan: ComposePlan } | null>(null);

  // The window grows upwards; newer messages always show.
  const [since, setSince] = useState(() => messages[Math.max(0, messages.length - FEED_PAGE)]?.createdAt ?? 0);
  const [pages, setPages] = useState(1);
  const loadedPart = useMemo(() => messages.filter(message => message.createdAt >= since), [messages, since]);
  const olderCount = messages.length - loadedPart.length;
  // Sent mail can arrive after the conversation was opened, years of it at
  // once: that is no reason to decrypt all of it.
  if (loadedPart.length > (pages + 1) * FEED_PAGE) {
    const start = messages[messages.length - pages * FEED_PAGE].createdAt;
    if (start > since) setSince(start);
  }
  const shownTopic = topic !== null && topics.some(item => item.key === topic) ? topic : null;
  const shown = shownTopic === null ? loadedPart : loadedPart.filter(message => topicOf.get(message.key) === shownTopic);
  // Not the ones peers are asked for again: those can take a minute.
  const loading = loadedPart.some(message => !message.status || message.status === "loading");
  const locked = messages.some(message => !message.body);

  useEffect(() => {
    // Newest first: that is where the reader starts.
    const missing = loadedPart.filter(message => !message.status).map(message => message.copies[0]);
    if (missing.length) requestBodies(missing.reverse(), ownNames);
  }, [loadedPart, ownNames]);

  // ---- read marks: once per opening, so "Mark as unread" stays
  const { marked } = props.open;
  useEffect(() => {
    if (hidden) return;
    const mark = () => {
      if (document.visibilityState === "hidden") return;
      // Only once decrypted: before that a group mail may still be listed
      // under its sender, and it isn't on screen as such.
      const ids = shown
        .filter(message => !marked.has(message.key) && (message.body || message.status === "unableToDecrypt"))
        .flatMap(message => {
          marked.add(message.key);
          return isUnread(message, readState) ? message.inboxIds : [];
        });
      if (ids.length) onMarkRead(ids.map(id => ({ id })));
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [hidden, marked, onMarkRead, readState, shown]);

  const { onNewestReceived } = props;
  const newestReceivedId = [...messages].reverse().find(message => message.inboxIds.length);
  useEffect(() => {
    onNewestReceived(newestReceivedId ? { user: newestReceivedId.publisher, id: newestReceivedId.inboxIds[0] } : null);
    return () => onNewestReceived(null);
  }, [newestReceivedId, onNewestReceived]);

  // ---- scrolling: stay at the newest message unless the user scrolled up
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  const [showJump, setShowJump] = useState(false);
  const toEnd = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    atEnd.current = true;
    scroller.scrollTop = scroller.scrollHeight;
    setShowJump(false);
  }, []);
  useLayoutEffect(toEnd, [shownTopic, toEnd]);
  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content || typeof ResizeObserver !== "function") return;
    // Bodies arrive, pictures load, the composer opens: keep the end in view.
    const observer = new ResizeObserver(() => {
      if (atEnd.current) scroller.scrollTop = scroller.scrollHeight;
      else setShowJump(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight >= AT_END_PX);
    });
    observer.observe(content);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);
  const onScroll = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    // Only moving up leaves the end: content that grew below does not.
    if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < AT_END_PX) atEnd.current = true;
    else if (scroller.scrollTop < lastTop.current) atEnd.current = false;
    lastTop.current = scroller.scrollTop;
    setShowJump(!atEnd.current);
  };

  const loadOlder = () => {
    const scroller = scrollerRef.current;
    // Browsers keep the message in view in place when content is added above
    // it, but not from the very top of a scroller.
    if (scroller && scroller.scrollTop < 1 && !atEnd.current) scroller.scrollTop = 1;
    setSince(messages[Math.max(0, olderCount - FEED_PAGE)]?.createdAt ?? 0);
    setPages(count => count + 1);
  };

  // ---- composing
  const nextId = useRef(1);
  const leaveComposer = useRef<LeaveComposer | null>(null);
  const { onComposerChange } = props;
  const setLeaveComposer = useCallback(
    (leave: LeaveComposer | null) => {
      leaveComposer.current = leave;
      onComposerChange(leave);
    },
    [onComposerChange]
  );
  /** Does something that takes the open composer away. */
  const leaving = (then: () => void) => (leaveComposer.current ? leaveComposer.current(then) : then());
  const compose = (plan: ComposePlan | null) => {
    if (plan) leaving(() => setComposer({ id: nextId.current++, plan }));
  };
  const closeComposer = useCallback(() => setComposer(null), []);

  // The bubbles get one object for good, so typing or a new mail doesn't redraw them.
  const latest = useRef({ ...props, compose, leaving });
  latest.current = { ...props, compose, leaving };
  const actions = useMemo<BubbleActions>(() => {
    const rowsOf = (message: ConversationMessage) => message.inboxIds.map(id => ({ id }));
    return {
      reply: message => latest.current.compose(planReplyTo(latest.current.conversation, message)),
      forward: message => latest.current.leaving(() => latest.current.onForward(message.body)),
      openFull: message => {
        const row = message.copies.find(copy => copy.id === message.inboxIds[0]);
        if (row) latest.current.leaving(() => latest.current.onOpenFull(row.user, row.id, row));
      },
      markUnread: message => latest.current.onMarkUnread(rowsOf(message)),
      archive: message => {
        const archive = () => latest.current.onArchive(rowsOf(message));
        // Without its last message the conversation goes, and the composer with it.
        if (latest.current.conversation.messages.length > 1) archive();
        else latest.current.leaving(archive);
      },
      retry: message => retryBody(message.copies[0], latest.current.ownNames),
      pickTopic: setTopic,
      expand: () => {
        atEnd.current = false;
      },
    };
  }, []);

  const isGroup = participants.length > 1;
  // Until a mail to several people is decrypted, they are a guess from its copies, and
  // one of those may have been a Bcc.
  const waiting = !conversation.resolved;
  const subtitle = isGroup ? `${participants.length + 1} people, with you` : `${messages.length} message${messages.length === 1 ? "" : "s"}`;

  return (
    <>
      <PaneHeader
        hideOnScroll={false}
        title={
          <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
            <ConversationAvatar participants={participants} ownName={conversation.latest.publisher} size={40} />
            <Box component="span" title={participants.join(", ")} sx={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
              <ConversationName participants={participants} />
              <Typography component="span" variant="body2" color="text.secondary" noWrap sx={{ display: "block" }}>
                {subtitle}
              </Typography>
            </Box>
          </Box>
        }
        onBack={onePane ? () => leaving(onClose) : undefined}
        backLabel="Back to conversations"
        actions={onePane ? undefined : <CloseButton onClose={() => leaving(onClose)} />}
      />
      {topics.length > 0 && <TopicBar conversation={conversation} active={shownTopic} more={locked} onPick={setTopic} />}

      <Box sx={{ position: "relative", flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <Box
          ref={scrollerRef}
          onScroll={onScroll}
          role="region"
          aria-label={`Messages with ${spokenConversation(participants)}`}
          tabIndex={0}
          sx={theme => ({
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            overflowX: "hidden",
            overscrollBehavior: "contain",
            "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: -2 },
          })}
        >
          <Box ref={contentRef} sx={{ px: { xs: 1.25, md: 2.5 }, pt: 1, pb: 2 }}>
            {olderCount > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", py: 1, overflowAnchor: "none" }}>
                {/* On its own only without a topic: a rare topic would pull in the whole history. */}
                {shownTopic === null && <LoadMoreSentinel key={olderCount} onVisible={loadOlder} disabled={loading} />}
                <Button variant="outlined" onClick={loadOlder} sx={{ minHeight: 44, borderRadius: 999, px: 2.5, textTransform: "none" }}>
                  Load older messages
                </Button>
              </Box>
            )}
            {!shown.length && (
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center", py: 4 }}>
                {loading ? "Loading messages…" : "The messages of this topic are further back."}
              </Typography>
            )}
            <Box component="ul" aria-label="Messages" sx={{ m: 0, p: 0 }}>
              {shown.map((message, position) => {
                const previous = shown[position - 1];
                const newDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt);
                const key = topicOf.get(message.key);
                const label = key === undefined ? undefined : topics.find(item => item.key === key)?.label;
                return (
                  <Fragment key={message.key}>
                    {newDay && (
                      <Box
                        component="li"
                        sx={{ listStyle: "none", display: "flex", justifyContent: "center", pt: 2.5, pb: 0.5, overflowAnchor: "none" }}
                      >
                        <Typography
                          component="h2"
                          variant="body2"
                          sx={theme => ({
                            px: 1.5,
                            py: 0.25,
                            borderRadius: 999,
                            fontWeight: 600,
                            color: "text.secondary",
                            backgroundColor: theme.palette.background.paper,
                            border: `1px solid ${theme.palette.divider}`,
                          })}
                        >
                          {dayLabel(message.createdAt, now)}
                        </Typography>
                      </Box>
                    )}
                    <MessageBubble
                      message={message}
                      topicKey={key}
                      topicLabel={label}
                      topicActive={shownTopic !== null}
                      unread={isUnread(message, readState)}
                      startsRun={newDay || previous.publisher !== message.publisher}
                      isGroup={isGroup}
                      deferred={shown.length > DEFER_FROM}
                      actions={actions}
                    />
                  </Fragment>
                );
              })}
            </Box>
          </Box>
        </Box>
        {showJump && (
          <IconButton
            onClick={toEnd}
            aria-label="Go to the newest message"
            title="Newest message"
            sx={theme => ({
              position: "absolute",
              right: 16,
              bottom: 12,
              width: 44,
              height: 44,
              backgroundColor: theme.palette.background.paper,
              border: `1px solid ${theme.palette.divider}`,
              boxShadow: theme.shadows[3],
              "&:hover": { backgroundColor: theme.palette.background.paper, borderColor: theme.palette.primary.main },
            })}
          >
            <KeyboardArrowDownIcon />
          </IconButton>
        )}
      </Box>

      {composer ? (
        <OpenComposer key={composer.id} plan={composer.plan} ownNames={ownNames} onClose={closeComposer} onLeaveChange={setLeaveComposer} />
      ) : (
        <ComposerBar
          reply={planReply(conversation, shownTopic, ownNames)}
          waiting={waiting}
          onReply={() => compose(planReply(conversation, shownTopic, ownNames))}
          onNewTopic={() => compose(planNewTopic(conversation, ownNames))}
        />
      )}
    </>
  );
}
