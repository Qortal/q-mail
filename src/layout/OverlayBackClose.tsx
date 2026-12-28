/**
 * Back (GO's hardware button, the browser's Back) closes a full-screen dialog
 * or a sheet on a phone, instead of the pane underneath it: Back in an
 * attachment preview used to close the composer, and its files with it.
 *
 * Like usePhoneBackClose, it works through the router and never touches
 * `window.history` (shared by every Hub tab: docs/QORTAL.md → pitfall 8):
 * opening pushes an entry for the same path carrying this overlay's id;
 * Back pops it and the overlay closes; closing from the UI replaces the
 * entry with one without the id. Pane entries (`qmailSubPane`) are kept, so
 * the pane under the overlay stays open. Overlays can lie on top of each
 * other: each entry carries the id of the top one, and an overlay closed from
 * the UI hands the entry back to the one below. One that stays open after Back
 * (it asks first, or can't be closed while it works) gets a new entry, so the
 * next Back doesn't reach the pane either. Renders nothing, and does nothing
 * outside a router (tests, previews).
 */
import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import {
  UNSAFE_NavigationContext,
  useInRouterContext,
  useLocation,
  useNavigate,
  useNavigationType,
  type Location,
} from 'react-router-dom';
import { registerBackLayer, type SwipeDirection } from './backStack';

export const OVERLAY_STATE_KEY = 'qmailOverlay';

const stateObject = (state: unknown): Record<string, unknown> =>
  state && typeof state === 'object' ? (state as Record<string, unknown>) : {};

/** The open overlays, each with the one it lies on. */
const openOverlays = new Map<string, string | null>();

/** The open overlay an entry belongs to. A closed one may have left its id on an older entry. */
export const openOverlayOf = (state: unknown): string | null => {
  const id = stateObject(state)[OVERLAY_STATE_KEY];
  return typeof id === 'string' && openOverlays.has(id) ? id : null;
};

/** Takes a closed overlay out of the stack; returns the one below it. */
const closeOverlay = (id: string): string | null => {
  const below = openOverlays.get(id) ?? null;
  openOverlays.delete(id);
  for (const [other, lowerOne] of openOverlays) if (lowerOne === id) openOverlays.set(other, below);
  return below;
};

/** The entry's state without our id: with that of the overlay below, if there is one. */
const handedBack = (state: unknown, below: string | null): Record<string, unknown> | null => {
  const rest = { ...stateObject(state) };
  if (below) rest[OVERLAY_STATE_KEY] = below;
  else delete rest[OVERLAY_STATE_KEY];
  return Object.keys(rest).length ? rest : null;
};

/**
 * Whether the entry the router is really on carries this overlay's id. Under
 * Settings the mail page renders at its background location (App.tsx), so
 * useLocation() there is the entry Settings was opened from, not Settings:
 * the router's history (`navigator.location`) knows the real one, so closing
 * the mailboxes drawer as Settings opens no longer replaces Settings with
 * the inbox.
 */
const realEntryIsOurs = (seen: Location, real: Location | undefined, id: string): boolean =>
  stateObject((real ?? seen).state)[OVERLAY_STATE_KEY] === id;

export interface OverlayBackCloseProps {
  open: boolean;
  onClose: () => void;
  /** Only where the overlay covers the screen (phones); elsewhere Back keeps its meaning. */
  enabled?: boolean;
  /** The swipe that closes it (SwipeBack): right unless it slides in from the left. */
  swipeDirection?: SwipeDirection;
}

export function OverlayBackClose(props: OverlayBackCloseProps) {
  return useInRouterContext() ? <OverlayBackCloseInRouter {...props} /> : null;
}

function OverlayBackCloseInRouter({ open, onClose, enabled = true, swipeDirection = 'right' }: OverlayBackCloseProps) {
  const id = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  // The router's history: its location is the real entry, also under Settings.
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const realLocation = useCallback(() => (navigator as { location?: Location }).location, [navigator]);
  const seenRef = useRef(location);
  const onCloseRef = useRef(onClose);
  const locationRef = useRef(location);
  const pushed = useRef(false);
  const [backs, setBacks] = useState(0);
  // Set once our own entry has been seen as the current location. Until
  // then a POP is not Back: an overlay that mounts open pushes its entry in
  // the same pass in which it still sees the previous one (often the app's
  // first, a POP), and took that for Back, closing at once.
  const sawOwnEntry = useRef(false);
  useEffect(() => {
    onCloseRef.current = onClose;
    locationRef.current = location;
  });

  const active = open && enabled;

  // A swipe closes it as its own close button would.
  useEffect(() => {
    if (!active) return;
    return registerBackLayer(() => onCloseRef.current(), { overlay: true, direction: swipeDirection });
  }, [active, swipeDirection]);

  // Open: an entry of our own. Closed from the UI: take our id off again.
  useEffect(() => {
    const current = locationRef.current;
    const path = current.pathname + current.search + current.hash;
    if (active && !pushed.current) {
      pushed.current = true;
      sawOwnEntry.current = false;
      openOverlays.set(id, openOverlayOf((realLocation() ?? current).state));
      navigate(path, { state: { ...stateObject(current.state), [OVERLAY_STATE_KEY]: id } });
    } else if (!active && pushed.current) {
      pushed.current = false;
      sawOwnEntry.current = false;
      const below = closeOverlay(id);
      if (realEntryIsOurs(current, realLocation(), id)) {
        navigate(path, { replace: true, state: handedBack((realLocation() ?? current).state, below) });
      }
    }
  }, [active, backs, id, navigate, realLocation]);

  // Gone while open (the pane under it closed): leave no id behind.
  useEffect(
    () => () => {
      if (!pushed.current) return;
      pushed.current = false;
      const current = locationRef.current;
      const below = closeOverlay(id);
      if (realEntryIsOurs(current, realLocation(), id)) {
        navigate(current.pathname + current.search + current.hash, { replace: true, state: handedBack((realLocation() ?? current).state, below) });
      }
    },
    [id, navigate, realLocation]
  );

  // Back popped our entry: close.
  useEffect(() => {
    const previous = seenRef.current;
    seenRef.current = location;
    if (!pushed.current) return;
    // Under App's <Routes location> the type is always POP; the router's
    // history knows the last real one. An overlay opened on top of this one
    // pushes its own entry: that is not Back.
    const isBack = ((navigator as { action?: string }).action ?? navigationType) === 'POP';
    if (stateObject(location.state)[OVERLAY_STATE_KEY] === id) {
      const wasOnOwnEntry = sawOwnEntry.current && previous.key !== location.key && stateObject(previous.state)[OVERLAY_STATE_KEY] === id;
      sawOwnEntry.current = true;
      // From the entry an overlay on top left behind, to our first one.
      if (isBack && wasOnOwnEntry) onCloseRef.current();
      return;
    }
    if (!sawOwnEntry.current || !isBack) return;
    pushed.current = false;
    sawOwnEntry.current = false;
    closeOverlay(id);
    onCloseRef.current();
    setBacks((count) => count + 1);
  }, [location, navigationType, navigator, id]);

  return null;
}
