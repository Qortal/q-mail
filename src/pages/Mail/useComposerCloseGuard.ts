/**
 * Asks before the composer closes with text that no draft keeps (no
 * recipient yet, or a new group thread). Everything else closes at once.
 *
 * On phones Back has already popped the composer's router entry when it
 * reports here (usePhoneBackClose). A dialog opened then would sit on the
 * wrong entry, and after "Keep editing" Back would leave the page. So the
 * composer first gets a new `backKey`, which pushes its entry again, and the
 * question opens once that entry is the current one.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useLocation } from "react-router-dom";
import { subPaneOf } from "../../layout/usePhoneBackClose";

/** What the composer offers whoever closes it (NewMessage's `closeGuardRef`). */
export interface ComposerCloseGuard {
  /** Saves the draft if the text can have one; true when closing would still lose text. */
  wouldLoseText: () => boolean;
  /** Nothing was written, attached or changed: it can be started over. */
  isUntouched: () => boolean;
  /** Asks "Discard this message?"; true once the user agreed. */
  confirmDiscard: () => Promise<boolean>;
}

export function useComposerCloseGuard(): {
  closeGuardRef: RefObject<ComposerCloseGuard | null>;
  /** The composer's `activeKey` for usePhoneBackClose. */
  backKey: string;
  /** Runs `close`, after asking when text would be lost. */
  closeComposer: (close: () => void) => void;
  /** The same for Back and the swipe on phones. */
  closeComposerOnBack: (close: () => void) => void;
} {
  const location = useLocation();
  const closeGuardRef = useRef<ComposerCloseGuard | null>(null);
  const [backCount, setBackCount] = useState(0);
  const backKey = backCount ? `compose:${backCount}` : "compose";
  const closeAfterBackRef = useRef<(() => void) | null>(null);

  const askThenClose = useCallback((close: () => void) => {
    void closeGuardRef.current?.confirmDiscard().then(confirmed => {
      if (confirmed) close();
    });
  }, []);

  const closeComposer = useCallback(
    (close: () => void) => {
      if (closeGuardRef.current?.wouldLoseText()) askThenClose(close);
      else close();
    },
    [askThenClose]
  );

  const closeComposerOnBack = useCallback((close: () => void) => {
    if (!closeGuardRef.current?.wouldLoseText()) {
      close();
      return;
    }
    closeAfterBackRef.current = close;
    setBackCount(count => count + 1);
  }, []);

  useEffect(() => {
    const close = closeAfterBackRef.current;
    if (!close || subPaneOf(location.state) !== backKey) return;
    closeAfterBackRef.current = null;
    askThenClose(close);
  }, [askThenClose, backKey, location]);

  return { closeGuardRef, backKey, closeComposer, closeComposerOnBack };
}
