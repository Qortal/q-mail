/**
 * One conversation as a feed of messages, oldest at the top, with its topics
 * as filters and a composer bar below. Older messages load when the user
 * scrolls up to them.
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box, Button, Chip, IconButton, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CloseIcon from "@mui/icons-material/Close";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import UnarchiveOutlinedIcon from "@mui/icons-material/UnarchiveOutlined";
import { useSelector } from "react-redux";
import type { Conversation } from "../../../conversations/conversationIndex";
import type { Topic } from "../../../conversations/topics";
import { dayKey, dayLabel } from "../../../conversations/dates";
import type { ConversationMessage } from "../../../conversations/messages";
import { LoadMoreSentinel, EmptyState, ListSkeleton } from "../../../layout/states";
import { OverlayBackClose } from "../../../layout/OverlayBackClose";
import { PaneHeader } from "../../../layout/PaneHeader";
import type { RootState } from "../../../state/store";
import { requestBodies, retryBody } from "./bodyStore";
import { planNewTopic, planReply, planReplyTo, type ComposePlan } from "./composePlan";
import { ComposerBar, OpenComposer, type LeaveComposer, type StartWith } from "./ConversationComposer";
import { ConversationAvatar } from "./ConversationAvatar";
import { isUnread, useNow } from "./ConversationList";
import { ConversationName, spokenConversation } from "./ConversationName";
import { useConversationState } from "./conversationStore";
import { moveMessage, moveTopic } from "./moves";
import { useRowMenu } from "../useRowMenu";
import { resolveArchived, resolveOpen, type OpenConversation } from "./openConversation";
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
  /** Moves archived mail back. */
  onUnarchive: (rows: Array<{ id: string }>) => void;
  onForward: (body: any) => void;
  onOpenFull: (user: string, id: string, row: any) => void;
  /** The newest received message on show, for going back to the usual inbox. */
  onNewestReceived: (row: { user: string; id: string } | null) => void;
  /** How to leave the open composer; null while there is none. */
  onComposerChange: (leave: LeaveComposer | null) => void;
}

export function ConversationFeed(props: ConversationFeedProps) {
  const { open, onePane, onClose, ownNames, onArchive, onUnarchive } = props;
  const { index, ready } = useConversationState();
  const live = resolveOpen(open, index);
  const archived = resolveArchived(open, index);
  const [picked, setPicked] = useState<{ token: number; archived: boolean } | null>(null);
  const wantsArchived = picked?.token === open.token ? picked.archived : Boolean(open.archived);
  const showArchived = (on: boolean) => {
    setPicked({ token: open.token, archived: on });
    // The pressed button goes away with the feed it was on.
    requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-conversation-focus]")?.focus());
  };
  // Nothing archived is left to show: the next message that is archived must
  // not bring the archive back over an open composer.
  const isDone = ready && wantsArchived && !archived && Boolean(live);
  useEffect(() => {
    if (isDone) setPicked({ token: open.token, archived: false });
  }, [isDone, open.token]);

  const leave = useRef<LeaveComposer | null>(null);
  const { onComposerChange } = props;
  const setLeave = useCallback(
    (next: LeaveComposer | null) => {
      leave.current = next;
      onComposerChange(next);
    },
    [onComposerChange]
  );
  const mover = { archive: onArchive, unarchive: onUnarchive };
  // Taking "moved back" back can empty the topics, and the composer goes with them.
  const undoing = (toArchive: boolean) => (undo: () => void) => (!toArchive && leave.current ? leave.current(undo) : undo());

  const shown = wantsArchived && archived ? archived : live;
  const isArchive = Boolean(shown) && shown === archived;
  // Opened from the topics: Back leads there first.
  const fromTopics = isArchive && !open.archived && Boolean(live);
  return (
    <>
      <OverlayBackClose open={fromTopics} onClose={() => showArchived(false)} enabled={onePane} />
      {shown ? (
        <Feed
          key={`${open.token}${isArchive ? "-archived" : ""}`}
          {...props}
          onComposerChange={setLeave}
          conversation={shown}
          isArchive={isArchive}
          fromTopics={fromTopics}
          otherCount={(isArchive ? live : archived)?.messages.length ?? 0}
          onSwitch={() => showArchived(!isArchive)}
          onMoveMessage={(message, toArchive) => moveMessage(message, toArchive, mover, undoing(toArchive))}
          onMoveTopic={(key, label, toArchive) => moveTopic(shown, { key, label }, toArchive, ownNames, mover, undoing(toArchive))}
        />
      ) : (
        <>
          <PaneHeader title="Conversation" onBack={onePane ? onClose : undefined} backLabel="Back to conversations" actions={onePane ? undefined : <CloseButton onClose={onClose} />} />
          {ready ? (
            <EmptyState
              title={archived ? "Everything here is archived" : "This conversation is empty"}
              hint={archived ? "New mail brings the conversation back to your inbox." : "Its messages were archived or deleted."}
              action={
                <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 1 }}>
                  {archived && (
                    <Button variant="contained" onClick={() => showArchived(true)} sx={{ minHeight: 44 }}>
                      Show archived
                    </Button>
                  )}
                  <Button data-conversation-focus="" variant="outlined" onClick={onClose} sx={{ minHeight: 44 }}>
                    Back to conversations
                  </Button>
                </Box>
              }
            />
          ) : (
            <ListSkeleton rows={4} />
          )}
        </>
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
  isArchive: boolean;
  /** Messages in the archive, or outside it when the archive is showing. */
  otherCount: number;
  onPick: (key: string | null) => void;
  /** To the archive and back. */
  onSwitch: () => void;
  /** The header's Back leads to the topics already. */
  backInHeader: boolean;
  onMove: (key: string, label: string) => void;
  /** Null while nothing can be written. */
  onNewTopic: (() => void) | null;
}

