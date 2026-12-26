/** One message in a conversation: the user's own on the right, everyone else's on the left. */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, ButtonBase, IconButton, Skeleton, Typography } from "@mui/material";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import ReplyOutlinedIcon from "@mui/icons-material/ReplyOutlined";
import { formatDatePattern } from "../../../utils/time";
import type { ConversationMessage } from "../../../conversations/messages";
import { splitQuotedHtml } from "../../../conversations/quotes";
import { AttachmentList, usableAttachments } from "../../../components/AttachmentPreview/AttachmentList";
import { ErrorBoundary } from "../../../components/common/ErrorBoundary";
import { NameText, spokenName, srOnly } from "../../../components/common/NameText";
import { DisplayHtml } from "../../../components/common/TextEditor/DisplayHtml";
import ReadOnlySlate from "../../../components/editor/ReadOnlySlate";
import { primarySoft } from "../../../hub-theme";
import { AvatarWrapper } from "../MailTable";
import { mailDateTime } from "../MessageDate";
import { mailDateDetail } from "../readerTime";
import { useRowMenu } from "../useRowMenu";
import type { RowMenuAction } from "../rowMenuActions";
import { statusText } from "./messageText";

/** Taller messages fold, with "Show more". */
export const FOLDED_HEIGHT = 360;
/** Folding away less than this would hide a line or two behind a button. */
const FOLD_SLACK = 80;

const textButtonSx = { minHeight: 44, my: "-4px", px: 1, textTransform: "none" as const, fontWeight: 600 };

function MessageBody({ body, onExpand }: { body: any; onExpand: () => void }) {
  const [showQuoted, setShowQuoted] = useState(false);
  const [open, setOpen] = useState(false);
  const [tooTall, setTooTall] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const html = typeof body.textContentV2 === "string" ? body.textContentV2 : "";
  const { visible, quoted } = useMemo(() => splitQuotedHtml(html), [html]);
  const legacyHtml = typeof body.htmlContent === "string" ? body.htmlContent : "";
  const hasText = Boolean(html || legacyHtml || body.textContent);
  const hasFiles = usableAttachments(body.attachments).length > 0;

  useEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    // Pictures and fonts settle later, so the height is watched, not read once.
    const measure = () => setTooTall(node.scrollHeight > FOLDED_HEIGHT + FOLD_SLACK);
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const folded = tooTall && !open;
  return (
    <>
      {(hasText || !hasFiles) && (
        <Box
          // Tabbing to a link in the folded part unfolds it.
          onFocus={() => {
            if (!folded) return;
            onExpand();
            setOpen(true);
          }}
          sx={{
            minWidth: 0,
            overflowWrap: "anywhere",
            ...(folded && {
              maxHeight: FOLDED_HEIGHT,
              overflow: "hidden",
              maskImage: "linear-gradient(to bottom, #000 calc(100% - 64px), transparent)",
            }),
          }}
        >
          <Box ref={contentRef}>
            {visible && <DisplayHtml html={visible} />}
            {legacyHtml && <DisplayHtml html={legacyHtml} />}
            {body.textContent && <ReadOnlySlate content={body.textContent} mode="mail" />}
            {!hasText && (
              <Typography variant="body2" color="text.secondary">
                This message has no text.
              </Typography>
            )}
          </Box>
        </Box>
      )}
      {tooTall && (
        <Button size="small" onClick={() => {
            if (!open) onExpand();
            setOpen(!open);
          }} aria-expanded={open} sx={{ ...textButtonSx, alignSelf: "flex-start" }}>
          {open ? "Show less" : "Show more"}
        </Button>
      )}
      {quoted && (
        <>
          <Button size="small" onClick={() => {
              if (!showQuoted) onExpand();
              setShowQuoted(!showQuoted);
            }} aria-expanded={showQuoted} sx={{ ...textButtonSx, alignSelf: "flex-start" }}>
            {showQuoted ? "Hide quoted text" : "Show quoted text"}
          </Button>
          {showQuoted && (
            <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
              <DisplayHtml html={quoted} />
            </Box>
          )}
        </>
      )}
      {hasFiles && <AttachmentList attachments={body.attachments} compact />}
    </>
  );
}

