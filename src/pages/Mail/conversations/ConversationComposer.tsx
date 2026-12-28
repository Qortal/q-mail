/**
 * The bar under a conversation, and the app's own composer it opens. Sending
 * is entirely the composer's work, so mail written here is the same as mail
 * written anywhere else in Q-Mail.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, ButtonBase, IconButton } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AttachFileOutlinedIcon from "@mui/icons-material/AttachFileOutlined";
import CloseIcon from "@mui/icons-material/Close";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import CloseFullscreenRoundedIcon from "@mui/icons-material/CloseFullscreenRounded";
import OpenInFullRoundedIcon from "@mui/icons-material/OpenInFullRounded";
import type { Topic } from "../../../conversations/topics";
import { BottomSheetMenu } from "../../../components/common/BottomSheetMenu";
import { ErrorBoundary } from "../../../components/common/ErrorBoundary";
import { lazyNamed } from "../../../components/common/lazyNamed";
import useConfirmationModal from "../../../hooks/useConfirmModal";
import { headerFill } from "../../../hub-theme";
import { SHORT_FRAME_MEDIA, useLandscapeFrame } from "../../../utils/hubFrame";
import { OverlayBackClose } from "../../../layout/OverlayBackClose";
import { ErrorState } from "../../../layout/states";
import type { ComposePlan } from "./composePlan";
import { composeRowSx, FIELD_RADIUS, fieldSx, FormattingIcon, keepFocus, roundButtonSx } from "../composeRow";
import type { ComposerCloseGuard } from "../useComposerCloseGuard";
import { recordSentMail } from "./conversationStore";

const NewMessage = lazyNamed(() => import("../NewMessage"), "NewMessage");
const ignore = () => undefined;

/** Closes the composer, then does `then`. Asks first when attached files, or text no draft can keep, would be lost. */
export interface LeaveComposer {
  (then?: () => void): void;
  /** Whether it would ask first. */
  asks: () => boolean;
}

/** What was pressed to open the composer. */
export type StartWith = "text" | "files" | "format";

interface OpenComposerProps {
  plan: ComposePlan;
  startWith: StartWith;
  /** One pane at a time: full screen covers the whole app, and Back leaves it. */
  onePane: boolean;
  /** To write in instead. */
  topics: Topic[];
  /** The topic showing alone above: a composer with nothing in it follows. */
  shownTopic: string | null;
  /** Another topic was picked, or null for a new one. */
  onPickTopic: (key: string | null) => void;
  ownNames: string[];
  /** The mail was sent or discarded, or the composer may go. */
  onClose: () => void;
  /** Told how to leave this composer, and null when it is gone. */
  onLeaveChange: (leave: LeaveComposer | null) => void;
}