const chipSx = { height: 36, maxWidth: 280, borderRadius: 999, fontSize: "0.9rem", fontWeight: 500, flexShrink: 0 };

function TopicBar({ conversation, active, more, isArchive, otherCount, onPick, onSwitch, backInHeader, onMove, onNewTopic }: TopicBarProps) {
  const menu = useRowMenu<Topic>();
  const barRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    // A mouse wheel only turns up and down.
    const onWheel = (event: WheelEvent) => {
      if (event.deltaX || !event.deltaY || bar.scrollWidth <= bar.clientWidth) return;
      event.preventDefault();
      bar.scrollLeft += event.deltaY;
    };
    bar.addEventListener("wheel", onWheel, { passive: false });
    return () => bar.removeEventListener("wheel", onWheel);
  }, []);
  // A topic picked from a message can be out of sight here.
  useEffect(() => {
    const bar = barRef.current;
    const chip = bar?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!bar || !chip) return;
    if (chip.offsetLeft < bar.scrollLeft) bar.scrollLeft = chip.offsetLeft - 16;
    else if (chip.offsetLeft + chip.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = chip.offsetLeft + chip.offsetWidth - bar.clientWidth + 16;
  }, [active]);

  const chip = (key: string | null, label: string, count: string, topic?: Topic) => (
    <Chip
      key={key === null ? "all" : `topic:${key}`}
      label={`${label} · ${count}`}
      onClick={() => onPick(key)}
      {...(topic && menu.triggerFor(topic))}
      title={topic ? `${label} (right-click or hold for more)` : undefined}
      aria-pressed={active === key}
      color={active === key ? "primary" : "default"}
      variant={active === key ? "filled" : "outlined"}
      sx={{ ...chipSx, fontWeight: active === key ? 600 : 500 }}
    />
  );
  const plus = more ? "+" : "";
  return (
    <Box
      ref={barRef}
      role="group"
      aria-label={isArchive ? "Archived topics" : "Topics"}
      sx={theme => ({
        position: "relative",
        display: "flex",
        gap: 1,
        px: 2,
        py: 1,
        flexShrink: 0,
        overflowX: "auto",
        overscrollBehaviorX: "contain",
        scrollbarWidth: "none",
        "&::-webkit-scrollbar": { display: "none" },
        borderBottom: `1px solid ${theme.palette.divider}`,
      })}
    >
      {isArchive ? (
        otherCount > 0 && !backInHeader && <Chip icon={<ArrowBackIcon fontSize="small" />} label="Back to topics" onClick={onSwitch} variant="outlined" sx={chipSx} />
      ) : (
        <Chip icon={<AddIcon fontSize="small" />} label="New topic" onClick={() => onNewTopic?.()} disabled={!onNewTopic} variant="outlined" sx={chipSx} />
      )}
      {chip(null, "All", String(conversation.messages.length))}
      {conversation.topics.map(topic => chip(topic.key, topic.label, `${topic.count}${plus}`, topic))}
      {!isArchive && otherCount > 0 && (
        <Chip icon={<ArchiveOutlinedIcon fontSize="small" />} label={`Archived · ${otherCount}`} onClick={onSwitch} variant="outlined" sx={chipSx} />
      )}
      {menu.renderMenu(topic => ({
        title: topic.label,
        ariaLabel: `Actions for the topic ${topic.label}`,
        actions: [
          isArchive
            ? { id: "unarchive", label: "Move topic back", onSelect: () => onMove(topic.key, topic.label) }
            : { id: "archive", label: "Archive topic", onSelect: () => onMove(topic.key, topic.label) },
        ],
      }))}
    </Box>
  );
}