export interface BubbleActions {
  reply: (message: ConversationMessage) => void;
  forward: (message: ConversationMessage) => void;
  openFull: (message: ConversationMessage) => void;
  markUnread: (message: ConversationMessage) => void;
  /** To the archive, or back when it is there. */
  archive: (message: ConversationMessage) => void;
  retry: (message: ConversationMessage) => void;
  pickTopic: (key: string) => void;
  /** Text is about to unfold: the feed must not jump to its end. */
  expand: () => void;
}

interface MessageBubbleProps {
  message: ConversationMessage;
  topicKey: string | undefined;
  /** Only where it is worth naming: a run about one thing says it once. */
  topicLabel: string | undefined;
  /** Among archived mail: it can be moved back. */
  isArchive: boolean;
  unread: boolean;
  /** First of a run by the same person: carries the picture and, in a group, the name. */
  startsRun: boolean;
  isGroup: boolean;
  /** Skips drawing while far off screen. */
  deferred: boolean;
  /** One set of handlers for the whole feed, always the same object. */
  actions: BubbleActions;
}

export const MessageBubble = memo(function MessageBubble(props: MessageBubbleProps) {
  const { message, topicKey, topicLabel, isArchive, unread, startsRun, isGroup, deferred, actions } = props;
  const { mine, publisher, body, status, createdAt } = message;
  const menu = useRowMenu();
  const received = message.inboxIds.length > 0;
  const time = createdAt > 0 ? formatDatePattern(new Date(createdAt), "HH:mm") : "";
  const failed = status === "unavailable" || status === "failed";
  const canReply = !mine && !isArchive && Boolean(body);

  const menuActions: RowMenuAction[] = [];
  if (canReply) menuActions.push({ id: "reply", label: isGroup ? "Reply all" : "Reply", onSelect: () => actions.reply(message) });
  if (body) menuActions.push({ id: "forward", label: "Forward", onSelect: () => actions.forward(message) });
  if (body && received) menuActions.push({ id: "open", label: "Open full message", onSelect: () => actions.openFull(message) });
  if (received && !unread && !isArchive) menuActions.push({ id: "markUnread", label: "Mark as unread", onSelect: () => actions.markUnread(message) });
  if (isArchive) menuActions.push({ id: "unarchive", label: "Move back", onSelect: () => actions.archive(message) });
  else if (received) menuActions.push({ id: "archive", label: "Archive", onSelect: () => actions.archive(message) });

  const writer = mine ? "You" : spokenName(publisher);
  return (
    <Box
      component="li"
      data-message={message.key}
      sx={{
        listStyle: "none",
        display: "flex",
        flexDirection: mine ? "row-reverse" : "row",
        alignItems: "flex-start",
        gap: 1,
        mt: startsRun ? 1.5 : 0.5,
        // With a mouse the buttons wait until the message is pointed at.
        "@media (hover: hover) and (pointer: fine)": {
          "& [data-bubble-actions]": { opacity: 0, transition: "opacity 120ms ease" },
          "&:hover [data-bubble-actions], & [data-bubble-actions]:focus-within, & [data-bubble-actions]:has([aria-expanded=true])": { opacity: 1 },
        },
        ...(deferred && { contentVisibility: "auto", containIntrinsicSize: "auto 140px" }),
      }}
    >
      {!mine && (
        <Box aria-hidden sx={{ width: 44, flexShrink: 0 }}>
          {startsRun && <AvatarWrapper user={publisher} height="44px" />}
        </Box>
      )}
      <Box
        component="article"
        aria-label={`${writer}, ${mailDateDetail(createdAt)}`}
        sx={theme => ({
          minWidth: 0,
          maxWidth: { xs: "min(100%, 640px)", md: "min(82%, 720px)" },
          // Attachment cards and fold buttons need some room in a short message.
          ...(body && usableAttachments(body.attachments).length > 0 && { width: "100%", maxWidth: 480 }),
          display: "flex",
          flexDirection: "column",
          gap: 0.5,
          px: 1.75,
          pt: 1,
          pb: 0.75,
          borderRadius: "18px",
          [mine ? "borderBottomRightRadius" : "borderBottomLeftRadius"]: "6px",
          border: `1px solid ${mine ? "transparent" : theme.palette.divider}`,
          backgroundColor: theme.palette.background.paper,
          // The soft accent is translucent: over the paper, text keeps its contrast.
          backgroundImage: mine ? `linear-gradient(${primarySoft(theme)}, ${primarySoft(theme)})` : "none",
        })}
      >
        {isGroup && !mine && startsRun && (
          <Typography noWrap sx={{ fontWeight: 700, fontSize: "0.95rem" }}>
            <NameText name={publisher} />
          </Typography>
        )}
        {topicLabel !== undefined && topicKey !== undefined && (
          <ButtonBase
            onClick={() => actions.pickTopic(topicKey)}
            aria-label={`Topic ${topicLabel}. Show only this topic`}
            sx={theme => ({
              alignSelf: "flex-start",
              maxWidth: "100%",
              minHeight: 40,
              my: "-9px",
              borderRadius: 1,
              color: "primary.main",
              "&:hover": { textDecoration: "underline" },
              "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 2 },
            })}
          >
            <Typography component="span" noWrap sx={{ fontSize: "0.875rem", fontWeight: 600 }}>
              {topicLabel}
            </Typography>
          </ButtonBase>
        )}

        {body ? (
          <ErrorBoundary
            resetKey={message.key}
            fallback={
              <Typography variant="body2" color="text.secondary">
                This message can't be shown.
              </Typography>
            }
          >
            <MessageBody body={body} onExpand={actions.expand} />
          </ErrorBoundary>
        ) : !status || status === "loading" || status === "retrying" ? (
          <Box sx={{ width: 220, maxWidth: "100%" }}>
            <Box component="span" sx={srOnly}>
              Loading message
            </Box>
            <Skeleton width="90%" />
            <Skeleton width="60%" />
          </Box>
        ) : (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", color: "text.secondary" }}>
            <LockOutlinedIcon aria-hidden fontSize="small" />
            <Typography variant="body2">{statusText(status)}</Typography>
            {failed && (
              <Button size="small" onClick={() => actions.retry(message)} sx={{ minHeight: 44, textTransform: "none" }}>
                Try again
              </Button>
            )}
          </Box>
        )}

        <Box sx={{ display: "flex", alignItems: "center", minHeight: 20, mr: "-8px" }}>
          <Typography
            component="time"
            variant="body2"
            dateTime={mailDateTime(createdAt)}
            title={mailDateDetail(createdAt)}
            sx={{ color: "text.secondary", fontSize: "0.875rem", lineHeight: 1.4, mr: "auto", pr: 1 }}
          >
            {time}
          </Typography>
          {/* 44 px to press in a line of 20. */}
          <Box data-bubble-actions="" sx={{ display: "flex", my: "-12px", color: "text.secondary", "& button": { color: "inherit", minWidth: 44, minHeight: 44 } }}>
            {canReply && (
              <IconButton
                onClick={() => actions.reply(message)}
                aria-label={`${isGroup ? "Reply all" : "Reply"} to this message`}
                title={isGroup ? "Reply all" : "Reply"}
              >
                <ReplyOutlinedIcon fontSize="small" />
              </IconButton>
            )}
            {menuActions.length > 0 && (
              <IconButton
                onClick={event => {
                  event.stopPropagation();
                  menu.openAt(event.currentTarget);
                }}
                aria-label="More actions for this message"
                aria-haspopup="menu"
                title="More"
                aria-expanded={menu.isOpen}
              >
                <MoreHorizIcon fontSize="small" />
              </IconButton>
            )}
          </Box>
        </Box>
        {menuActions.length > 0 && menu.renderMenu(() => ({ actions: menuActions, ariaLabel: "Message actions" }))}
      </Box>
    </Box>
  );
});
