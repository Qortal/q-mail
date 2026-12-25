/**
 * The bar under a conversation, and the app's own composer it opens. Sending
 * is entirely the composer's work, so mail written here is the same as mail
 * written anywhere else in Q-Mail.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, IconButton, Typography } from "@mui/material";
import AddCommentOutlinedIcon from "@mui/icons-material/AddCommentOutlined";
import CloseIcon from "@mui/icons-material/Close";
import ReplyOutlinedIcon from "@mui/icons-material/ReplyOutlined";
import { ErrorBoundary } from "../../../components/common/ErrorBoundary";
import { lazyNamed } from "../../../components/common/lazyNamed";
import useConfirmationModal from "../../../hooks/useConfirmModal";
import { headerFill } from "../../../hub-theme";
import { ErrorState, ListSkeleton } from "../../../layout/states";
import type { ComposePlan } from "./composePlan";
import type { ComposerCloseGuard } from "../useComposerCloseGuard";
import { recordSentMail } from "./conversationStore";

const NewMessage = lazyNamed(() => import("../NewMessage"), "NewMessage");
const ignore = () => undefined;

/** Closes the composer, then does `then`. Asks first when attached files, or text no draft can keep, would be lost. */
export type LeaveComposer = (then?: () => void) => void;

interface OpenComposerProps {
  plan: ComposePlan;
  ownNames: string[];
  /** The mail was sent or discarded, or the composer may go. */
  onClose: () => void;
  /** Told how to leave this composer, again after each "Keep writing", and null when it is gone. */
  onLeaveChange: (leave: LeaveComposer | null) => void;
}

/** One composing session. The parent gives each a new `key`: the composer sets itself up once, on mount. */
export function OpenComposer({ plan, ownNames, onClose, onLeaveChange }: OpenComposerProps) {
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
  const [stayed, setStayed] = useState(0);
  const leave = useCallback<LeaveComposer>(
    then => {
      const go = () => {
        onClose();
        then?.();
      };
      // Without a recipient there is no draft to keep the text.
      const losesText = guard.current?.wouldLoseText();
      if (!losesText && !files.current) return go();
      const asked = losesText ? guard.current!.confirmDiscard() : askAboutFiles();
      void asked.then(confirmed => (confirmed ? go() : setStayed(count => count + 1)));
    },
    [askAboutFiles, onClose]
  );
  useEffect(() => {
    void stayed;
    onLeaveChange(then => leave(then));
    return () => onLeaveChange(null);
  }, [leave, onLeaveChange, stayed]);
  const isNewTopic = started.kind === "new" && started.topicKey === null;

  return (
    <Box
      component="section"
      aria-label={isNewTopic ? "New topic" : `Reply in ${started.label}`}
      sx={theme => ({
        display: "flex",
        flexDirection: "column",
        flex: "0 1 auto",
        minHeight: 0,
        maxHeight: "65%",
        borderTop: `1px solid ${theme.palette.divider}`,
        backgroundColor: headerFill(theme),
      })}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, pl: 2, pr: 0.5, flexShrink: 0 }}>
        <Typography component="h2" noWrap sx={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: "1rem" }}>
          {isNewTopic ? "New topic" : `Reply in ${started.label}`}
        </Typography>
        <IconButton onClick={() => leave()} aria-label="Close and keep the draft" title="Close and keep the draft" sx={{ minWidth: 44, minHeight: 44 }}>
          <CloseIcon />
        </IconButton>
      </Box>
      <ErrorBoundary fallback={<ErrorState title="The editor could not be opened" />}>
        <Suspense fallback={<ListSkeleton rows={1} />}>
          <NewMessage
            compact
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

interface ComposerBarProps {
  /** The reply the big button starts; null while there is nothing to reply to. */
  reply: ComposePlan | null;
  /** Who the mail would go to is not certain yet. */
  waiting: boolean;
  onReply: () => void;
  onNewTopic: () => void;
}

export function ComposerBar({ reply, waiting, onReply, onNewTopic }: ComposerBarProps) {
  return (
    <Box
      sx={theme => ({
        display: "flex",
        alignItems: "center",
        gap: 1,
        flexShrink: 0,
        px: 1.5,
        pt: 1,
        pb: "calc(env(safe-area-inset-bottom, 0px) + 8px)",
        borderTop: `1px solid ${theme.palette.divider}`,
        backgroundColor: headerFill(theme),
      })}
    >
      <Button
        onClick={onReply}
        disabled={waiting || !reply}
        variant="contained"
        startIcon={<ReplyOutlinedIcon />}
        sx={{ flex: 1, minWidth: 0, minHeight: 44, borderRadius: 999, px: 2, textTransform: "none", justifyContent: "flex-start", fontWeight: 600 }}
      >
        <Box component="span" sx={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {waiting || !reply ? "Reply" : `Reply in ${reply.label}`}
        </Box>
      </Button>
      <Button
        onClick={onNewTopic}
        disabled={waiting}
        variant="outlined"
        startIcon={<AddCommentOutlinedIcon />}
        sx={{ flexShrink: 0, minHeight: 44, borderRadius: 999, px: 2, textTransform: "none", fontWeight: 600 }}
      >
        New topic
      </Button>
    </Box>
  );
}