interface FeedProps extends ConversationFeedProps {
  conversation: Conversation;
  /** Shows what is archived: nothing is written here or marked read. */
  isArchive: boolean;
  /** The archive was opened from the topics, not from the list. */
  fromTopics: boolean;
  otherCount: number;
  onSwitch: () => void;
  onMoveMessage: (message: ConversationMessage, toArchive: boolean) => void;
  onMoveTopic: (key: string, label: string, toArchive: boolean) => void;
}

function Feed(props: FeedProps) {
  const { conversation, isArchive, fromTopics, otherCount, ownNames, onePane, onClose, onMarkRead } = props;
  const hidden = props.hidden || isArchive;
  const { messages, topics, topicOf, participants } = conversation;
  const readState = useSelector((state: RootState) => state.mail.readState);
  const now = useNow();
  const [topic, setTopic] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ id: number; plan: ComposePlan; startWith: StartWith } | null>(null);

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
  const compose = (plan: ComposePlan | null, startWith: StartWith = "text") => {
    if (plan) leaving(() => setComposer({ id: nextId.current++, plan, startWith }));
  };
  const writeIn = (key: string | null) => compose(key === null ? planNewTopic(conversation, ownNames) : planReply(conversation, key, ownNames));
  const moveTopicAway = (key: string, label: string) => {
    const go = () => props.onMoveTopic(key, label, !isArchive);
    // The composer goes with its topic, or with the whole conversation.
    if (composer?.plan.topicKey === key || topics.length < 2) leaving(go);
    else go();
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
        const archive = () => latest.current.onMoveMessage(message, !latest.current.isArchive);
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
  const reply = isArchive ? null : planReply(conversation, shownTopic, ownNames);
  // One topic needs no picking.
  const actsOn = shownTopic === null ? (topics.length === 1 && !locked ? topics[0] : null) : topics.find(item => item.key === shownTopic);
  const moveLabel = actsOn && `${isArchive ? "Move topic back" : "Archive topic"}: ${actsOn.label}`;
  const subtitle = isArchive ? "Archived messages" : isGroup ? `${participants.length + 1} people, with you` : `${messages.length} message${messages.length === 1 ? "" : "s"}`;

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
        onBack={onePane ? () => leaving(fromTopics ? props.onSwitch : onClose) : undefined}
        backLabel={fromTopics ? "Back to topics" : "Back to conversations"}
        actions={
          <>
            {actsOn && moveLabel && (
              <IconButton onClick={() => moveTopicAway(actsOn.key, actsOn.label)} aria-label={moveLabel} title={moveLabel} sx={{ minWidth: 44, minHeight: 44 }}>
                {isArchive ? <UnarchiveOutlinedIcon /> : <ArchiveOutlinedIcon />}
              </IconButton>
            )}
            {!onePane && <CloseButton onClose={() => leaving(onClose)} />}
          </>
        }
      />
      <TopicBar
        conversation={conversation}
        active={shownTopic}
        more={locked}
        isArchive={isArchive}
        otherCount={otherCount}
        onPick={setTopic}
        onSwitch={() => leaving(props.onSwitch)}
        backInHeader={onePane && fromTopics}
        onMove={moveTopicAway}
        onNewTopic={waiting ? null : () => writeIn(null)}
      />

      <Box sx={{ position: "relative", flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <Box
          ref={scrollerRef}
          onScroll={onScroll}
          role="region"
          data-conversation-focus=""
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
                // Named where the topic changes, not on every message.
                const showsTopic = shownTopic === null && topics.length > 1 && (newDay || topicOf.get(previous.key) !== key);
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
                      topicLabel={showsTopic ? label : undefined}
                      isArchive={isArchive}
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

      {isArchive ? (
        actsOn && (
          <Box sx={theme => ({ display: "flex", justifyContent: "center", flexShrink: 0, p: 1, pb: "calc(env(safe-area-inset-bottom, 0px) + 8px)", borderTop: `1px solid ${theme.palette.divider}` })}>
            <Button variant="outlined" startIcon={<UnarchiveOutlinedIcon />} onClick={() => moveTopicAway(actsOn.key, actsOn.label)} sx={{ minHeight: 44, borderRadius: 999, px: 2.5, textTransform: "none", fontWeight: 600 }}>
              Move topic back
            </Button>
          </Box>
        )
      ) : composer ? (
        <OpenComposer
          key={composer.id}
          plan={composer.plan}
          startWith={composer.startWith}
          onePane={onePane}
          topics={topics}
          shownTopic={shownTopic}
          onPickTopic={writeIn}
          ownNames={ownNames}
          onClose={closeComposer}
          onLeaveChange={setLeaveComposer}
        />
      ) : (
        <ComposerBar
          label={waiting || !reply ? "Message" : `Message in ${reply.label}`}
          waiting={waiting || !reply}
          onStart={startWith => compose(reply, startWith)}
        />
      )}
    </>
  );
}