/** One composing session. The parent gives each a new `key`: the composer sets itself up once, on mount. */
export function OpenComposer({ plan, startWith, onePane, topics, shownTopic, onPickTopic, ownNames, onClose, onLeaveChange }: OpenComposerProps) {
  // Fixed for the session: the composer starts over when these change, and
  // names that load later must not wipe what was typed.
  const [names] = useState(ownNames);
  const [started] = useState(plan);
  const prefill = useMemo(
    () =>
      started.kind === "new"
        ? {
            draftId: 1,
            fromName: started.fromName,
            toValue: started.to,
            toType: "name" as const,
            subject: started.subject,
            ccNames: started.cc,
            draftScope: started.draftScope,
          }
        : null,
    [started]
  );
  const files = useRef(0);
  const setFiles = useCallback((count: number) => {
    files.current = count;
  }, []);
  const { Modal: FilesModal, showModal: askAboutFiles } = useConfirmationModal({
    title: "Close without the attached files?",
    message: "Your text is kept as a draft, but attached files are not. You would have to attach them again.",
    confirmLabel: "Close anyway",
    cancelLabel: "Keep writing",
  });
  const guard = useRef<ComposerCloseGuard | null>(null);
  const leave = useCallback(
    (then?: () => void) => {
      const go = () => {
        onClose();
        then?.();
      };
      // Without a recipient there is no draft to keep the text.
      const losesText = guard.current?.wouldLoseText();
      if (!losesText && !files.current) return go();
      const asked = losesText ? guard.current!.confirmDiscard() : askAboutFiles();
      void asked.then(confirmed => confirmed && go());
    },
    [askAboutFiles, onClose]
  );
  useEffect(() => {
    onLeaveChange(Object.assign((then?: () => void) => leave(then), { asks: () => Boolean(guard.current?.wouldLoseText()) || files.current > 0 }));
    return () => onLeaveChange(null);
  }, [leave, onLeaveChange]);
  const followed = useRef(shownTopic);
  useEffect(() => {
    if (followed.current === shownTopic) return;
    followed.current = shownTopic;
    // No guard yet: the editor is still loading, so nothing is written.
    if (shownTopic !== null && shownTopic !== started.topicKey && (!guard.current || guard.current.isUntouched())) onPickTopic(shownTopic);
  }, [onPickTopic, shownTopic, started]);
  const isNewTopic = started.kind === "new" && started.topicKey === null;
  const [picked, setExpanded] = useState(false);
  // A phone on its side has no room for less.
  const landscape = useLandscapeFrame();
  const expanded = picked || landscape;
  const shrink = useCallback(() => setExpanded(false), []);
  const headerButtons = (
    <>
      {!landscape && (
        <IconButton
          onClick={() => setExpanded(!expanded)}
          onMouseDown={keepFocus}
          aria-label={expanded ? "Leave full screen" : "Write in full screen"}
          title={expanded ? "Leave full screen" : "Write in full screen"}
          sx={roundButtonSx}
        >
          {expanded ? <CloseFullscreenRoundedIcon fontSize="small" /> : <OpenInFullRoundedIcon fontSize="small" />}
        </IconButton>
      )}
      <IconButton onClick={() => leave()} aria-label="Close and keep the draft" title="Close and keep the draft" sx={roundButtonSx}>
        <CloseIcon fontSize="small" />
      </IconButton>
    </>
  );

  return (
    <Box
      component="section"
      aria-label={isNewTopic ? "New topic" : `Reply in ${started.label}`}
      // The first Escape leaves full screen; a list open in it closes itself.
      onKeyDown={event => {
        if (!expanded || landscape || event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        shrink();
      }}
      sx={theme => ({
        display: "flex",
        flexDirection: "column",
        flex: "0 1 auto",
        minHeight: 0,
        // More of a pane that a phone's keyboard has made low.
        maxHeight: "max(65%, 340px)",
        [`@media ${SHORT_FRAME_MEDIA}`]: { maxHeight: "100%" },
        borderTop: `1px solid ${theme.palette.divider}`,
        backgroundColor: headerFill(theme),
        ...(expanded && {
          position: onePane ? "fixed" : "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: onePane ? "var(--qmail-app-height, 100dvh)" : "100%",
          maxHeight: "none",
          // Over the app's own bars, under every dialog.
          zIndex: theme.zIndex.modal - 50,
          pt: "env(safe-area-inset-top, 0px)",
          borderTop: 0,
          backgroundColor: theme.palette.background.default,
          "@keyframes qmail-compose-grow": { from: { opacity: 0.4, transform: "translateY(32px)" } },
          animation: "qmail-compose-grow 180ms cubic-bezier(0.2, 0, 0, 1)",
          "@media (prefers-reduced-motion: reduce)": { animation: "none" },
        }),
      })}
    >
      <OverlayBackClose open={expanded && !landscape} onClose={shrink} enabled={onePane} />
      <ErrorBoundary fallback={<ErrorState title="The editor could not be opened" />}>
        <Suspense fallback={<ComposerBar label="Opening…" waiting />}>
          <NewMessage
            compact
            startWith={startWith === "text" ? undefined : startWith}
            compactTitle={<TopicPicker topics={topics} current={started.topicKey} label={isNewTopic ? "New topic" : started.label} onPick={onPickTopic} />}
            compactEnd={headerButtons}
            fill={landscape ? "wide" : expanded ? "full" : undefined}
            inlineMode
            hideButton
            offerGroups={false}
            replyTo={started.kind === "reply" ? started.replyTo : null}
            replyAll={started.kind === "reply" && started.replyAll}
            setReplyTo={ignore}
            forwardInfo={null}
            setForwardInfo={ignore}
            ownedNames={names}
            composePrefill={prefill}
            onAttachmentCount={setFiles}
            closeGuardRef={guard}
            onMailSent={recordSentMail}
            onRequestClose={onClose}
          />
        </Suspense>
      </ErrorBoundary>
      <FilesModal />
    </Box>
  );
}

/** The topic being written in; opens a menu with the others. */
function TopicPicker({ topics, current, label, onPick }: { topics: Topic[]; current: string | null; label: string; onPick: (key: string | null) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  // Picking the ticked one is how a menu is closed, not a new start.
  const pick = (key: string | null) => {
    if (key !== current) onPick(key);
  };
  return (
    <>
      <Button
        onClick={event => {
          setAnchor(event.currentTarget);
          setOpen(true);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}. Write in another topic`}
        title="Write in another topic"
        endIcon={<KeyboardArrowDownIcon />}
        sx={{ flex: "0 1 auto", minWidth: 0, maxWidth: "50%", minHeight: 44, px: 1, textTransform: "none", fontWeight: 700, fontSize: "0.95rem" }}
      >
        <Box component="span" sx={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {label}
        </Box>
      </Button>
      <BottomSheetMenu
        open={open}
        onClose={() => setOpen(false)}
        anchorEl={anchor}
        title="Write in"
        ariaLabel="Write in another topic"
        items={[
          { id: "new", label: "New topic", icon: <AddIcon fontSize="small" />, selected: current === null, onSelect: () => pick(null) },
          ...topics.map(topic => ({
            id: `topic:${topic.key}`,
            label: topic.label,
            selected: topic.key === current,
            onSelect: () => pick(topic.key),
          })),
        ]}
      />
    </>
  );
}

interface ComposerBarProps {
  /** Where the text goes, e.g. "Message in Holiday". */
  label: string;
  /** Nothing can be written (yet): who the mail would go to is not certain. */
  waiting: boolean;
  /** Turns the bar into the composer. */
  onStart?: (startWith: StartWith) => void;
}

/** The composer at rest. It looks like the open one; the editor loads once it is touched. */
export function ComposerBar({ label, waiting, onStart }: ComposerBarProps) {
  return (
    <Box sx={theme => ({ ...composeRowSx, flexShrink: 0, borderTop: `1px solid ${theme.palette.divider}`, backgroundColor: headerFill(theme) })}>
      <Box sx={{ ...fieldSx, display: "flex", "&:hover": { borderColor: waiting ? undefined : "primary.main" } }}>
        <IconButton onClick={() => onStart?.("files")} disabled={waiting} aria-label="Attach files" title="Attach files" sx={roundButtonSx}>
          <AttachFileOutlinedIcon />
        </IconButton>
        <IconButton onClick={() => onStart?.("format")} disabled={waiting} aria-label="Formatting" title="Formatting" sx={roundButtonSx}>
          <FormattingIcon />
        </IconButton>
        <ButtonBase
          onClick={() => onStart?.("text")}
          disabled={waiting}
          sx={theme => ({
            flex: 1,
            minWidth: 0,
            height: 44,
            pl: "6px",
            pr: "16px",
            justifyContent: "flex-start",
            cursor: "text",
            borderRadius: FIELD_RADIUS,
            "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: -2 },
          })}
        >
          <Box
            component="span"
            sx={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "1.0625rem", lineHeight: "24px", color: "var(--qmail-compose-placeholder)" }}
          >
            {label}
          </Box>
        </ButtonBase>
      </Box>
    </Box>
  );
}
