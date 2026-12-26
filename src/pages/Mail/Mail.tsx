import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../state/store";


import {
  Box,
  Button,
  Typography,
} from "@mui/material";
import { useFetchMail } from "../../hooks/useFetchMail";
import { clearMessages } from "../../state/features/mailSlice";
import { setUserAvatarHash } from "../../state/features/globalSlice";
import { setNotification } from "../../state/features/notificationsSlice";

import { useModal } from "../../components/common/useModal";
import useConfirmationModal from "../../hooks/useConfirmModal";
import { OpenMail } from "./OpenMail";
import { MAIL_SERVICE_TYPE, THREAD_SERVICE_TYPE } from "../../constants/mail";
import { executeEvent } from "../../utils/events";
import { GroupedMailboxList } from "./GroupedMailboxList";
import { MailboxSearchBar } from "./MailboxSearchBar";
import { useMailboxSearch } from "./useMailboxSearch";
import {
  objectToBase64,
} from "../../utils/toBase64";
import { readAutoApplyQdnState } from "../../utils/qdnStatePreference";
import { formatFullTimestamp } from "../../utils/time";
import type { LeftSidebarItem } from "@qortal/qapp-lib/left-sidebar/core";
import { MailShell, PaneScroll } from "../../layout/MailShell";
import { Rail } from "../../layout/Rail";
import { BottomNav } from "../../layout/BottomNav";
import { ComposeFab } from "../../layout/ComposeFab";
import { useLandscapeFrame } from "../../utils/hubFrame";
import { PaneHeader } from "../../layout/PaneHeader";
import { NameText } from "../../components/common/NameText";
import { LoadingBanner, NoticeBanner } from "../../layout/states";
import { useLayoutMode } from "../../layout/useLayoutMode";
import { useAppViewport } from "../../layout/useAppViewport";
import { SETTINGS_PATH } from "../Settings/settingsPath";
import packageJson from "../../../package.json";
import InboxOutlinedIcon from "@mui/icons-material/InboxOutlined";
import SendOutlinedIcon from "@mui/icons-material/SendOutlined";
import ForumOutlinedIcon from "@mui/icons-material/ForumOutlined";
import AlternateEmailOutlinedIcon from "@mui/icons-material/AlternateEmailOutlined";
import MenuIcon from "@mui/icons-material/Menu";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import { IconButton } from "@mui/material";
import {
  applyPublishedArchived,
  applyPublishedReadState,
  archiveIds,
  markRead,
  markUnread,
  unarchiveIds,
} from "../../state/features/mailSlice";
import {
  haveSameArchivedIds,
  isArchivedId,
  type ArchivedMap,
} from "../../utils/archiveState";
import {
  MAIL_STATE_DOCUMENT_IDENTIFIER,
  MAIL_STATE_DOCUMENT_SERVICE,
  mergeAliasReplyLinks,
  mergeWatchedAliases,
  buildPublishedMailStateDocument,
  isLocalEntryPublished,
  mergePublishedStateEntries,
  mergeRemoteStateIntoPublishBase,
  type ParsedPublishedState,
  type PublishBaseInput,
  type QMailPublishedSettings,
  type QMailPublishedStateEntry,
  noteReplyLinkChange,
  type RemovedAliases,
} from "../../utils/mailStateDocument";
import {
  PublishedStateReadError,
  decodePublishedStateDocument,
  fetchPublishedStateDocument,
  publishedStateLoadFailureMessage,
  publishedStateVersion,
  readPublishedMailStateFromQdn,
  replacePublishedStateMessage,
} from "../../utils/publishedMailStateRemote";
import { applyPublishedFooter, readMailFooter } from "../../utils/mailFooter";
import { usePolling } from "../../hooks/usePolling";
import { invalidateSearches, searchResources } from "../../utils/qdnSearch";
import {
  fetchInboxMessagesForOwnedName,
  fetchRecentInboxMessagesForOwnedName,
  fetchRecentInboxMessagesForSavedAlias,
  groupIdsWithThreads,
  hasInboxMailActivityForOwnedName,
  hasAliasFormInboxMail,
  mapWithConcurrency,
  ownedNamesWithAddressMail,
  ownedNamesWithRecentMail,
  ownedNamesWithSentMail,
  mergeNewRows,
  withoutDeletedRows,
} from "../../utils/mailInbox";
import {
  useAppShell,
  type PublishedAppearance,
} from "../../app-shell/AppShellContext";
import { useHubTheme } from "../../hub-theme";
import { countUnreadMessages, getMailMessageId, hasThreadHistory, readIdsFromState } from "../../utils/readState";
import { draftScopeOf, type StoredComposeDraft } from "./composeDrafts";
import { invalidateThreadSearches } from "./threadData";
import { useThreadUnreadCounts } from "./threadUnread";
import { useConversationView } from "../../utils/conversationViewPreference";
import type { LeaveComposer, OpenConversation } from "./conversations";
import { useShowGroupThreads } from "../../utils/threadsPreference";
import { setInboxNameHidden, useInboxNamesPreference, visibleInboxNames } from "../../utils/inboxNamesPreference";
import { useGroupAvatarUrls } from "./useGroupAvatarUrls";
import { PUBLISH_STATE_TITLE, PublishStateMessage } from "../../components/common/PublishStateMessage";
import { getAvatarUrl } from "../../utils/avatarCache";
import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import {
  sentIndexKey,
  aliasIndexKey,
  getMailIndex,
  useMailIndex,
  useMailIndexVersion,
} from "./mailIndexStore";
import { ensureAliasIndex, ensureSentIndex } from "./mailIndexes";
import { SearchResultsList } from "./SearchResultsList";
import {
  BODY_SEARCH_STEP,
  idleSearchStatus,
  type MailboxSearchStatus,
} from "./useMailboxSearch";
import {
  mailboxRefOf,
  tagForMailbox,
  type MailSearchScope,
  type MailboxRef,
} from "./mailSearch";
import { getSentRecipientDisplayLabel, isSameMail } from "./mailIdentifier";
import { lazyNamed, preloadOnIdle } from "../../components/common/lazyNamed";
import { ListSkeleton } from "../../layout/states";
import { ReaderErrorBoundary } from "./ReaderErrorBoundary";
import { TOUR_STATUS_DISMISSED, TOUR_STATUS_STORAGE_KEY } from "./tourStatus";
import { useKeyboardShortcuts, type ShortcutAction } from "../../hooks/useKeyboardShortcuts";
import { subPaneOf, usePhoneBackClose } from "../../layout/usePhoneBackClose";
import { useComposerCloseGuard } from "./useComposerCloseGuard";
import { errorMessage, isHubDecline } from "../../utils/hubErrors";
import {
  ALIAS_SCAN_MAX_PAGES,
  ALIAS_SCAN_SEARCH_TTL_MS,
  aliasScanSearchParams,
  aliasScanStatusText,
  inspectAliasScanCandidate,
  readAliasScanCheckpointFromStorage,
  readAliasScanRetryFromStorage,
  readAliasScanSeenFromStorage,
  runAliasScanPass,
  writeAliasScanCheckpointToStorage,
  writeAliasScanRetryToStorage,
  writeAliasScanSeenToStorage,
  type AliasScanCheckpoint,
  type AliasScanRetry,
} from "./aliasScan";
import {
  decisionOf,
  loadPublishedStateDocument,
  publishedStatePlan,
  publishedStateSearchParams,
  type PublishedStateDecision,
} from "./publishedStateLoad";
import { useShortcutsAvailable } from "../../hooks/useKeyboardShortcuts";
import { createOpenMessage, readingViewFor } from "./messageOpener";

// Lazy boundaries (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/apps/Q-Mail%2B.md → Bundle §5): the composer (Quill,
// react-dropzone), the reader (dompurify), threads, aliases, sent, drafts and
// the tour each load on first use. The composer and reader chunks are warmed
// on idle after first paint (see the effect in Mail), so Compose and opening
// a message still feel instant.
const loadNewMessage = () => import("./NewMessage");
const loadShowMessageV2 = () => import("./ShowMessageV2");
const NewMessage = lazyNamed(loadNewMessage, "NewMessage");
const ShowMessageV2 = lazyNamed(loadShowMessageV2, "ShowMessageV2");
const SentMail = lazyNamed(() => import("./SentMail"), "SentMail");
const AliasMail = lazyNamed(() => import("./AliasMail"), "AliasMail");
const AliasesPage = lazyNamed(() => import("./AliasesPage"), "AliasesPage");
const ThreadsMailbox = lazyNamed(() => import("./ThreadsMailbox"), "ThreadsMailbox");
const Thread = lazyNamed(() => import("./Thread"), "Thread");
const DraftsMailbox = lazyNamed(() => import("./DraftsMailbox"), "DraftsMailbox");
const MailTour = lazyNamed(() => import("./MailTour"), "MailTour");
// The conversation view (beta): fetched only once somebody turns it on.
const loadConversations = () => import("./conversations");
const ConversationList = lazyNamed(loadConversations, "ConversationList");
const ConversationFeed = lazyNamed(loadConversations, "ConversationFeed");
const ConversationSync = lazyNamed(loadConversations, "ConversationSync");
const recordSentInConversations = (request: any) => {
  void loadConversations()
    .then(conversations => conversations.recordSentMail(request))
    .catch(() => undefined);
};
const ShortcutsHelpDialog = lazyNamed(
  () => import("../../components/common/ShortcutsHelpDialog"),
  "ShortcutsHelpDialog"
);

type MailboxSidebarItemId =
  | "inbox"
  | "archived"
  | "aliases"
  | "sent"
  | "drafts"
  | "threads"
  | "compose"
  | "alias-compose";
type ComposeReturnView = "inbox" | "threads";
type SelectedAliasScope = "inbox" | "aliases" | "sent" | null;
type ComposeMode = "standard" | "alias";

const INBOX_INSTANCE_ITEM_PREFIX = "inbox-instance:";
const ALIASES_INSTANCE_ITEM_PREFIX = "aliases-instance:";
const SENT_INSTANCE_ITEM_PREFIX = "sent-instance:";
const THREAD_GROUP_ITEM_PREFIX = "threads-group:";
/** Shortcuts left out of the "?" list while group threads are hidden. */
const HIDDEN_WITHOUT_THREADS: ShortcutAction[] = ["goThreads"];
const ALIAS_COMPOSE_ITEM_ID = "alias-compose";
const PUBLISH_STATE_ITEM_ID = "publish-mail-state";
const ARCHIVED_ITEM_ID = "archived";

const encodeSidebarInstanceName = (name: string): string => {
  return encodeURIComponent(name);
};

const decodeSidebarInstanceName = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const createInboxInstanceItemId = (name: string): string => {
  return `${INBOX_INSTANCE_ITEM_PREFIX}${encodeSidebarInstanceName(name)}`;
};

const createSentInstanceItemId = (name: string): string => {
  return `${SENT_INSTANCE_ITEM_PREFIX}${encodeSidebarInstanceName(name)}`;
};

const createAliasesInstanceItemId = (name: string): string => {
  return `${ALIASES_INSTANCE_ITEM_PREFIX}${encodeSidebarInstanceName(name)}`;
};

const createThreadGroupItemId = (groupId: string | number): string => {
  return `${THREAD_GROUP_ITEM_PREFIX}${encodeSidebarInstanceName(
    String(groupId)
  )}`;
};

const parseSidebarInstanceNameFromItemId = (
  itemId: string,
  prefix: string
): string | null => {
  if (!itemId.startsWith(prefix)) return null;
  const encodedName = itemId.slice(prefix.length);
  if (!encodedName) return null;
  const decoded = decodeSidebarInstanceName(encodedName).trim();
  return decoded || null;
};

const parseSidebarGroupIdFromItemId = (itemId: string): string | null => {
  return parseSidebarInstanceNameFromItemId(itemId, THREAD_GROUP_ITEM_PREFIX);
};

const getWatchedAliasStorageKey = (address: string): string => {
  return `qmail_watched_aliases_${address}`;
};

const readWatchedAliasesFromStorage = (address: string): string[] => {
  try {
    const raw = localStorage.getItem(getWatchedAliasStorageKey(address));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deduped = new Map<string, string>();
    parsed.forEach(value => {
      const alias = typeof value === "string" ? value.trim() : "";
      if (!alias) return;
      const normalizedAlias = alias.toLowerCase();
      if (deduped.has(normalizedAlias)) return;
      deduped.set(normalizedAlias, alias);
    });
    return Array.from(deduped.values());
  } catch {
    return [];
  }
};

const writeWatchedAliasesToStorage = (
  address: string,
  aliases: string[]
): void => {
  try {
    localStorage.setItem(
      getWatchedAliasStorageKey(address),
      JSON.stringify(aliases)
    );
  } catch {
    // Ignore storage failures.
  }
};

const getAliasReplyLinksStorageKey = (address: string): string => {
  return `qmail_alias_reply_links_${address}`;
};

const readAliasReplyLinksFromStorage = (
  address: string
): Record<string, string> => {
  try {
    const raw = localStorage.getItem(getAliasReplyLinksStorageKey(address));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const normalizedLinks: Record<string, string> = {};
    Object.entries(parsed).forEach(([aliasName, replyAlias]) => {
      const normalizedAliasName =
        typeof aliasName === "string" ? aliasName.trim().toLowerCase() : "";
      const normalizedReplyAlias =
        typeof replyAlias === "string" ? replyAlias.trim() : "";
      if (!normalizedAliasName || !normalizedReplyAlias) return;
      normalizedLinks[normalizedAliasName] = normalizedReplyAlias;
    });
    return normalizedLinks;
  } catch {
    return {};
  }
};

const writeAliasReplyLinksToStorage = (
  address: string,
  replyLinks: Record<string, string>
): void => {
  try {
    localStorage.setItem(
      getAliasReplyLinksStorageKey(address),
      JSON.stringify(replyLinks)
    );
  } catch {
    // Ignore storage failures.
  }
};

const sortOwnedNamesForDisplay = (
  names: string[],
  primaryName?: string | null
): string[] => {
  const normalizedPrimary = (primaryName || "").trim().toLowerCase();
  return [...names].sort((a, b) => {
    const aNormalized = a.toLowerCase();
    const bNormalized = b.toLowerCase();
    if (
      aNormalized === normalizedPrimary &&
      bNormalized !== normalizedPrimary
    ) {
      return -1;
    }
    if (
      bNormalized === normalizedPrimary &&
      aNormalized !== normalizedPrimary
    ) {
      return 1;
    }
    return a.localeCompare(b, undefined, { sensitivity: "base" });
  });
};

/** Unread numbers for badges and the page title (archived mail is excluded). */
export interface UnreadCounts {
  /** The combined inbox: every owned name. */
  inbox: number;
  /** Per owned name (keys as in `inboxNames`). */
  byName: Record<string, number>;
  /** Per watched alias, counted over the latest 20 messages the alias probe returns. */
  byAlias: Record<string, number>;
  /** Sum over watched aliases. */
  aliases: number;
  /** inbox + aliases. */
  total: number;
}

const EMPTY_UNREAD_COUNTS: UnreadCounts = {
  inbox: 0,
  byName: {},
  byAlias: {},
  aliases: 0,
  total: 0,
};

const formatUnreadBadge = (count: number | undefined): string | undefined => {
  return count && count > 0 ? String(count) : undefined;
};

interface BuildSidebarItemsInput {
  inboxNames: string[];
  aliasesNames: string[];
  aliasReplyLinks: Record<string, string>;
  sentNames: string[];
  threadGroups: Array<{ id: string | number; name: string }>;
  isThreadsSectionExpanded: boolean;
  /** Settings → Mail → Show group threads (default on); off leaves the Threads section out. */
  showThreads?: boolean;
  selectedAliasInboxName?: string | null;
  primaryName?: string | null;
  canPublishState?: boolean;
  isPublishingState?: boolean;
  hasPendingStateChanges?: boolean;
  unreadCounts?: UnreadCounts;
  /** Unread threads per group id, for the threads-group items. */
  threadUnreadByGroup?: Record<string, number>;
}

const getMessageIdentifier = (message: any): string => {
  const value = message?.id ?? message?.identifier;
  if (value === undefined || value === null) return "";
  return String(value);
};

export const buildSidebarItems = ({
  inboxNames,
  aliasesNames,
  aliasReplyLinks,
  sentNames,
  threadGroups,
  isThreadsSectionExpanded,
  showThreads = true,
  selectedAliasInboxName,
  primaryName,
  canPublishState,
  isPublishingState,
  hasPendingStateChanges,
  unreadCounts = EMPTY_UNREAD_COUNTS,
  threadUnreadByGroup,
}: BuildSidebarItemsInput): LeftSidebarItem[] => {
  const items: LeftSidebarItem[] = [{ id: "compose", label: "Compose" }];
  const normalizedSelectedAliasInboxName = (
    selectedAliasInboxName || ""
  ).trim();
  if (normalizedSelectedAliasInboxName) {
    items.push({
      id: ALIAS_COMPOSE_ITEM_ID,
      label: "Alias Compose",
      secondaryLabel: normalizedSelectedAliasInboxName,
    });
  }

  items.push({
    id: "inbox",
    label: "Inbox",
    badgeText: formatUnreadBadge(unreadCounts.inbox),
  });

  sortOwnedNamesForDisplay(inboxNames, primaryName).forEach(name => {
    items.push({
      id: createInboxInstanceItemId(name),
      label: name,
      badgeText: formatUnreadBadge(unreadCounts.byName[name]),
    });
  });
  items.push({ id: ARCHIVED_ITEM_ID, label: "Archived" });

  items.push({
    id: "aliases",
    label: "Aliases",
    badgeText: formatUnreadBadge(unreadCounts.aliases),
  });
  sortOwnedNamesForDisplay(aliasesNames, primaryName).forEach(name => {
    const normalizedAliasName = name.trim().toLowerCase();
    const linkedReplyAlias = aliasReplyLinks[normalizedAliasName] || "";
    items.push({
      id: createAliasesInstanceItemId(name),
      label: name,
      secondaryLabel: linkedReplyAlias || undefined,
      badgeText: formatUnreadBadge(unreadCounts.byAlias[name]),
    });
  });

  items.push({ id: "sent", label: "Sent" });
  sortOwnedNamesForDisplay(sentNames, primaryName).forEach(name => {
    items.push({
      id: createSentInstanceItemId(name),
      label: name,
    });
  });
  items.push({ id: "drafts", label: "Drafts" });

  if (showThreads) {
    items.push({
      id: "threads",
      label: "Q-Mail Threads",
      badgeText: isThreadsSectionExpanded ? "-" : "+",
    });
    [...threadGroups]
      .sort((a, b) => {
        return String(a.name).localeCompare(String(b.name), undefined, {
          sensitivity: "base",
        });
      })
      .forEach(group => {
        const unreadThreads = threadUnreadByGroup?.[String(group.id)] || 0;
        items.push({
          id: createThreadGroupItemId(group.id),
          label: group.name,
          hidden: !isThreadsSectionExpanded,
          badgeText: unreadThreads > 0 ? formatUnreadBadge(unreadThreads) : undefined,
        });
      });
  }
  if (canPublishState) {
    items.push({
      id: PUBLISH_STATE_ITEM_ID,
      label: isPublishingState ? "Publishing State..." : "Publish Q-Mail State",
      disabled: Boolean(isPublishingState),
      badgeText: hasPendingStateChanges ? "!" : undefined,
    });
  }
  return items;
};


interface MailProps {
  isFromTo: boolean;
  /** True while Settings covers the (still mounted) mail page. */
  isHidden?: boolean;
}

export const Mail = ({ isFromTo, isHidden = false }: MailProps) => {
  const { name: composeRouteName } = useParams();
  const { isShow, onOk, show } = useModal();
  const { user } = useSelector((state: RootState) => state.auth);
  // Settings → Mail → Show group threads: off, nothing about threads is shown or fetched.
  const showGroupThreads = useShowGroupThreads(user?.address);
  // Settings → Mail → Conversation view (beta): off, none of its code loads.
  const conversationViewOn = useConversationView(user?.address);
  const { registerMailSync, state: appShellState } = useAppShell();
  const { uiTheme } = useHubTheme();
  const textSize = appShellState.settings.textSize;
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [message, setMessage] = useState<any>(null);
  const [replyTo, setReplyTo] = useState<any>(null);
  const [forwardInfo, setForwardInfo] = useState<any>(null);
  const [currentThread, setCurrentThread] = useState<any>(null);
  const [watchedAliases, setWatchedAliases] = useState<string[]>([]);
  const [watchedAliasesWithMessages, setWatchedAliasesWithMessages] = useState<
    string[]
  >([]);
  const [watchedAliasRecentMessages, setWatchedAliasRecentMessages] = useState<
    Record<string, any[]>
  >({});
  const [isLoadingWatchedAliasActivity, setIsLoadingWatchedAliasActivity] =
    useState(false);
  const [isAliasScanRunning, setIsAliasScanRunning] = useState(false);
  const [aliasScanPhase, setAliasScanPhase] = useState<
    "idle" | "collecting" | "scanning"
  >("idle");
  const [aliasScanScannedCount, setAliasScanScannedCount] = useState(0);
  const [aliasScanTotalCount, setAliasScanTotalCount] = useState(0);
  const [aliasScanDiscoveredCount, setAliasScanDiscoveredCount] = useState(0);
  const [aliasScanStatusMessage, setAliasScanStatusMessage] = useState("");
  const [aliasScanCheckpointTimestamp, setAliasScanCheckpointTimestamp] =
    useState(0);
  const [isAliasScanCancelRequested, setIsAliasScanCancelRequested] =
    useState(false);
  const aliasScanCancelRequestedRef = useRef(false);
  // N9: the capped scan's counters for this run and whether the whole index has been walked.
  const [aliasScanPaging, setAliasScanPaging] = useState({
    resourcesWalked: 0,
    candidatesChecked: 0,
    maxPages: ALIAS_SCAN_MAX_PAGES,
    complete: false,
    stoppedAtCap: false,
    notOnNode: 0,
  });
  const [ownedInboxNames, setOwnedInboxNames] = useState<string[]>([]);
  /** Raised by the poll to load the names whose first load failed. */
  const [inboxNamesRetry, setInboxNamesRetry] = useState(0);
  const [ownedSentNames, setOwnedSentNames] = useState<string[]>([]);
  const [run, setRun] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<string>("Recently active");
  const [selectedAlias, setSelectedAlias] = useState<string | null>(null);
  const [selectedAliasScope, setSelectedAliasScope] =
    useState<SelectedAliasScope>(null);
  const [selectedGroup, setSelectedGroup] = useState<any>(null);
  const privateGroups = useSelector(
    (state: RootState) => state.global.privateGroups
  );
  const [groupOptionsWithThreads, setGroupOptionsWithThreads] = useState<any[]>(
    []
  );
  const [isLoadingGroupInstances, setIsLoadingGroupInstances] = useState(false);
  const [mailInfo, setMailInfo] = useState<any>(null);
  // Each open request gets a number; a superseded one may not open or clear
  // anything when its opener finally settles.
  const openRequestRef = useRef(0);
  const cancelPendingOpenRef = useRef<() => void>(() => undefined);
  cancelPendingOpenRef.current = () => {
    openRequestRef.current += 1;
    if (isShow) onOk(undefined);
    setMailInfo(null);
  };
  const layoutMode = useLayoutMode();
  const isMobile = layoutMode === "phone";
  // One pane at a time: phones, and the medium layout in a landscape Hub
  // frame (703x201), the same rule as MailShell. The reading pane then needs
  // its own Back bar and hardware Back must close it.
  const landscapeFrame = useLandscapeFrame();
  const isOnePane = isMobile || (layoutMode === "medium" && landscapeFrame);
  const [railOpen, setRailOpen] = useState(false);
  const location = useLocation();
  useAppViewport();
  const [activeMailboxItem, setActiveMailboxItem] =
    useState<MailboxSidebarItemId>("inbox");
  const [composeMode, setComposeMode] = useState<ComposeMode>("standard");
  const [isThreadsSectionExpanded, setIsThreadsSectionExpanded] =
    useState(false);
  const [composePrefill, setComposePrefill] = useState<any>(null);
  const {
    closeGuardRef: composerCloseGuardRef,
    backKey: composerBackKey,
    closeComposer,
    closeComposerOnBack,
  } = useComposerCloseGuard();
  const [composeReturnView, setComposeReturnView] =
    useState<ComposeReturnView>("inbox");
  const [composeReturnGroupId, setComposeReturnGroupId] = useState<
    string | null
  >(null);
  const [composeRecipientAlias, setComposeRecipientAlias] = useState<
    string | null
  >(null);
  const [composeRequireReplyAlias, setComposeRequireReplyAlias] =
    useState(false);
  const [composeDefaultReplyAlias, setComposeDefaultReplyAlias] = useState("");
  const [isPublishingMailState, setIsPublishingMailState] = useState(false);
  const [publishedMailStateById, setPublishedMailStateById] = useState<
    Record<string, QMailPublishedStateEntry>
  >({});
  const [inboxSearchQuery, setInboxSearchQuery] = useState("");
  const [combinedAliasInboxMessages, setCombinedAliasInboxMessages] = useState<
    Record<string, any[]>
  >({});
  const [isLoadingCombinedAliasInbox, setIsLoadingCombinedAliasInbox] =
    useState(false);
  const [isLoadingQdnState, setIsLoadingQdnState] = useState(false);
  const [aliasReplyLinks, setAliasReplyLinks] = useState<
    Record<string, string>
  >({});
  const hasPromptedForPublishedMailStateRef = useRef<string | null>(null);
  // Per name, this session: what the user decided about its published state.
  const publishedStateDecisionsRef = useRef(new Map<string, PublishedStateDecision>());
  // When the state document this session last read or published was published
  // (0: there was none; null: not read yet, or not known). A publish fetches
  // and merges any newer document first.
  const publishedStateVersionRef = useRef<number | null>(null);
  // The settings in that document, to tell what was changed on this device.
  const publishedSettingsRef = useRef<QMailPublishedSettings | null>(null);
  // Per address, this session: the aliases and reply links removed here. Another
  // device's older copy must not bring them back once the removal is published.
  const removedAliasesRef = useRef(new Map<string, RemovedAliases>());
  // The name and address those belong to: a publish or load can outlast them.
  const mailStateOwnerRef = useRef("");
  // Why the published state did not load on sign-in (null: it loaded, the
  // user said "Not now", or there was none). Shown in a banner, not hidden.
  const [stateLoadFailure, setStateLoadFailure] = useState<
    "fetch" | "decrypt" | null
  >(null);
  // Bumped by each load and each sign-in or name switch: a load that ends
  // after a newer one started, or after the name changed, applies nothing.
  const stateLoadRunRef = useRef(0);
  const markMessagesAsReadRef = useRef<
    ((messages: any[]) => void | Promise<void>) | null
  >(null);
  const userAvatarHash = useSelector(
    (state: RootState) => state.global.userAvatarHash
  );
  const memberGroupOptions = useMemo(() => {
    return Object.keys(privateGroups)
      .map(key => {
        return {
          ...privateGroups[key],
          name: privateGroups[key].groupName,
          id: key,
        };
      })
      .filter(group => {
        const groupName =
          typeof group?.name === "string" ? group.name.trim() : "";
        return Boolean(group?.id) && Boolean(groupName);
      })
      .sort((a, b) => {
        return String(a.name).localeCompare(String(b.name), undefined, {
          sensitivity: "base",
        });
      });
  }, [privateGroups]);
  const hashMapMailMessages = useSelector(
    (state: RootState) => state.mail.hashMapMailMessages
  );
  // Secondary-name rows whose body turned out to be the delete marker: the
  // primary inbox drops them through removeMessages when a message is opened;
  // these lists are filtered against the hash map instead.
  const visibleCombinedAliasInboxMessages = useMemo(() => {
    let next: typeof combinedAliasInboxMessages | null = null;
    Object.entries(combinedAliasInboxMessages).forEach(([name, rows]) => {
      const visible = withoutDeletedRows(rows, hashMapMailMessages);
      if (visible === rows) return;
      if (!next) next = { ...combinedAliasInboxMessages };
      next[name] = visible;
    });
    return next || combinedAliasInboxMessages;
  }, [combinedAliasInboxMessages, hashMapMailMessages]);

  const mailMessages = useSelector(
    (state: RootState) => state.mail.mailMessages
  );
  const readState = useSelector((state: RootState) => state.mail.readState);
  const archived = useSelector((state: RootState) => state.mail.archived);
  const unarchived = useSelector((state: RootState) => state.mail.unarchived);
  // Appearance from the last loaded or published document (never auto-applied).
  const [publishedAppearance, setPublishedAppearance] =
    useState<PublishedAppearance | null>(null);
  const [publishedArchivedById, setPublishedArchivedById] =
    useState<ArchivedMap>({});
  const { Modal: PublishStateConfirmModal, showModal: confirmPublishState } = useConfirmationModal({
    title: PUBLISH_STATE_TITLE,
    message: <PublishStateMessage name={user?.name} />,
    confirmLabel: "Publish",
  });
  // Why the published state could not be read before a publish (null: it could).
  const [stateReadFailure, setStateReadFailure] = useState<
    "fetch" | "decrypt" | null
  >(null);
  const {
    Modal: ReplacePublishedStateModal,
    showModal: confirmReplacePublishedState,
  } = useConfirmationModal({
    title: "Replace your published Q-Mail state?",
    message: replacePublishedStateMessage(stateReadFailure),
    confirmLabel: "Replace it",
    cancelLabel: "Cancel",
    destructive: true,
  });
  const { Modal: LoadPublishedStateModal, showModal: showLoadPublishedStateModal } =
    useConfirmationModal({
      title: "Load published QDN state?",
      message:
        "Q-Mail found a published mailbox state for this account. Keep fetching it in the background and apply it when the download finishes? To load it without asking, turn on Settings → Sync → \"Always fetch and apply published mail state\".",
      confirmLabel: "Load state",
      cancelLabel: "Not now",
    });

  const ownedNameCandidates = useMemo(() => {
    const accountNames = user?.names;
    const namesFromAccount = Array.isArray(accountNames)
      ? accountNames
          .map((item: any) =>
            typeof item?.name === "string" ? item.name.trim() : ""
          )
          .filter(Boolean)
      : [];

    const mergedNames = [user?.name || "", ...namesFromAccount].filter(Boolean);
    const dedupedMap = new Map<string, string>();
    mergedNames.forEach(name => {
      const normalized = name.toLowerCase();
      if (!dedupedMap.has(normalized)) {
        dedupedMap.set(normalized, name);
      }
    });

    return Array.from(dedupedMap.values());
  }, [user?.name, user?.names]);
  const hasAuthenticatedIdentity = Boolean(user?.name && user?.address);
  const watchedAliasOwnerAddress =
    typeof user?.address === "string" ? user.address.trim() : "";
  /** The address `watchedAliases` belongs to, for a scan that outlives a sign-in. */
  const watchedAliasOwnerAddressRef = useRef("");
  const normalizedUserName = (user?.name || "").toLowerCase();
  const normalizedSelectedAlias = (selectedAlias || "").toLowerCase();
  const watchedAliasSet = useMemo(() => {
    return new Set(watchedAliases.map(name => name.toLowerCase()));
  }, [watchedAliases]);
  const selectedAliasIsPrimaryName =
    Boolean(selectedAlias) && normalizedSelectedAlias === normalizedUserName;
  const isAliasesViewActive = activeMailboxItem === "aliases";
  const isSentViewActive = activeMailboxItem === "sent";
  const isInboxViewActive = activeMailboxItem === "inbox";
  const isArchivedViewActive = activeMailboxItem === "archived";
  const selectedInboxInstanceName =
    isInboxViewActive && selectedAliasScope === "inbox" ? selectedAlias : null;
  const selectedAliasInboxName =
    selectedAliasScope === "aliases" && !selectedAliasIsPrimaryName
      ? selectedAlias
      : null;
  const activeAliasInboxName = isAliasesViewActive
    ? selectedAliasInboxName
    : null;
  const selectedSentInstanceName =
    isSentViewActive && selectedAliasScope === "sent" ? selectedAlias : null;
  // Names hidden by hand, or with nothing left in their inbox when that is on
  // (Settings → Mail); their mail stays in the combined Inbox.
  const inboxNamesPreference = useInboxNamesPreference(user?.address);
  const inboxSidebarNames = useMemo(() => {
    // Only another name's own inbox, once loaded, can be known to be empty.
    const isEmpty = (name: string) => {
      if (name.toLowerCase() === normalizedUserName) return false;
      const rows = visibleCombinedAliasInboxMessages[name];
      return Array.isArray(rows) && !rows.some(row => !Object.prototype.hasOwnProperty.call(archived, getMailMessageId(row)));
    };
    return visibleInboxNames(
      sortOwnedNamesForDisplay([...ownedInboxNames], user?.name),
      inboxNamesPreference,
      isEmpty,
      selectedInboxInstanceName
    );
  }, [archived, inboxNamesPreference, normalizedUserName, ownedInboxNames, selectedInboxInstanceName, user?.name, visibleCombinedAliasInboxMessages]);
  const aliasSidebarNames = useMemo(() => {
    return [...watchedAliases].sort((a, b) => {
      return a.localeCompare(b, undefined, { sensitivity: "base" });
    });
  }, [watchedAliases]);
  const combinedAliasInboxNames = useMemo(() => {
    return ownedInboxNames.filter(
      name => name.toLowerCase() !== normalizedUserName
    );
  }, [normalizedUserName, ownedInboxNames]);
  const ownedNamesWithMail = useMemo(() => {
    const deduped = new Map<string, string>();
    [...ownedInboxNames, ...ownedSentNames, ...watchedAliases].forEach(name => {
      const normalized = name.trim().toLowerCase();
      if (!normalized || deduped.has(normalized)) return;
      deduped.set(normalized, name);
    });
    return Array.from(deduped.values());
  }, [ownedInboxNames, ownedSentNames, watchedAliases]);
  const avatarUrlByNameLowercase = useMemo(() => {
    const map = new Map<string, string>();
    if (!userAvatarHash) return map;
    Object.entries(userAvatarHash).forEach(([name, url]) => {
      const normalizedName =
        typeof name === "string" ? name.trim().toLowerCase() : "";
      const normalizedUrl = typeof url === "string" ? url.trim() : "";
      if (!normalizedName || !normalizedUrl || map.has(normalizedName)) return;
      map.set(normalizedName, normalizedUrl);
    });
    return map;
  }, [userAvatarHash]);
  const groupOptionsById = useMemo(() => {
    const map = new Map<string, any>();
    groupOptionsWithThreads.forEach(group => {
      const key = String(group?.id || "").trim();
      if (!key || map.has(key)) return;
      map.set(key, group);
    });
    return map;
  }, [groupOptionsWithThreads]);
  const combinedInboxMessages = useMemo(() => {
    const mergedMessages = new Map<string, any>();
    const appendMessages = (messages: any[]) => {
      messages.forEach(message => {
        const identifier = message?.id || message?.identifier;
        if (!identifier) return;
        const existingMessage = mergedMessages.get(identifier);
        if (!existingMessage) {
          mergedMessages.set(identifier, message);
          return;
        }
        if (
          Number(message?.createdAt || 0) >
          Number(existingMessage?.createdAt || 0)
        ) {
          mergedMessages.set(identifier, message);
        }
      });
    };

    appendMessages(mailMessages);
    Object.values(visibleCombinedAliasInboxMessages).forEach(messages => {
      appendMessages(messages);
    });

    return Array.from(mergedMessages.values()).sort((a, b) => {
      return Number(b?.createdAt || 0) - Number(a?.createdAt || 0);
    });
  }, [visibleCombinedAliasInboxMessages, mailMessages]);
  const unreadCounts = useMemo<UnreadCounts>(() => {
    if (!hasAuthenticatedIdentity) return EMPTY_UNREAD_COUNTS;
    const byName: Record<string, number> = {};
    ownedInboxNames.forEach(name => {
      const messages =
        name.toLowerCase() === normalizedUserName
          ? mailMessages
          : visibleCombinedAliasInboxMessages[name] || [];
      byName[name] = countUnreadMessages(messages, readState, archived);
    });
    const byAlias: Record<string, number> = {};
    let aliases = 0;
    Object.entries(watchedAliasRecentMessages).forEach(([alias, messages]) => {
      const count = countUnreadMessages(messages, readState, archived);
      byAlias[alias] = count;
      aliases += count;
    });
    const inbox = countUnreadMessages(combinedInboxMessages, readState, archived);
    return { inbox, byName, byAlias, aliases, total: inbox + aliases };
  }, [
    archived,
    visibleCombinedAliasInboxMessages,
    combinedInboxMessages,
    hasAuthenticatedIdentity,
    mailMessages,
    normalizedUserName,
    ownedInboxNames,
    readState,
    watchedAliasRecentMessages,
  ]);

  useEffect(() => {
    const total = unreadCounts.total;
    document.title = total > 0 ? `(${total}) Q-Mail` : "Q-Mail";
  }, [unreadCounts.total]);
  const composePriorityRecipientNames = useMemo(() => {
    const deduped = new Map<string, string>();
    const addName = (value: any) => {
      const candidate = typeof value === "string" ? value.trim() : "";
      const normalized = candidate.toLowerCase();
      if (!candidate || deduped.has(normalized)) return;
      deduped.set(normalized, candidate);
    };

    const appendMessages = (messages: any[]) => {
      messages.forEach(message => {
        addName(message?.user);
        addName(message?.recipient);
        addName(message?.to);
      });
    };

    appendMessages(mailMessages);
    Object.values(combinedAliasInboxMessages).forEach(messages => {
      appendMessages(messages);
    });
    Object.values(hashMapMailMessages).forEach(message => {
      addName((message as any)?.user);
      addName((message as any)?.recipient);
      addName((message as any)?.to);
    });

    return Array.from(deduped.values()).sort((a, b) => {
      return a.localeCompare(b, undefined, { sensitivity: "base" });
    });
  }, [combinedAliasInboxMessages, hashMapMailMessages, mailMessages]);
  const archivedMessages = useMemo(() => {
    return combinedInboxMessages.filter(message => {
      return isArchivedId(archived, getMessageIdentifier(message));
    });
  }, [archived, combinedInboxMessages]);
  const inboxMessagesForList = useMemo(() => {
    const withoutArchived = (messages: any[]) => {
      return messages.filter(message => {
        return !isArchivedId(archived, getMessageIdentifier(message));
      });
    };
    if (!selectedInboxInstanceName) {
      return withoutArchived(combinedInboxMessages);
    }
    if (selectedInboxInstanceName.toLowerCase() === normalizedUserName) {
      return withoutArchived(mailMessages);
    }
    return withoutArchived(
      visibleCombinedAliasInboxMessages[selectedInboxInstanceName] ?? []
    );
  }, [
    archived,
    visibleCombinedAliasInboxMessages,
    combinedInboxMessages,
    mailMessages,
    normalizedUserName,
    selectedInboxInstanceName,
  ]);
  // Archived alias mail lives in AliasMail's rows (fed back through
  // watchedAliasRecentMessages), not in the combined inbox.
  const archivedForList = useMemo(() => {
    const seen = new Set(archivedMessages.map(getMessageIdentifier));
    const extra: any[] = [];
    Object.values(watchedAliasRecentMessages).forEach(rows => {
      rows.forEach(row => {
        const id = getMessageIdentifier(row);
        if (!id || seen.has(id) || !isArchivedId(archived, id)) return;
        seen.add(id);
        extra.push(row);
      });
    });
    if (!extra.length) return archivedMessages;
    return [...archivedMessages, ...extra].sort((a, b) => {
      return Number(b?.createdAt || 0) - Number(a?.createdAt || 0);
    });
  }, [archived, archivedMessages, watchedAliasRecentMessages]);
  const handleAliasMessagesLoaded = useCallback((alias: string, rows: any[]) => {
    setWatchedAliasRecentMessages(previous => {
      return previous[alias] === rows ? previous : { ...previous, [alias]: rows };
    });
  }, []);

  // ---- search (N8): one box, "This mailbox" or "All mail" -----------------
  const [searchScope, setSearchScope] = useState<MailSearchScope>("mailbox");
  const [bodySearchLimit, setBodySearchLimit] = useState(0);
  const [mailboxSearchStatus, setMailboxSearchStatus] =
    useState<MailboxSearchStatus | null>(null);
  const [isLoadingAllMail, setIsLoadingAllMail] = useState(false);
  const isMailboxSearchView =
    isInboxViewActive ||
    isArchivedViewActive ||
    isSentViewActive ||
    (isAliasesViewActive && Boolean(activeAliasInboxName));
  const hasSearchQuery = inboxSearchQuery.trim().length > 0;
  const isAllMailSearch =
    hasAuthenticatedIdentity &&
    isMailboxSearchView &&
    searchScope === "all" &&
    hasSearchQuery;
  // Body decrypts are opt-in per query and per view.
  useEffect(() => {
    setBodySearchLimit(0);
  }, [inboxSearchQuery, activeMailboxItem, searchScope, selectedAlias]);
  useEffect(() => {
    setMailboxSearchStatus(null);
  }, [activeMailboxItem, selectedAlias]);

  const { results: inboxSearchResults, status: inboxSearchStatus } =
    useMailboxSearch({
      messages: isArchivedViewActive
        ? archivedForList
        : inboxMessagesForList || [],
      query: inboxSearchQuery,
      mailboxType: "inbox",
      username: user?.name,
      hashMapMailMessages,
      enabled:
        hasAuthenticatedIdentity &&
        (isInboxViewActive || isArchivedViewActive) &&
        !isAllMailSearch,
      bodyLimit: bodySearchLimit,
    });

  // The names "All mail" searches the sent mail of (the Sent view's "all names").
  const allMailSentNames = useMemo(
    () => (ownedSentNames.length ? ownedSentNames : user?.name ? [user.name] : []),
    [ownedSentNames, user?.name]
  );
  const sentIndexForSearch = useMailIndex(sentIndexKey(allMailSentNames));
  const mailIndexVersion = useMailIndexVersion();
  const allMailRows = useMemo(() => {
    if (!isAllMailSearch) return [];
    void mailIndexVersion;
    const rows: any[] = [];
    const seen = new Set<string>();
    const push = (message: any, ref: MailboxRef) => {
      const id = getMessageIdentifier(message);
      const key = `${ref.kind}:${ref.alias || ""}:${id}`;
      if (!id || seen.has(key)) return;
      seen.add(key);
      rows.push(tagForMailbox(message, ref));
    };
    combinedInboxMessages.forEach(message => {
      push(message, {
        kind: isArchivedId(archived, getMessageIdentifier(message))
          ? "archived"
          : "inbox",
      });
    });
    (sentIndexForSearch || []).forEach(message => push(message, { kind: "sent" }));
    watchedAliases.forEach(alias => {
      const loaded =
        getMailIndex(aliasIndexKey(alias)) ||
        watchedAliasRecentMessages[alias] ||
        [];
      loaded.forEach(message => push(message, { kind: "alias", alias }));
    });
    return rows;
  }, [
    archived,
    combinedInboxMessages,
    isAllMailSearch,
    mailIndexVersion,
    sentIndexForSearch,
    watchedAliasRecentMessages,
    watchedAliases,
  ]);

  const { results: allMailResults, status: allMailStatus } = useMailboxSearch({
    messages: allMailRows,
    query: inboxSearchQuery,
    username: user?.name,
    hashMapMailMessages,
    enabled: isAllMailSearch,
    bodyLimit: bodySearchLimit,
  });

  // "All mail" needs the sent index and the alias inboxes; load each once.
  useEffect(() => {
    if (!isAllMailSearch || !user?.address) return;
    let cancelled = false;
    setIsLoadingAllMail(true);
    const address = user.address;
    Promise.all([
      ensureSentIndex(allMailSentNames),
      ...watchedAliases.map(alias => ensureAliasIndex(alias, address)),
    ])
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setIsLoadingAllMail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [allMailSentNames, isAllMailSearch, user?.address, watchedAliases]);

  const activeSearchStatus: MailboxSearchStatus = isAllMailSearch
    ? allMailStatus
    : isInboxViewActive || isArchivedViewActive
      ? inboxSearchStatus
      : mailboxSearchStatus || idleSearchStatus(0);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { getAllMailMessages, checkNewMessages } = useFetchMail();
  // The inbox index load error, surfaced by the list as an ErrorState with Retry.
  const [inboxLoadError, setInboxLoadError] = useState<string | null>(null);
  const getMessages = React.useCallback(
    async (isOnMount?: boolean) => {
      if (!user?.name || !user?.address) return;
      try {
        if (isOnMount) {
          setIsLoading(true);
        }
        setInboxLoadError(null);
        await getAllMailMessages(user.name, user.address);
      } catch (error: any) {
        setInboxLoadError(
          typeof error?.message === "string" && error.message
            ? error.message
            : "Couldn't reach the node."
        );
      } finally {
        setIsLoading(false);
      }
    },
    [getAllMailMessages, user]
  );

  const combinedAliasInboxMessagesRef = useRef(combinedAliasInboxMessages);
  useEffect(() => {
    combinedAliasInboxMessagesRef.current = combinedAliasInboxMessages;
  }, [combinedAliasInboxMessages]);

  // New-mail poll for the combined inbox: the primary name through
  // checkNewMessages, every other owned name with mail through the limit-20
  // owned-name queries. Pauses while hidden and backs off while nothing is new.
  usePolling(
    async () => {
      if (!user?.name || !user?.address) return;
      const address = user.address;
      const namesToPoll = combinedAliasInboxNames.filter(name => {
        return Boolean(combinedAliasInboxMessagesRef.current[name]);
      });
      // Names without mail so far: their first mail adds them to the inbox.
      const listedNames = new Set(
        [user.name, ...ownedInboxNames].map(name => name.toLowerCase())
      );
      const namesWithoutMail = ownedNameCandidates.filter(
        name => !listedNames.has(name.toLowerCase())
      );
      // A name whose index failed to load is tried again.
      if (
        fetchedInboxNamesRef.current.address === address &&
        combinedAliasInboxNames.some(name => !fetchedInboxNamesRef.current.names.has(name))
      ) {
        setInboxNamesRetry(count => count + 1);
      }
      const [primaryNewCount, namesWithFirstMail, ...secondaryResults] = await Promise.all([
        checkNewMessages(user.name, address),
        ownedNamesWithRecentMail(namesWithoutMail, address),
        ...namesToPoll.map(async name => {
          const rows = await fetchRecentInboxMessagesForOwnedName(
            name,
            address,
            combinedAliasInboxMessagesRef.current[name]
          );
          return { name, rows };
        }),
      ]);
      let foundNew = Boolean(primaryNewCount);
      if (namesWithFirstMail.length && fetchedInboxNamesRef.current.address === address) {
        foundNew = true;
        setOwnedInboxNames(current => {
          const added = namesWithFirstMail.filter(name => !current.includes(name));
          return added.length ? sortOwnedNamesForDisplay([...current, ...added], user.name) : current;
        });
      }
      if (secondaryResults.length) {
        const previous = combinedAliasInboxMessagesRef.current;
        secondaryResults.forEach(({ name, rows }) => {
          const known = previous[name];
          if (known && mergeNewRows(known, rows) !== known) {
            foundNew = true;
          }
        });
        setCombinedAliasInboxMessages(current => {
          let next = current;
          secondaryResults.forEach(({ name, rows }) => {
            const known = current[name];
            if (!known) return;
            const merged = mergeNewRows(known, rows);
            if (merged === known) return;
            if (next === current) next = { ...current };
            next[name] = merged;
          });
          return next;
        });
      }
      return foundNew;
    },
    {
      intervalMs: 30000,
      // While nothing is new the poll slows down to every 2 minutes (it was
      // 5, and a test mail took up to 5 minutes to show): new mail still
      // shows within 2 minutes, at one search per name with mail per tick.
      maxIntervalMs: 120000,
      enabled: hasAuthenticatedIdentity,
    }
  );

  // Any row opens at once, also while another message is shown or still
  // opening: the newer open supersedes the older one (messageOpener.ts).
  const openMessage = createOpenMessage({
    cached: identifier => hashMapMailMessages[identifier],
    cancelPending: () => cancelPendingOpenRef.current(),
    requestRef: openRequestRef,
    setMessage,
    setIsOpen,
    setMailInfo,
    show,
    markRead: rows => void markMessagesAsReadRef.current?.(rows),
    autoMarkReadByDefault:
      activeMailboxItem === "inbox" || activeMailboxItem === "aliases",
  });

  // Reply all: the composer also addresses everyone in the original's
  // additive `to`/`cc` fields (as separate Bcc-style copies).
  const [composeReplyAll, setComposeReplyAll] = useState(false);

  const openReplyComposerFromMessage = useCallback(
    (messagePayload: any, options?: { replyAll?: boolean }) => {
      const linkedReplyAlias = activeAliasInboxName
        ? aliasReplyLinks[activeAliasInboxName.toLowerCase()] || ""
        : "";
      setForwardInfo(null);
      setComposeReplyAll(Boolean(options?.replyAll));
      setReplyTo(messagePayload);
      setComposePrefill(null);
      setComposeReturnView("inbox");
      setComposeReturnGroupId(null);
      setComposeRecipientAlias(activeAliasInboxName);
      setComposeRequireReplyAlias(Boolean(activeAliasInboxName));
      setComposeDefaultReplyAlias(linkedReplyAlias);
      setComposeMode(activeAliasInboxName ? "alias" : "standard");
      setIsOpen(false);
      setMessage(null);
      setActiveMailboxItem("compose");
    },
    [activeAliasInboxName, aliasReplyLinks]
  );

  const openForwardComposerFromMessage = useCallback(
    (forwardPayload: any) => {
      setReplyTo(null);
      setComposeReplyAll(false);
      // The reader may send ready-made HTML (string) or the message itself;
      // the composer builds the Fwd: subject, the header and the re-attached
      // files from the open message.
      const forwardedMessage =
        forwardPayload && typeof forwardPayload === "object" && forwardPayload.id
          ? forwardPayload
          : message;
      setForwardInfo({
        html: typeof forwardPayload === "string" ? forwardPayload : "",
        message: forwardedMessage,
        to: activeAliasInboxName
          ? `${activeAliasInboxName} (alias inbox)`
          : user?.name || "",
      });
      setComposePrefill(null);
      setComposeReturnView("inbox");
      setComposeReturnGroupId(null);
      setComposeRecipientAlias(activeAliasInboxName);
      setComposeRequireReplyAlias(false);
      setComposeDefaultReplyAlias("");
      setComposeMode("standard");
      setIsOpen(false);
      setMessage(null);
      setActiveMailboxItem("compose");
    },
    [activeAliasInboxName, message, user?.name]
  );

  const handleRequestComposeThread = useCallback(
    (groupInfo: any) => {
      const groupId = String(groupInfo?.id || "").trim();
      const groupName =
        typeof groupInfo?.name === "string" ? groupInfo.name.trim() : "";
      if (!groupId || !groupName) return;

      const ownedNameLookup = new Set(
        ownedNameCandidates.map(name => name.trim().toLowerCase())
      );
      const normalizedSelectedAlias = (selectedAlias || "")
        .trim()
        .toLowerCase();
      const preferredFromName =
        normalizedSelectedAlias && ownedNameLookup.has(normalizedSelectedAlias)
          ? selectedAlias
          : user?.name || ownedNameCandidates[0] || "";

      setReplyTo(null);
      setComposeReplyAll(false);
      setForwardInfo(null);
      setCurrentThread(null);
      setSelectedGroup(groupInfo);
      setIsOpen(false);
      setMessage(null);

      setComposePrefill({
        draftId: Date.now(),
        fromName: preferredFromName,
        toValue: groupName,
        toType: "group",
        groupId,
      });
      setComposeReturnView("threads");
      setComposeReturnGroupId(groupId);
      setComposeRecipientAlias(null);
      setComposeRequireReplyAlias(false);
      setComposeDefaultReplyAlias("");
      setComposeMode("standard");
      setActiveMailboxItem("compose");
    },
    [ownedNameCandidates, selectedAlias, user?.name]
  );

  // Open a stored draft from the Drafts mailbox: a mail draft goes to the
  // composer (as a reply when the replied-to message is still in memory); a
  // thread-post draft opens its thread, where NewThread restores it.
  const draftOpenRef = useRef(0);
  const activeMailboxItemRef = useRef(activeMailboxItem);
  activeMailboxItemRef.current = activeMailboxItem;
  const handleOpenDraft = useCallback(
    async (draftKey: string, draft: StoredComposeDraft) => {
      setIsOpen(false);
      setMessage(null);

      if (draft.kind === "thread") {
        const groupInfo = draft.groupId
          ? groupOptionsById.get(String(draft.groupId))
          : undefined;
        if (!groupInfo) {
          dispatch(
            setNotification({
              msg: "This draft belongs to a group you are no longer in",
              alertType: "info",
            })
          );
          return;
        }
        setReplyTo(null);
        setForwardInfo(null);
        setComposeReplyAll(false);
        setComposePrefill(null);
        setSelectedAlias(null);
        setSelectedAliasScope(null);
        setSelectedGroup(groupInfo);
        setCurrentThread(
          draft.threadId
            ? {
                threadId: draft.threadId,
                identifier: draft.threadId,
                name: draft.fromName,
                threadOwner: draft.fromName,
                service: THREAD_SERVICE_TYPE,
                threadData: {
                  title: draft.threadTitle || "",
                  groupId: String(draft.groupId),
                  name: draft.fromName,
                },
              }
            : null
        );
        setIsThreadsSectionExpanded(true);
        setActiveMailboxItem("threads");
        return;
      }

      const opened: any = draft.replyTo?.id
        ? hashMapMailMessages[draft.replyTo.id]
        : null;
      let answered: any = null;
      draftOpenRef.current += 1;
      if (conversationViewOn && draft.replyTo && !opened) {
        // Answered in a conversation: that message was never opened by itself.
        const request = draftOpenRef.current;
        const reference = { name: draft.replyTo.user, identifier: draft.replyTo.id, service: MAIL_SERVICE_TYPE };
        const found = await Promise.race([
          import("./earlierMessages")
            .then(({ loadEarlierMessage }) => loadEarlierMessage(reference, { ownNames: ownedNameCandidates, retries: 0, waitForDownload: false }))
            .catch(() => null),
          new Promise<null>(resolve => window.setTimeout(() => resolve(null), 5000)),
        ]);
        if (request !== draftOpenRef.current || activeMailboxItemRef.current !== "drafts") return;
        answered = found?.status === "loaded" ? found.message : null;
      }
      const repliedTo: any = opened || answered;
      const replyMessage =
        repliedTo && repliedTo.isValid && !repliedTo.unableToDecrypt
          ? repliedTo
          : null;
      setForwardInfo(null);
      setReplyTo(replyMessage);
      setComposeReplyAll(Boolean(replyMessage && draft.replyAll));
      setComposePrefill({
        draftId: Date.now(),
        fromName: draft.fromName,
        toValue: draft.toName,
        toType: "name",
        draftKey,
        draftScope: draftScopeOf(draftKey),
      });
      setComposeReturnView("inbox");
      setComposeReturnGroupId(null);
      setComposeRecipientAlias(null);
      setComposeRequireReplyAlias(false);
      setComposeDefaultReplyAlias("");
      setComposeMode("standard");
      setActiveMailboxItem("compose");
    },
    [conversationViewOn, dispatch, groupOptionsById, hashMapMailMessages, ownedNameCandidates]
  );

  const firstMount = useRef(false);
  const prevName = useRef<string>(undefined);
  useEffect(() => {
    if (!user?.name) {
      setInboxSearchQuery("");
    }
  }, [user?.name]);

  useEffect(() => {
    if (!user?.name) return;
    if (!firstMount.current || prevName.current !== user.name) {
      dispatch(clearMessages());
      setInboxSearchQuery("");
      getMessages(true);
      firstMount.current = true;
    }
    prevName.current = user.name;
    // Keyed on the signed-in name on purpose (the guard above compares names);
    // dispatch and getMessages are deliberately left out of the dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.name]);

  useEffect(() => {
    if (!isFromTo || !composeRouteName || !hasAuthenticatedIdentity) {
      return;
    }

    setReplyTo(null);
    setForwardInfo(null);
    setSelectedAlias(null);
    setSelectedAliasScope(null);
    setSelectedGroup(null);
    setCurrentThread(null);
    setMessage(null);
    setIsOpen(false);
    setComposePrefill(null);
    setComposeReturnView("inbox");
    setComposeReturnGroupId(null);
    setComposeRecipientAlias(null);
    setComposeRequireReplyAlias(false);
    setComposeDefaultReplyAlias("");
    setComposeMode("standard");
    setActiveMailboxItem("compose");
  }, [composeRouteName, hasAuthenticatedIdentity, isFromTo]);

  useEffect(() => {
    const savedTourStatus = localStorage.getItem(TOUR_STATUS_STORAGE_KEY);
    if (!savedTourStatus) {
      setRun(true);
    }
  }, []);

  useEffect(() => {
    watchedAliasOwnerAddressRef.current = watchedAliasOwnerAddress;
    if (!watchedAliasOwnerAddress) {
      setWatchedAliases([]);
      setAliasReplyLinks({});
      return;
    }
    const storedAliases = readWatchedAliasesFromStorage(
      watchedAliasOwnerAddress
    );
    setWatchedAliases(storedAliases);
    setAliasReplyLinks(
      readAliasReplyLinksFromStorage(watchedAliasOwnerAddress)
    );
  }, [watchedAliasOwnerAddress]);

  useEffect(() => {
    if (!watchedAliasOwnerAddress) return;
    writeWatchedAliasesToStorage(watchedAliasOwnerAddress, watchedAliases);
  }, [watchedAliasOwnerAddress, watchedAliases]);

  useEffect(() => {
    if (!watchedAliasOwnerAddress) return;
    writeAliasReplyLinksToStorage(watchedAliasOwnerAddress, aliasReplyLinks);
  }, [aliasReplyLinks, watchedAliasOwnerAddress]);

  useEffect(() => {
    if (!watchedAliasOwnerAddress) {
      setAliasScanCheckpointTimestamp(0);
      setIsAliasScanCancelRequested(false);
      aliasScanCancelRequestedRef.current = false;
      return;
    }
    const checkpoint = readAliasScanCheckpointFromStorage(
      watchedAliasOwnerAddress
    );
    setAliasScanCheckpointTimestamp(checkpoint?.lastProcessedTimestamp || 0);
    setAliasScanPaging(previous => ({
      ...previous,
      complete: Boolean(checkpoint?.complete),
      stoppedAtCap: false,
      notOnNode: readAliasScanRetryFromStorage(watchedAliasOwnerAddress).length,
    }));
    setIsAliasScanCancelRequested(false);
    aliasScanCancelRequestedRef.current = false;
  }, [watchedAliasOwnerAddress]);

  useEffect(() => {
    if (!hasAuthenticatedIdentity || watchedAliases.length === 0) {
      setWatchedAliasesWithMessages([]);
      setWatchedAliasRecentMessages({});
      setIsLoadingWatchedAliasActivity(false);
      return;
    }

    let cancelled = false;
    const populateWatchedAliasesWithMessages = async () => {
      setIsLoadingWatchedAliasActivity(true);
      try {
        const results = await Promise.all(
          watchedAliases.map(async aliasName => {
            const messages = await fetchRecentInboxMessagesForSavedAlias(
              aliasName
            );
            return {
              aliasName,
              messages,
            };
          })
        );

        if (cancelled) return;
        const aliasesWithMessages = results
          .filter(result => result.messages.length > 0)
          .map(result => result.aliasName);
        setWatchedAliasesWithMessages(aliasesWithMessages);
        setWatchedAliasRecentMessages(previous =>
          results.reduce<Record<string, any[]>>((accumulator, result) => {
            // AliasMail hands back everything it loaded; keep that over the probe's 20.
            const known = previous[result.aliasName];
            accumulator[result.aliasName] =
              known && known.length > result.messages.length ? known : result.messages;
            return accumulator;
          }, {})
        );
      } finally {
        if (!cancelled) {
          setIsLoadingWatchedAliasActivity(false);
        }
      }
    };

    void populateWatchedAliasesWithMessages();
    return () => {
      cancelled = true;
    };
  }, [hasAuthenticatedIdentity, watchedAliases]);

  useEffect(() => {
    let canceled = false;
    const populateOwnedNamesWithMail = async () => {
      if (!user?.address || !ownedNameCandidates.length) {
        setOwnedInboxNames([]);
        setOwnedSentNames([]);
        return;
      }

      const inboxNamesWithMail: string[] = [];
      const sentNamesWithMail: string[] = [];
      const address = user.address;

      // One paged search for every name's by-address inbox mail and one per
      // kind for sent mail (mailInbox.ts), instead of up to four searches per
      // name: on an 88-name account about 175 searches instead of about 350.
      // Names with no by-address mail still get the alias-form probe, a few
      // at a time; if the merged inbox search failed, each name gets the full
      // probe as before.
      // The sent probe runs alongside: the inbox names don't wait for it.
      const sentMailPromise = ownedNamesWithSentMail(ownedNameCandidates);
      const addressMail = await ownedNamesWithAddressMail(ownedNameCandidates, address);
      if (canceled) return;
      const hasInboxMail = await mapWithConcurrency(
        ownedNameCandidates,
        4,
        async accountName => {
          if (addressMail.found.has(accountName.trim().toLowerCase())) return true;
          if (!addressMail.settled) {
            return hasInboxMailActivityForOwnedName(accountName, address, {
              isPrimary: accountName === user.name,
            });
          }
          return hasAliasFormInboxMail(accountName, address);
        },
        // Signed out or switched account meanwhile: no more probes.
        () => canceled
      );
      const sentMail = await sentMailPromise;
      if (canceled) return;
      ownedNameCandidates.forEach((accountName, index) => {
        if (hasInboxMail[index]) inboxNamesWithMail.push(accountName);
        if (sentMail.has(accountName.trim().toLowerCase())) sentNamesWithMail.push(accountName);
      });
      const sortedInboxNames = sortOwnedNamesForDisplay(
        inboxNamesWithMail,
        user?.name
      );
      const sortedSentNames = sortOwnedNamesForDisplay(
        sentNamesWithMail,
        user?.name
      );
      setOwnedInboxNames(sortedInboxNames);
      setOwnedSentNames(sortedSentNames);
    };

    void populateOwnedNamesWithMail();
    return () => {
      canceled = true;
    };
  }, [ownedNameCandidates, user?.address, user?.name]);

  useEffect(() => {
    if (!hasAuthenticatedIdentity || !ownedNamesWithMail.length) {
      return;
    }

    let cancelled = false;
    const fetchOwnedNameAvatars = async () => {
      for (const name of ownedNamesWithMail) {
        if (cancelled) return;
        if (avatarUrlByNameLowercase.has(name.toLowerCase())) {
          continue;
        }
        try {
          // One GET_QDN_RESOURCE_URL per name per session; misses are remembered.
          const avatarUrl = await getAvatarUrl(name);

          if (cancelled) return;
          if (typeof avatarUrl !== "string" || !avatarUrl.trim()) {
            continue;
          }

          dispatch(
            setUserAvatarHash({
              name,
              url: avatarUrl,
            })
          );
        } catch {
          // Keep sidebar responsive even if an avatar is missing/unavailable.
        }
      }
    };

    void fetchOwnedNameAvatars();
    return () => {
      cancelled = true;
    };
  }, [
    avatarUrlByNameLowercase,
    dispatch,
    hasAuthenticatedIdentity,
    ownedNamesWithMail,
  ]);

  useEffect(() => {
    if (!selectedAlias) return;
    const selectedAliasExists = [
      ...ownedInboxNames,
      ...ownedSentNames,
      ...watchedAliases,
    ].some(
      aliasName => aliasName.toLowerCase() === selectedAlias.toLowerCase()
    );

    if (!selectedAliasExists) {
      setSelectedAlias(null);
      setSelectedAliasScope(null);
    }
  }, [ownedInboxNames, ownedSentNames, selectedAlias, watchedAliases]);

  useEffect(() => {
    if (!watchedAliases.length) {
      setAliasReplyLinks({});
      return;
    }
    const validAliasNames = new Set(
      watchedAliases.map(aliasName => aliasName.trim().toLowerCase())
    );
    setAliasReplyLinks(previous => {
      let didChange = false;
      const nextLinks = Object.entries(previous).reduce<Record<string, string>>(
        (accumulator, [aliasName, replyAlias]) => {
          if (!validAliasNames.has(aliasName)) {
            didChange = true;
            return accumulator;
          }
          accumulator[aliasName] = replyAlias;
          return accumulator;
        },
        {}
      );
      return didChange ? nextLinks : previous;
    });
  }, [watchedAliases]);

  useEffect(() => {
    if (!hasAuthenticatedIdentity || !showGroupThreads || !memberGroupOptions.length) {
      setGroupOptionsWithThreads([]);
      setIsLoadingGroupInstances(false);
      return;
    }

    let cancelled = false;
    const filterGroupsWithThreads = async () => {
      setIsLoadingGroupInstances(true);
      try {
        // One search for every thread header instead of one per group; if it
        // could not settle, the groups it has not found are probed one by one.
        const withThreads = await groupIdsWithThreads(memberGroupOptions.map(group => group.id));
        if (cancelled) return;
        setGroupOptionsWithThreads(memberGroupOptions.filter(group => withThreads.has(String(group.id).trim())));
      } finally {
        if (!cancelled) {
          setIsLoadingGroupInstances(false);
        }
      }
    };

    void filterGroupsWithThreads();
    return () => {
      cancelled = true;
    };
  }, [hasAuthenticatedIdentity, memberGroupOptions, showGroupThreads]);

  useEffect(() => {
    if (!selectedGroup || isLoadingGroupInstances) return;
    const selectedGroupId = String(selectedGroup?.id || "");
    if (!selectedGroupId) {
      setSelectedGroup(null);
      return;
    }

    const selectedGroupStillVisible = groupOptionsWithThreads.some(group => {
      return String(group?.id || "") === selectedGroupId;
    });

    if (!selectedGroupStillVisible) {
      setSelectedGroup(null);
    }
  }, [groupOptionsWithThreads, isLoadingGroupInstances, selectedGroup]);

  const groupAvatarIds = useMemo(
    () => groupOptionsWithThreads.map(group => String(group?.id || "").trim()),
    [groupOptionsWithThreads]
  );
  const groupAvatarUrlById = useGroupAvatarUrls(groupAvatarIds, hasAuthenticatedIdentity);

  // Per-name inbox indexes are fetched once per session and address (Bugs #9);
  // the poll keeps them fresh and retries names whose fetch failed.
  const fetchedInboxNamesRef = useRef<{ address: string; names: Set<string> }>({
    address: "",
    names: new Set(),
  });
  const combinedInboxFetchesInFlightRef = useRef(0);

  useEffect(() => {
    const address = typeof user?.address === "string" ? user.address : "";
    if (fetchedInboxNamesRef.current.address === address) return;
    fetchedInboxNamesRef.current = { address, names: new Set() };
    setCombinedAliasInboxMessages({});
  }, [user?.address]);

  useEffect(() => {
    if (
      !hasAuthenticatedIdentity ||
      !user?.address ||
      !(isInboxViewActive || isArchivedViewActive)
    ) {
      return;
    }
    const address = user.address;
    const selectedSecondaryName =
      selectedInboxInstanceName &&
      selectedInboxInstanceName.toLowerCase() !== normalizedUserName
        ? selectedInboxInstanceName
        : null;
    const wantedNames = selectedSecondaryName
      ? [selectedSecondaryName]
      : combinedAliasInboxNames;
    const cache = fetchedInboxNamesRef.current;
    const namesToFetch = wantedNames.filter(name => {
      return cache.address === address && !cache.names.has(name);
    });
    if (!namesToFetch.length) return;

    // Results are merged even if this effect is cleaned up meanwhile: the names
    // are already marked as fetched, so dropping them would lose them.
    const fetchCombinedAliasInboxMessages = async () => {
      combinedInboxFetchesInFlightRef.current += 1;
      setIsLoadingCombinedAliasInbox(true);
      try {
        namesToFetch.forEach(name => cache.names.add(name));
        const results = await Promise.all(
          namesToFetch.map(async name => {
            try {
              const messages = await fetchInboxMessagesForOwnedName(
                name,
                address
              );
              return { name, messages };
            } catch {
              cache.names.delete(name);
              return null;
            }
          })
        );

        setCombinedAliasInboxMessages(previous => {
          const next = { ...previous };
          results.forEach(result => {
            if (!result) return;
            next[result.name] = result.messages;
          });
          return next;
        });
      } finally {
        combinedInboxFetchesInFlightRef.current -= 1;
        setIsLoadingCombinedAliasInbox(
          combinedInboxFetchesInFlightRef.current > 0
        );
      }
    };

    void fetchCombinedAliasInboxMessages();
  }, [
    combinedAliasInboxNames,
    hasAuthenticatedIdentity,
    inboxNamesRetry,
    isArchivedViewActive,
    isInboxViewActive,
    normalizedUserName,
    selectedInboxInstanceName,
    user?.address,
  ]);

  const handleTourDone = useCallback(() => {
    setRun(false);
    localStorage.setItem(TOUR_STATUS_STORAGE_KEY, TOUR_STATUS_DISMISSED);
  }, []);

  // Warm the composer and reader chunks once the browser is idle after first
  // paint, so Compose and opening a message do not wait on the network.
  useEffect(() => {
    const handle = preloadOnIdle([loadNewMessage, loadShowMessageV2]);
    return () => handle.cancel();
  }, []);

  const removedAliasesOf = useCallback((address: string): RemovedAliases => {
    let removed = removedAliasesRef.current.get(address);
    if (!removed) {
      removed = { aliases: new Set(), links: new Map() };
      removedAliasesRef.current.set(address, removed);
    }
    return removed;
  }, []);

  const addWatchedAliasByName = useCallback(
    (aliasName: string) => {
      const nextAlias = aliasName.trim();
      if (!nextAlias) return false;
      const normalizedAlias = nextAlias.toLowerCase();
      if (normalizedAlias === normalizedUserName) {
        return false;
      }
      if (watchedAliasSet.has(normalizedAlias)) {
        return false;
      }
      removedAliasesOf(watchedAliasOwnerAddress).aliases.delete(normalizedAlias);
      setWatchedAliases(previous => [...previous, nextAlias]);
      return true;
    },
    [
      normalizedUserName,
      removedAliasesOf,
      watchedAliasOwnerAddress,
      watchedAliasSet,
    ]
  );

  const removeWatchedAlias = useCallback((aliasName: string) => {
    const normalizedAlias = aliasName.trim().toLowerCase();
    if (!normalizedAlias) return;
    const removed = removedAliasesOf(watchedAliasOwnerAddress);
    removed.aliases.add(normalizedAlias);
    noteReplyLinkChange(removed, normalizedAlias, aliasReplyLinks[normalizedAlias]);
    setWatchedAliases(previous => {
      return previous.filter(
        name => name.trim().toLowerCase() !== normalizedAlias
      );
    });
    setAliasReplyLinks(previous => {
      if (!Object.prototype.hasOwnProperty.call(previous, normalizedAlias)) {
        return previous;
      }
      const nextLinks = { ...previous };
      delete nextLinks[normalizedAlias];
      return nextLinks;
    });
  }, [aliasReplyLinks, removedAliasesOf, watchedAliasOwnerAddress]);

  const setLinkedReplyAlias = useCallback(
    (aliasName: string, replyAlias: string) => {
      const normalizedAliasName = aliasName.trim().toLowerCase();
      const normalizedReplyAlias = replyAlias.trim();
      if (!normalizedAliasName || !normalizedReplyAlias) return false;
      if (normalizedAliasName === normalizedReplyAlias.toLowerCase()) {
        return false;
      }
      noteReplyLinkChange(
        removedAliasesOf(watchedAliasOwnerAddress),
        normalizedAliasName,
        aliasReplyLinks[normalizedAliasName],
        normalizedReplyAlias
      );
      setAliasReplyLinks(previous => ({
        ...previous,
        [normalizedAliasName]: normalizedReplyAlias,
      }));
      return true;
    },
    [aliasReplyLinks, removedAliasesOf, watchedAliasOwnerAddress]
  );

  const clearLinkedReplyAlias = useCallback((aliasName: string) => {
    const normalizedAliasName = aliasName.trim().toLowerCase();
    if (!normalizedAliasName) return;
    noteReplyLinkChange(
      removedAliasesOf(watchedAliasOwnerAddress),
      normalizedAliasName,
      aliasReplyLinks[normalizedAliasName]
    );
    setAliasReplyLinks(previous => {
      if (
        !Object.prototype.hasOwnProperty.call(previous, normalizedAliasName)
      ) {
        return previous;
      }
      const nextLinks = { ...previous };
      delete nextLinks[normalizedAliasName];
      return nextLinks;
    });
  }, [aliasReplyLinks, removedAliasesOf, watchedAliasOwnerAddress]);

  const persistAliasScanCheckpoint = useCallback(
    (ownerAddress: string, checkpoint: AliasScanCheckpoint, seen: string[], retry: AliasScanRetry[]) => {
      if (!ownerAddress) return;
      writeAliasScanCheckpointToStorage(ownerAddress, checkpoint);
      writeAliasScanSeenToStorage(ownerAddress, seen);
      writeAliasScanRetryToStorage(ownerAddress, retry);
      if (ownerAddress === watchedAliasOwnerAddress) {
        setAliasScanCheckpointTimestamp(checkpoint.lastProcessedTimestamp);
      }
    },
    [watchedAliasOwnerAddress]
  );

  /**
   * Adds aliases a scan found to the watched aliases of the address it ran
   * for. Storage first, because the scan marks their mail as checked right
   * after; the list on screen only while that address is still signed in.
   */
  const saveDiscoveredAliases = useCallback(
    (ownerAddress: string, aliases: string[]) => {
      // Removed earlier this session, found again now: it counts as added.
      const removed = removedAliasesOf(ownerAddress);
      aliases.forEach(alias => removed.aliases.delete(alias.trim().toLowerCase()));
      const addTo = (current: string[]) => {
        const merged = mergeWatchedAliases(current, aliases);
        return merged === current
          ? current
          : [...merged].sort((a, b) =>
              a.localeCompare(b, undefined, { sensitivity: "base" })
            );
      };
      writeWatchedAliasesToStorage(
        ownerAddress,
        addTo(readWatchedAliasesFromStorage(ownerAddress))
      );
      if (ownerAddress === watchedAliasOwnerAddressRef.current) {
        setWatchedAliases(addTo);
      }
    },
    [removedAliasesOf]
  );

  const cancelAliasScan = useCallback(() => {
    if (!isAliasScanRunning) return;
    aliasScanCancelRequestedRef.current = true;
    setIsAliasScanCancelRequested(true);
    setAliasScanStatusMessage("Cancel requested... finishing current item.");
  }, [isAliasScanRunning]);

  /**
   * N9: one capped run (50 per page, ALIAS_SCAN_MAX_PAGES pages), newest
   * first, from the stored checkpoint; "Scan more" simply runs it again.
   * Pages are cached for the session; only candidates never fetched before
   * are fetched and decrypted (aliasScan.ts).
   */
  const runAliasScan = useCallback(async () => {
    if (!hasAuthenticatedIdentity) {
      dispatch(
        setNotification({
          msg: "Sign in before running the alias scan",
          alertType: "error",
        })
      );
      return;
    }
    if (!watchedAliasOwnerAddress) {
      dispatch(
        setNotification({
          msg: "Cannot run alias scan without a wallet address",
          alertType: "error",
        })
      );
      return;
    }
    if (isAliasScanRunning) {
      return;
    }

    const ownerAddress = watchedAliasOwnerAddress;
    const checkpoint = readAliasScanCheckpointFromStorage(ownerAddress);
    const ownedNameSet = new Set(
      ownedNameCandidates.map(name => name.trim().toLowerCase()).filter(Boolean)
    );
    const knownAliases = new Set(
      watchedAliases.map(aliasName => aliasName.trim().toLowerCase()).filter(Boolean)
    );

    aliasScanCancelRequestedRef.current = false;
    setIsAliasScanCancelRequested(false);
    setIsAliasScanRunning(true);
    setAliasScanPhase("scanning");
    setAliasScanScannedCount(0);
    setAliasScanTotalCount(ALIAS_SCAN_MAX_PAGES);
    setAliasScanDiscoveredCount(0);
    setAliasScanPaging(previous => ({
      ...previous,
      resourcesWalked: 0,
      candidatesChecked: 0,
      maxPages: ALIAS_SCAN_MAX_PAGES,
      stoppedAtCap: false,
    }));
    setAliasScanStatusMessage(
      checkpoint && checkpoint.lastProcessedTimestamp > 0
        ? `Checking mail since ${formatFullTimestamp(checkpoint.lastProcessedTimestamp)}, then older mail...`
        : "Reading the newest Q-Mail resources..."
    );

    try {
      const result = await runAliasScanPass({
        checkpoint,
        seen: readAliasScanSeenFromStorage(ownerAddress),
        retry: readAliasScanRetryFromStorage(ownerAddress),
        ownedNames: ownedNameSet,
        knownAliases,
        maxPages: ALIAS_SCAN_MAX_PAGES,
        search: (offset, limit) =>
          searchResources(aliasScanSearchParams(offset, limit), {
            ttlMs: ALIAS_SCAN_SEARCH_TTL_MS,
          }),
        inspect: inspectAliasScanCandidate,
        isCancelled: () => aliasScanCancelRequestedRef.current,
        onProgress: progress => {
          setAliasScanScannedCount(progress.pagesFetched);
          setAliasScanDiscoveredCount(progress.discovered);
          setAliasScanPaging(previous => ({
            ...previous,
            resourcesWalked: progress.resourcesWalked,
            candidatesChecked: progress.candidatesChecked,
          }));
          setAliasScanStatusMessage(aliasScanStatusText(progress));
        },
        onDiscovered: aliases => saveDiscoveredAliases(ownerAddress, aliases),
        onCheckpoint: (nextCheckpoint, seen, retry) =>
          persistAliasScanCheckpoint(ownerAddress, nextCheckpoint, seen, retry),
      });

      setAliasScanPaging(previous => ({
        ...previous,
        complete: result.checkpoint.complete,
        stoppedAtCap: result.stoppedBy === "cap",
        notOnNode: result.retry.length,
      }));

      const discoveredCount = result.discoveredAliases.size;
      const found =
        discoveredCount > 0
          ? `found ${discoveredCount} new ${discoveredCount === 1 ? "alias" : "aliases"}`
          : "no new aliases";
      const completionMessage =
        result.stoppedBy === "cancel"
          ? `Alias scan canceled: ${found}. Scan more to continue.`
          : result.stoppedBy === "cap"
          ? `Read ${result.resourcesWalked} resources (the limit for one run): ${found}. Scan more to continue with older mail.`
          : `Alias scan complete: ${found}.`;
      setAliasScanStatusMessage(completionMessage);
      dispatch(
        setNotification({
          msg: completionMessage,
          alertType: result.stoppedBy === "cancel" ? "info" : "success",
        })
      );
    } catch (error: any) {
      const message =
        typeof error?.message === "string"
          ? error.message
          : "Alias scan failed";
      setAliasScanStatusMessage(message);
      dispatch(
        setNotification({
          msg: message,
          alertType: "error",
        })
      );
    } finally {
      setIsAliasScanRunning(false);
      setAliasScanPhase("idle");
      setIsAliasScanCancelRequested(false);
      aliasScanCancelRequestedRef.current = false;
    }
  }, [
    dispatch,
    hasAuthenticatedIdentity,
    isAliasScanRunning,
    ownedNameCandidates,
    persistAliasScanCheckpoint,
    saveDiscoveredAliases,
    watchedAliases,
    watchedAliasOwnerAddress,
  ]);

  const localMailStateById = useMemo(() => {
    const collectedState: Record<string, QMailPublishedStateEntry> = {};

    const collectFromMessage = (message: any) => {
      const identifier = getMessageIdentifier(message);
      if (!identifier) return;

      const relatedHashMessage: any = hashMapMailMessages[identifier] || {};
      const readEntry = readState[identifier];
      const isRead =
        typeof readEntry === "number"
          ? readEntry > 0
          : hasThreadHistory(message) || hasThreadHistory(relatedHashMessage);

      const subjectCandidates = [
        relatedHashMessage?.subject,
        message?.subject,
      ].filter(value => typeof value === "string") as string[];
      const subject =
        subjectCandidates.find(value => value.trim().length > 0)?.trim() || "";

      if (!isRead && !subject) return;
      collectedState[identifier] = mergePublishedStateEntries(
        collectedState[identifier],
        {
          read: isRead || undefined,
          subject: subject || undefined,
        }
      );
    };

    mailMessages.forEach(collectFromMessage);
    Object.values(combinedAliasInboxMessages).forEach(messages => {
      messages.forEach(collectFromMessage);
    });
    Object.values(hashMapMailMessages).forEach(collectFromMessage);
    // Read marks of mail in none of those lists, such as a watched alias's.
    readIdsFromState(readState).forEach(identifier => {
      collectedState[identifier] = mergePublishedStateEntries(
        collectedState[identifier],
        { read: true }
      );
    });

    return collectedState;
  }, [combinedAliasInboxMessages, hashMapMailMessages, mailMessages, readState]);

  const hasPendingStateChanges = useMemo(() => {
    return Object.keys(localMailStateById).some(identifier => {
      return !isLocalEntryPublished(
        localMailStateById[identifier],
        publishedMailStateById[identifier]
      );
    });
  }, [localMailStateById, publishedMailStateById]);

  const markMessagesAsRead = useCallback(
    async (messages: any[]) => {
      if (!messages.length) return;
      try {
        const readIdentifiers = messages
          .map(message => getMessageIdentifier(message))
          .filter(Boolean);
        if (!readIdentifiers.length) return;

        // The read store (src/utils/readState.ts) is the only source of truth;
        // list copies keep their real generalData.threadV2 (Bugs #5).
        dispatch(markRead({ ids: readIdentifiers }));
      } catch (error) {
        console.error("Failed to mark messages as read:", error);
      }
    },
    [dispatch]
  );

  useEffect(() => {
    markMessagesAsReadRef.current = markMessagesAsRead;
  }, [markMessagesAsRead]);

  const markMessagesAsUnread = useCallback(
    async (messages: any[]) => {
      if (!messages.length) return;
      try {
        const unreadIdentifiers = messages
          .map(message => getMessageIdentifier(message))
          .filter(Boolean);
        if (!unreadIdentifiers.length) return;

        dispatch(markUnread({ ids: unreadIdentifiers }));
      } catch (error) {
        console.error("Failed to mark messages as unread:", error);
      }
    },
    [dispatch]
  );

  const archiveMessages = useCallback(
    (messages: any[]) => {
      const ids = messages
        .map(message => getMessageIdentifier(message))
        .filter(Boolean);
      if (!ids.length) return;
      dispatch(archiveIds({ ids }));
    },
    [dispatch]
  );

  const unarchiveMessages = useCallback(
    (messages: any[]) => {
      const ids = messages
        .map(message => getMessageIdentifier(message))
        .filter(Boolean);
      if (!ids.length) return;
      dispatch(unarchiveIds({ ids }));
    },
    [dispatch]
  );

  const hasPendingArchivedChanges = useMemo(() => {
    return !haveSameArchivedIds(archived, publishedArchivedById);
  }, [archived, publishedArchivedById]);

  const publishMailStateToQdn = useCallback(async () => {
    if (!user?.name || !user?.address) return;
    const ownerKey = `${user.name}:${user.address}`;
    const isCurrentOwner = () => mailStateOwnerRef.current === ownerKey;
    const knownSettings = publishedSettingsRef.current;
    try {
      setIsPublishingMailState(true);
      let base: PublishBaseInput = {
        publishedEntries: publishedMailStateById,
        archived,
        unarchived,
        watchedAliases,
        aliasReplyLinks,
        knownSettings,
        removedAliases: removedAliasesOf(watchedAliasOwnerAddress),
      };
      // Not loaded this session (declined, or still waiting on peers), or
      // another device published since: merge that instead of replacing it.
      let remote: ParsedPublishedState | null = null;
      try {
        remote = await readPublishedMailStateFromQdn(user.name, {
          knownVersion: publishedStateVersionRef.current,
        });
      } catch (error) {
        // Publishing now would replace the published state, losing what
        // only other devices saved in it: say why, and let the user decide.
        setStateReadFailure(
          error instanceof PublishedStateReadError ? error.stage : "fetch"
        );
        const replace = await confirmReplacePublishedState();
        if (!replace) return;
      }
      base = mergeRemoteStateIntoPublishBase(base, remote);
      // A footer changed here stays; the result is published below.
      applyPublishedFooter(
        user.address,
        remote?.settings?.footer,
        knownSettings?.footer
      );
      if (remote && isCurrentOwner()) {
        if (Object.keys(remote.archived).length) {
          dispatch(applyPublishedArchived(remote.archived));
        }
        // Changes made while the document was being read win too.
        if (base.watchedAliases !== watchedAliases) {
          setWatchedAliases(current =>
            mergeWatchedAliases(current, base.watchedAliases, watchedAliases)
          );
        }
        if (base.aliasReplyLinks !== aliasReplyLinks) {
          setAliasReplyLinks(current =>
            mergeAliasReplyLinks(current, base.aliasReplyLinks, aliasReplyLinks)
          );
        }
        if (remote.settings) publishedSettingsRef.current = remote.settings;
      }
      const { document: payload, mergedEntries: mergedStateEntries } =
        buildPublishedMailStateDocument({
          ownerAddress: user.address,
          names: ownedNameCandidates,
          publishedEntries: base.publishedEntries,
          localEntries: localMailStateById,
          archived: base.archived,
          // Additive: this device's appearance, alias lists and footer (§16).
          settings: {
            uiTheme,
            textSize,
            watchedAliases: base.watchedAliases,
            aliasReplyLinks: base.aliasReplyLinks,
            footer: readMailFooter(user.address),
          },
        });
      const archivedToPublish: ArchivedMap = payload.archived || {};
      const encoded = await objectToBase64(payload);

      // Get user's public key for encryption
      const accountData = await qortalRequest({
        action: "GET_ACCOUNT_DATA",
        address: user.address,
      });
      const userPublicKey =
        typeof accountData?.publicKey === "string" ? accountData.publicKey : "";

      // Encrypt the data before publishing
      // const encryptedData = await qortalRequest({
      //   action: "ENCRYPT_DATA",
      //   data64: encoded,
      //   publicKeys: userPublicKey ? [userPublicKey] : [],
      // });

      const published = await qortalRequest({
        action: "PUBLISH_QDN_RESOURCE",
        name: user.name,
        service: MAIL_STATE_DOCUMENT_SERVICE,
        identifier: MAIL_STATE_DOCUMENT_IDENTIFIER,
        data64: encoded,
        encrypt: true,
        publicKeys: userPublicKey ? [userPublicKey] : [],
      });

      invalidateSearches(`service=${MAIL_STATE_DOCUMENT_SERVICE}`);
      invalidateSearches("service=MAIL_PRIVATE");
      dispatch(
        setNotification({
          msg: "Published Q-Mail read state",
          alertType: "success",
        })
      );
      // The name changed meanwhile: what follows belongs to the new one.
      if (!isCurrentOwner()) return;
      // The transaction's time is the document's `updated` in a search.
      publishedStateVersionRef.current = publishedStateVersion({
        created: published?.timestamp,
      });
      publishedSettingsRef.current = payload.settings ?? null;
      // The published state now includes this device's: nothing left to load.
      setStateLoadFailure(null);
      setPublishedMailStateById(mergedStateEntries);
      setPublishedArchivedById(archivedToPublish);
      setPublishedAppearance({ uiTheme, textSize });
    } catch (error: unknown) {
      // Declining Hub's publish dialog is the user's choice, not an error (pitfall 11).
      if (!isHubDecline(error)) {
        dispatch(
          setNotification({
            msg: errorMessage(error, "Failed to publish Q-Mail state"),
            alertType: "error",
          })
        );
      }
    } finally {
      setIsPublishingMailState(false);
    }
  }, [
    aliasReplyLinks,
    archived,
    confirmReplacePublishedState,
    dispatch,
    localMailStateById,
    ownedNameCandidates,
    publishedMailStateById,
    removedAliasesOf,
    textSize,
    uiTheme,
    unarchived,
    user?.address,
    user?.name,
    watchedAliasOwnerAddress,
    watchedAliases,
  ]);

  // Settings → Sync uses the same publish path as the rail item.
  useEffect(() => {
    if (!hasAuthenticatedIdentity) {
      registerMailSync(null);
      return;
    }
    registerMailSync({
      publishMailState: publishMailStateToQdn,
      isPublishing: isPublishingMailState,
      hasPendingChanges: hasPendingStateChanges || hasPendingArchivedChanges,
      publishedAppearance,
    });
  }, [
    hasAuthenticatedIdentity,
    hasPendingArchivedChanges,
    hasPendingStateChanges,
    isPublishingMailState,
    publishMailStateToQdn,
    publishedAppearance,
    registerMailSync,
  ]);
  useEffect(() => {
    return () => {
      registerMailSync(null);
    };
  }, [registerMailSync]);

  const loadPublishedMailStateFromQdn = useCallback(async (retry = false) => {
    if (!user?.name) return;
    const qdnIdentity = user?.address || user?.name || "";
    // Asked once per name per session: "Not now" stays no, "Load state" loads
    // again without asking when this name comes back (publishedStatePlan).
    // "Try again" after a failed load is the user asking for it: no prompt.
    const decisionKey = `${user.name}:${user.address || ""}`;
    const plan = retry
      ? "load"
      : publishedStatePlan(
          publishedStateDecisionsRef.current.get(decisionKey),
          readAutoApplyQdnState(qdnIdentity)
        );
    if (plan === "skip") return;
    const shouldAutoApplyQdnState = plan === "load";
    const run = ++stateLoadRunRef.current;
    const isCurrentRun = () => run === stateLoadRunRef.current;
    // A failure stays on screen until this load ends, so "Try again" shows
    // its progress in the banner instead of the banner vanishing.
    let failed = false;
    setIsLoadingQdnState(true);
    try {
      // Search first (limit 1), fetch only when found: an account with no
      // state document no longer gets a 404 on every load.
      const ownerName = user.name;
      let loadedVersion: number | null = null;
      const loaded = await loadPublishedStateDocument(
        {
          autoApply: shouldAutoApplyQdnState,
          search: async params => {
            const rows = await searchResources(params);
            loadedVersion = publishedStateVersion(rows[0]);
            return rows;
          },
          // Starts the download and waits for peers, as a publish does: a
          // copy only a few peers hold can take longer than one fetch.
          fetchDocument: () => fetchPublishedStateDocument(ownerName),
          confirm: showLoadPublishedStateModal,
        },
        publishedStateSearchParams(
          ownerName,
          MAIL_STATE_DOCUMENT_SERVICE,
          MAIL_STATE_DOCUMENT_IDENTIFIER
        )
      );
      if (!isCurrentRun()) return;
      publishedStateDecisionsRef.current.set(decisionKey, decisionOf(loaded));
      if (loaded.status === "none") {
        // Nothing published yet: a publish has nothing to merge.
        publishedStateVersionRef.current = 0;
        return;
      }
      if (loaded.status !== "loaded") return;

      const encodedResource = loaded.encoded;
      if (!encodedResource) return;

      const parsed = await decodePublishedStateDocument(encodedResource);
      if (!isCurrentRun()) return;
      publishedStateVersionRef.current = loadedVersion;
      if (!parsed) return;
      publishedSettingsRef.current = parsed.settings;
      const loadedArchived = parsed.archived;
      if (Object.keys(loadedArchived).length) {
        setPublishedArchivedById(loadedArchived);
        dispatch(applyPublishedArchived(loadedArchived));
      }
      // Additive settings: alias lists are unioned (local wins); the
      // appearance is only remembered for Settings → Sync → Restore.
      const loadedSettings = parsed.settings;
      if (loadedSettings) {
        const removed = removedAliasesOf(watchedAliasOwnerAddress);
        // The footer fills an empty one only; a local footer is never replaced.
        applyPublishedFooter(user?.address, loadedSettings.footer);
        if (loadedSettings.watchedAliases.length) {
          setWatchedAliases(current =>
            mergeWatchedAliases(
              current,
              loadedSettings.watchedAliases,
              [],
              removed
            )
          );
        }
        if (Object.keys(loadedSettings.aliasReplyLinks).length) {
          setAliasReplyLinks(current =>
            mergeAliasReplyLinks(
              current,
              loadedSettings.aliasReplyLinks,
              {},
              removed
            )
          );
        }
        if (loadedSettings.uiTheme || loadedSettings.textSize) {
          setPublishedAppearance({
            uiTheme: loadedSettings.uiTheme,
            textSize: loadedSettings.textSize,
          });
        }
      }
      const normalizedPublishedStateById = parsed.messages;

      if (!Object.keys(normalizedPublishedStateById).length) return;
      setPublishedMailStateById(normalizedPublishedStateById);
      dispatch(
        setNotification({
          msg: `Loaded published state for ${Object.keys(
            normalizedPublishedStateById
          ).length} messages`,
          alertType: "success",
        })
      );
    } catch (error) {
      // Not silent: without the state, read marks and archived mail from
      // other devices are missing, and a publish would have to ask before
      // replacing it. The banner says so and offers Try again.
      if (!isCurrentRun()) return;
      failed = true;
      setStateLoadFailure(
        error instanceof PublishedStateReadError ? error.stage : "fetch"
      );
    } finally {
      if (isCurrentRun()) {
        setIsLoadingQdnState(false);
        if (!failed) setStateLoadFailure(null);
      }
    }
  }, [
    dispatch,
    removedAliasesOf,
    showLoadPublishedStateModal,
    user?.name,
    user?.address,
    watchedAliasOwnerAddress,
  ]);

  const renderAuthenticationPrompt = useCallback(
    (mailboxLabel: "Inbox" | "Sent" | "Threads" | "Aliases") => {
      return (
        <Box
          sx={{
            width: "100%",
            maxWidth: "640px",
            minHeight: "220px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "14px",
            padding: "24px 20px",
            textAlign: "center",
          }}
        >
          <Typography
            sx={{
              fontSize: "1.1rem",
              fontWeight: 600,
              color: "var(--qmail-thread-text)",
            }}
          >
            Sign in to view {mailboxLabel}
          </Typography>
          <Typography
            sx={{
              fontSize: "0.95rem",
              color: "var(--qmail-thread-subtle-text)",
            }}
          >
            Hub asks you to confirm, then your mail loads here.
          </Typography>
          <Button
            variant="contained"
            onClick={() => {
              executeEvent("qmail:authenticate", {});
            }}
            sx={{
              textTransform: "none",
              fontWeight: 600,
              borderRadius: "10px",
              padding: "8px 18px",
              backgroundColor: "var(--qmail-compose-button-bg)",
              border: "1px solid var(--qmail-compose-button-border)",
              color: "var(--qmail-thread-text)",
              "&:hover": {
                backgroundColor: "var(--qmail-compose-button-hover-bg)",
                borderColor: "var(--qmail-shell-border)",
              },
            }}
          >
            Sign in
          </Button>
        </Box>
      );
    },
    []
  );

  const { byGroup: threadUnreadByGroup } = useThreadUnreadCounts(
    groupOptionsWithThreads,
    user?.name,
    { enabled: hasAuthenticatedIdentity && showGroupThreads }
  );
  const sidebarItems = useMemo(() => {
    return buildSidebarItems({
      inboxNames: hasAuthenticatedIdentity ? inboxSidebarNames : [],
      aliasesNames: hasAuthenticatedIdentity ? aliasSidebarNames : [],
      aliasReplyLinks: hasAuthenticatedIdentity ? aliasReplyLinks : {},
      sentNames: hasAuthenticatedIdentity ? ownedSentNames : [],
      threadGroups: hasAuthenticatedIdentity ? groupOptionsWithThreads : [],
      isThreadsSectionExpanded,
      showThreads: showGroupThreads,
      selectedAliasInboxName: hasAuthenticatedIdentity
        ? selectedAliasInboxName
        : null,
      primaryName: user?.name,
      canPublishState: hasAuthenticatedIdentity,
      isPublishingState: isPublishingMailState,
      hasPendingStateChanges: hasPendingStateChanges || hasPendingArchivedChanges,
      unreadCounts,
      threadUnreadByGroup,
    });
  }, [
    threadUnreadByGroup,
    aliasSidebarNames,
    aliasReplyLinks,
    groupOptionsWithThreads,
    hasAuthenticatedIdentity,
    hasPendingArchivedChanges,
    hasPendingStateChanges,
    inboxSidebarNames,
    isThreadsSectionExpanded,
    isPublishingMailState,
    ownedSentNames,
    selectedAliasInboxName,
    showGroupThreads,
    unreadCounts,
    user?.name,
  ]);
  const leaveComposerRef = useRef<LeaveComposer | null>(null);
  /** Does something that takes the composer under a conversation away: it asks first when files would be lost. */
  const leavingComposer = useCallback((then: () => void) => {
    const leave = leaveComposerRef.current;
    if (!leave) return then();
    leave(() => {
      leaveComposerRef.current = null;
      then();
    });
  }, []);
  const selectSidebarItem = useCallback(
    (itemId: string) => {
      const closeSidebarIfTransient = () => {
        setRailOpen(false);
      };
      // Switching view drops an opener that is still waiting on peers.
      cancelPendingOpenRef.current();
      // The composer comes back to the conversation it was opened from.
      if (itemId !== "compose" && itemId !== PUBLISH_STATE_ITEM_ID) setOpenConversation(null);

      if (itemId !== "compose") {
        setComposePrefill(null);
        setComposeReturnView("inbox");
        setComposeReturnGroupId(null);
        setComposeRecipientAlias(null);
        setComposeRequireReplyAlias(false);
        setComposeDefaultReplyAlias("");
        setComposeMode("standard");
      }

      if (itemId === "compose") {
        setActiveMailboxItem("compose");
        setComposePrefill(null);
        setComposeReturnView("inbox");
        setComposeReturnGroupId(null);
        setComposeMode("standard");
        setReplyTo(null);
        setForwardInfo(null);
        setSelectedAlias(null);
        setSelectedAliasScope(null);
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      if (itemId === ALIAS_COMPOSE_ITEM_ID) {
        const normalizedAliasInboxName = (selectedAliasInboxName || "").trim();
        const linkedReplyAlias = normalizedAliasInboxName
          ? aliasReplyLinks[normalizedAliasInboxName.toLowerCase()] || ""
          : "";
        if (!normalizedAliasInboxName) return;

        setActiveMailboxItem("compose");
        setComposePrefill(null);
        setComposeReturnView("inbox");
        setComposeReturnGroupId(null);
        setComposeRecipientAlias(null);
        setComposeRequireReplyAlias(true);
        setComposeDefaultReplyAlias(linkedReplyAlias);
        setComposeMode("alias");
        setReplyTo(null);
        setForwardInfo(null);
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      if (itemId === PUBLISH_STATE_ITEM_ID) {
        closeSidebarIfTransient();
        // The same question as Settings → Sync: say what is published first.
        void confirmPublishState().then(confirmed => {
          if (confirmed) void publishMailStateToQdn();
        });
        return;
      }

      const inboxInstanceName = parseSidebarInstanceNameFromItemId(
        itemId,
        INBOX_INSTANCE_ITEM_PREFIX
      );
      if (inboxInstanceName) {
        setActiveMailboxItem("inbox");
        setSelectedAlias(inboxInstanceName);
        setSelectedAliasScope("inbox");
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      const aliasesInstanceName = parseSidebarInstanceNameFromItemId(
        itemId,
        ALIASES_INSTANCE_ITEM_PREFIX
      );
      if (aliasesInstanceName) {
        setActiveMailboxItem("aliases");
        setSelectedAlias(aliasesInstanceName);
        setSelectedAliasScope("aliases");
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      const sentInstanceName = parseSidebarInstanceNameFromItemId(
        itemId,
        SENT_INSTANCE_ITEM_PREFIX
      );
      if (sentInstanceName) {
        setActiveMailboxItem("sent");
        setSelectedAlias(sentInstanceName);
        setSelectedAliasScope("sent");
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      const threadGroupId = parseSidebarGroupIdFromItemId(itemId);
      if (threadGroupId) {
        const groupInfo = groupOptionsById.get(threadGroupId);
        if (!groupInfo) return;
        setIsThreadsSectionExpanded(true);
        setActiveMailboxItem("threads");
        setSelectedAlias(null);
        setSelectedAliasScope(null);
        setSelectedGroup(groupInfo);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      if (itemId === "threads") {
        setIsThreadsSectionExpanded(prev => !prev);
        setActiveMailboxItem("threads");
        setSelectedAlias(null);
        setSelectedAliasScope(null);
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      if (itemId === "aliases") {
        setActiveMailboxItem("aliases");
        setSelectedAlias(null);
        setSelectedAliasScope(null);
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      if (itemId === ARCHIVED_ITEM_ID) {
        setActiveMailboxItem("archived");
        setSelectedAlias(null);
        setSelectedAliasScope(null);
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
        return;
      }

      if (itemId === "inbox" || itemId === "sent" || itemId === "drafts") {
        setActiveMailboxItem(itemId);
        setSelectedAlias(null);
        setSelectedAliasScope(null);
        setSelectedGroup(null);
        setCurrentThread(null);
        setIsOpen(false);
        setMessage(null);
        closeSidebarIfTransient();
      }
    },
    [
      aliasReplyLinks,
      confirmPublishState,
      groupOptionsById,
      publishMailStateToQdn,
      selectedAliasInboxName,
    ]
  );
  // Another mailbox takes the composer's place: ask first when that loses text.
  const onSelectSidebarItem = useCallback(
    (itemId: string) => {
      const closesComposer =
        activeMailboxItem === "compose" &&
        itemId !== "compose" &&
        itemId !== ALIAS_COMPOSE_ITEM_ID &&
        itemId !== PUBLISH_STATE_ITEM_ID;
      if (!closesComposer) {
        if (itemId === PUBLISH_STATE_ITEM_ID) selectSidebarItem(itemId);
        else leavingComposer(() => selectSidebarItem(itemId));
        return;
      }
      setRailOpen(false);
      closeComposer(() => selectSidebarItem(itemId));
    },
    [activeMailboxItem, closeComposer, leavingComposer, selectSidebarItem]
  );

  useEffect(() => {
    mailStateOwnerRef.current = `${user?.name || ""}:${user?.address || ""}`;
    publishedStateVersionRef.current = null;
    publishedSettingsRef.current = null;
    // A load still running for the previous name applies nothing.
    stateLoadRunRef.current += 1;
    setIsLoadingQdnState(false);
    setStateLoadFailure(null);
    setPublishedMailStateById({});
    setPublishedArchivedById({});
    setPublishedAppearance(null);
  }, [user?.address, user?.name]);

  // Loaded document → read store (only ids with no local decision, see readState.ts).
  useEffect(() => {
    const readIds = Object.entries(publishedMailStateById)
      .filter(([identifier, entry]) => Boolean(identifier) && Boolean(entry?.read))
      .map(([identifier]) => identifier);
    if (!readIds.length) return;
    dispatch(applyPublishedReadState({ ids: readIds }));
  }, [dispatch, publishedMailStateById]);

  useEffect(() => {
    const identityKey = `${user?.name || ""}:${user?.address || ""}`;
    if (!hasAuthenticatedIdentity || !identityKey) {
      hasPromptedForPublishedMailStateRef.current = null;
      return;
    }
    if (hasPromptedForPublishedMailStateRef.current === identityKey) return;
    hasPromptedForPublishedMailStateRef.current = identityKey;
    void loadPublishedMailStateFromQdn();
  }, [
    hasAuthenticatedIdentity,
    loadPublishedMailStateFromQdn,
    user?.address,
    user?.name,
  ]);


  const sidebarItemIdSet = useMemo(() => {
    return new Set(sidebarItems.map(item => item.id));
  }, [sidebarItems]);

  const activeSidebarItem = useMemo(() => {
    if (activeMailboxItem === "compose") {
      return composeMode === "alias" ? ALIAS_COMPOSE_ITEM_ID : "compose";
    }
    if (activeMailboxItem === "aliases") {
      if (selectedAlias && selectedAliasScope === "aliases") {
        const aliasItemId = createAliasesInstanceItemId(selectedAlias);
        return sidebarItemIdSet.has(aliasItemId) ? aliasItemId : "aliases";
      }
      return "aliases";
    }
    if (activeMailboxItem === "threads") {
      if (!selectedGroup?.id || !isThreadsSectionExpanded) {
        return "threads";
      }
      const groupItemId = createThreadGroupItemId(selectedGroup.id);
      return sidebarItemIdSet.has(groupItemId) ? groupItemId : "threads";
    }
    if (
      activeMailboxItem === "inbox" &&
      selectedAlias &&
      selectedAliasScope === "inbox"
    ) {
      const instanceItemId = createInboxInstanceItemId(selectedAlias);
      return sidebarItemIdSet.has(instanceItemId) ? instanceItemId : "inbox";
    }
    if (
      activeMailboxItem === "sent" &&
      selectedAlias &&
      selectedAliasScope === "sent"
    ) {
      const instanceItemId = createSentInstanceItemId(selectedAlias);
      return sidebarItemIdSet.has(instanceItemId) ? instanceItemId : "sent";
    }
    return activeMailboxItem;
  }, [
    activeMailboxItem,
    composeMode,
    isThreadsSectionExpanded,
    selectedAlias,
    selectedAliasScope,
    selectedGroup,
    sidebarItemIdSet,
  ]);


  const sentInstanceNamesForCurrentView = useMemo(() => {
    if (selectedSentInstanceName) {
      const selectedAliasNormalized = selectedSentInstanceName.toLowerCase();
      const hasSentMailboxForAlias = ownedSentNames.some(name => {
        return name.toLowerCase() === selectedAliasNormalized;
      });
      if (!hasSentMailboxForAlias) {
        return ownedSentNames;
      }
      return [selectedSentInstanceName];
    }
    return ownedSentNames;
  }, [ownedSentNames, selectedSentInstanceName]);

  // Mail only: the published state can take a minute to download, and the
  // mail is usable meanwhile. A failed state load has its own banner.
  const isMailBootstrapLoading = isLoading || isLoadingCombinedAliasInbox;
  const retryPublishedStateLoad = useCallback(() => {
    void loadPublishedMailStateFromQdn(true);
  }, [loadPublishedMailStateFromQdn]);
  const dismissStateLoadFailure = useCallback(
    () => setStateLoadFailure(null),
    []
  );

  // Stable callbacks for the (memoised) rail.
  const closeRail = useCallback(() => setRailOpen(false), []);
  const hideInboxName = useCallback(
    (name: string) => setInboxNameHidden(user?.address, name, true),
    [user?.address]
  );
  const showInboxName = useCallback(
    (name: string) => setInboxNameHidden(user?.address, name, false),
    [user?.address]
  );
  const openSettings = useCallback(() => {
    navigate(SETTINGS_PATH, { state: { backgroundLocation: location } });
  }, [location, navigate]);

  const closeOpenMessage = useCallback(() => {
    cancelPendingOpenRef.current();
    setIsOpen(false);
    setMessage(null);
  }, []);

  const handleComposerClose = useCallback(() => {
    const shouldReturnToAliasInbox =
      composeMode === "alias" && Boolean(selectedAliasInboxName);
    setComposeRecipientAlias(null);
    setComposeRequireReplyAlias(false);
    setComposeDefaultReplyAlias("");
    setComposeMode("standard");
    setComposeReplyAll(false);
    if (composeReturnView === "threads") {
      setActiveMailboxItem("threads");
      invalidateThreadSearches(composeReturnGroupId || undefined);
      if (composeReturnGroupId) {
        const returnGroup = groupOptionsById.get(composeReturnGroupId);
        if (returnGroup) {
          setSelectedGroup(returnGroup);
        }
      }
    } else if (shouldReturnToAliasInbox) {
      setActiveMailboxItem("aliases");
      setSelectedAlias(selectedAliasInboxName);
      setSelectedAliasScope("aliases");
    } else {
      setActiveMailboxItem("inbox");
      setSelectedAlias(null);
      setSelectedAliasScope(null);
    }
    setComposePrefill(null);
    setComposeReturnView("inbox");
    setComposeReturnGroupId(null);
  }, [
    composeMode,
    composeReturnGroupId,
    composeReturnView,
    groupOptionsById,
    selectedAliasInboxName,
  ]);

  // The composer's back arrow and Esc. After a send or Discard it closes
  // through handleComposerClose, without a question.
  const requestComposerClose = useCallback(
    () => closeComposer(handleComposerClose),
    [closeComposer, handleComposerClose]
  );

  const isDesktopLayout = layoutMode === "desktop";
  const isReadingOpen = Boolean(isOpen && message);
  const isComposeView = activeMailboxItem === "compose";
  const isThreadsView = activeMailboxItem === "threads";

  // Hiding group threads (Settings) while they are on screen goes back to the inbox.
  useEffect(() => {
    if (showGroupThreads || activeMailboxItem !== "threads") return;
    setActiveMailboxItem("inbox");
    setSelectedGroup(null);
    setCurrentThread(null);
  }, [activeMailboxItem, showGroupThreads]);

  // ---- conversation view (Settings → Mail, beta): the combined Inbox as
  // conversations per person. Every other mailbox, a single name's inbox and
  // the search results stay as they are; the mail itself is the same.
  const isConversationView =
    conversationViewOn &&
    hasAuthenticatedIdentity &&
    isInboxViewActive &&
    !selectedInboxInstanceName;
  const [openConversation, setOpenConversation] =
    useState<OpenConversation | null>(null);
  const newestReceivedRef = useRef<{ user: string; id: string } | null>(null);
  // How to leave the composer under the open conversation; `count` tells one from the next.
  const [conversationComposer, setConversationComposer] = useState<{ leave: LeaveComposer; count: number } | null>(null);
  const composerCountRef = useRef(0);
  const [conversationBackCount, setConversationBackCount] = useState(0);
  const asksAfterBackRef = useRef(false);
  const onConversationComposer = useCallback((leave: LeaveComposer | null) => {
    composerCountRef.current += 1;
    leaveComposerRef.current = leave;
    setConversationComposer(leave && { leave, count: composerCountRef.current });
  }, []);
  const conversationTokenRef = useRef(0);
  const showConversation = useCallback(
    (target: Pick<OpenConversation, "key" | "message" | "archived">) => {
      conversationTokenRef.current += 1;
      newestReceivedRef.current = null;
      setOpenConversation({ token: conversationTokenRef.current, marked: new Set(), ...target });
    },
    []
  );
  const closeConversation = useCallback(() => setOpenConversation(null), []);
  const [showConversationArchive, setShowConversationArchive] = useState(false);
  const setNewestReceived = useCallback(
    (row: { user: string; id: string } | null) => {
      // Null is the feed going away: the last one is still needed when the
      // setting is what took it away.
      if (row) newestReceivedRef.current = row;
    },
    []
  );
  useEffect(() => {
    setOpenConversation(null);
    setShowConversationArchive(false);
  }, [user?.address, user?.name]);
  // The setting was changed with something open: stay on it in the other view.
  const viewSettingRef = useRef({ on: conversationViewOn, address: user?.address });
  useEffect(() => {
    const before = viewSettingRef.current;
    viewSettingRef.current = { on: conversationViewOn, address: user?.address };
    if (before.on === conversationViewOn || before.address !== user?.address) return;
    if (!isInboxViewActive || selectedInboxInstanceName) return;
    if (conversationViewOn && isOpen && message?.id && message?.user) {
      showConversation({ key: null, message: { user: message.user, id: message.id } });
      setIsOpen(false);
      setMessage(null);
    } else if (!conversationViewOn && openConversation) {
      setOpenConversation(null);
      const newest = newestReceivedRef.current;
      const row = newest && combinedInboxMessages.find(item => getMessageIdentifier(item) === newest.id);
      if (row && !isOpen) void openMessage(row.user, newest.id, row);
    }
    // Only the setting itself; the rest is read as it is at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationViewOn, user?.address]);
  const isConversationOpen = isConversationView && Boolean(openConversation);
  // "Open full message" also opens archived mail, with the inbox still active.
  const readerShowsArchived =
    isArchivedViewActive ||
    (isConversationView && isArchivedId(archived, message?.id));

  // ---- keyboard shortcuts (≥ 600 px, not touch-only; src/hooks/useKeyboardShortcuts.ts)
  // j/k move through the list the pane shows (the inbox search results or
  // the archived list) by opening the next/previous message in the reading
  // pane; the other lists live in their own components.
  const shortcutList: any[] = isConversationView && !hasSearchQuery
    ? [] // Its own list has the arrow keys.
    : isInboxViewActive
    ? inboxSearchResults
    : isArchivedViewActive
    ? archivedMessages
    : [];
  const openMessageFromList = (item: any) => {
    const id = item?.id || item?.identifier;
    if (!id) return;
    leavingComposer(() => void openMessage(item?.user, id, item, undefined));
  };
  // A mail to two of the user's names is one message in a conversation: all
  // of it goes to the archive.
  const copiesOf = (target: any): any[] => {
    const copies = isConversationView ? combinedInboxMessages.filter((row: any) => isSameMail(row, target)) : [];
    return copies.length ? copies : [target];
  };
  const openAdjacentMessage = (step: 1 | -1) => {
    if (!shortcutList.length) return;
    const openedId = message?.id || message?.identifier;
    const index = openedId
      ? shortcutList.findIndex(item => (item?.id || item?.identifier) === openedId)
      : -1;
    const nextIndex = index === -1 ? (step === 1 ? 0 : shortcutList.length - 1) : index + step;
    const next = shortcutList[nextIndex];
    if (next) openMessageFromList(next);
  };
  const keyboardShortcutsAvailable = useShortcutsAvailable();
  useKeyboardShortcuts(
    {
      compose: () => {
        // Already composing: "c" must not drop the reply or forward context.
        if (isComposeView) return false;
        onSelectSidebarItem("compose");
      },
      reply: () => {
        if (!isReadingOpen) return false;
        openReplyComposerFromMessage(message);
      },
      replyAll: () => {
        if (!isReadingOpen) return false;
        openReplyComposerFromMessage(message, { replyAll: true });
      },
      forward: () => {
        if (!isReadingOpen) return false;
        openForwardComposerFromMessage(message);
      },
      archive: () => {
        if (!isReadingOpen || !(isInboxViewActive || isArchivedViewActive)) return false;
        if (readerShowsArchived) unarchiveMessages([message]);
        else archiveMessages(copiesOf(message));
        closeOpenMessage();
      },
      markUnread: () => {
        if (!isReadingOpen) return false;
        void markMessagesAsUnread([message]);
        closeOpenMessage();
      },
      next: () => {
        if (!shortcutList.length) return false;
        openAdjacentMessage(1);
      },
      previous: () => {
        if (!shortcutList.length) return false;
        openAdjacentMessage(-1);
      },
      open: () => {
        if (isReadingOpen || !shortcutList.length) return false;
        openMessageFromList(shortcutList[0]);
      },
      close: () => {
        if (shortcutsHelpOpen) setShortcutsHelpOpen(false);
        else if (isComposeView) requestComposerClose();
        else if (isReadingOpen) closeOpenMessage();
        else if (isConversationOpen && conversationComposer) conversationComposer.leave();
        else if (isConversationOpen) closeConversation();
        else return false;
      },
      focusSearch: () => {
        const input = document.querySelector<HTMLInputElement>(
          '[aria-label="Messages"] input[aria-label^="Search"]'
        );
        input?.focus();
        input?.select();
      },
      goInbox: () => onSelectSidebarItem("inbox"),
      goSent: () => onSelectSidebarItem("sent"),
      goThreads: () => {
        if (!showGroupThreads) return false;
        onSelectSidebarItem("threads");
      },
      goAliases: () => onSelectSidebarItem("aliases"),
      showHelp: () => setShortcutsHelpOpen(open => !open),
    },
    // Off while Settings covers the page: keys must not act on the hidden mailbox.
    { enabled: keyboardShortcutsAvailable && hasAuthenticatedIdentity && !isHidden }
  );

  const menuButton = !isDesktopLayout ? (
    <IconButton
      onClick={() => setRailOpen(true)}
      aria-label="Open mailboxes menu"
      size="large"
      sx={{ minWidth: 44, minHeight: 44 }}
    >
      <MenuIcon />
    </IconButton>
  ) : undefined;
  const settingsButton = !isDesktopLayout ? (
    <IconButton onClick={openSettings} aria-label="Settings" size="large" sx={{ minWidth: 44, minHeight: 44 }}>
      <SettingsOutlinedIcon />
    </IconButton>
  ) : undefined;

  const centeredColumnSx = {
    display: "flex",
    width: "100%",
    flexDirection: "column",
    alignItems: "center",
  } as const;

  // ---- list pane -----------------------------------------------------------
  // Names in the pane headers go through NameText (impostor names struck).
  const asName = (value: string | null | undefined): React.ReactNode =>
    value ? <NameText name={value} /> : undefined;
  let listTitle: React.ReactNode = "Inbox";
  let listSubtitle: React.ReactNode = asName(user?.name);
  let listBack: (() => void) | undefined;
  let listBody: React.ReactNode;
  if (isSentViewActive) {
    listTitle = asName(selectedSentInstanceName) || "Sent";
    listSubtitle = selectedSentInstanceName ? "Sent" : asName(user?.name);
    listBody = hasAuthenticatedIdentity ? (
      <SentMail
        instanceNames={sentInstanceNamesForCurrentView}
        onOpen={openMessage}
        openedMessageId={message?.id || message?.identifier}
        onForward={openForwardComposerFromMessage}
        onCompose={() => onSelectSidebarItem("compose")}
        searchQuery={inboxSearchQuery}
        bodySearchLimit={bodySearchLimit}
        onSearchStatus={setMailboxSearchStatus}
      />
    ) : (
      renderAuthenticationPrompt("Sent")
    );
  } else if (isAliasesViewActive && activeAliasInboxName) {
    listTitle = asName(activeAliasInboxName);
    listSubtitle = "Alias inbox";
    listBack = () => {
      setSelectedAlias(null);
      setSelectedAliasScope(null);
      closeOpenMessage();
    };
    listBody = hasAuthenticatedIdentity ? (
      <AliasMail
        value={activeAliasInboxName}
        onOpen={openMessage}
        messageOpenedId={message?.id || message?.identifier}
        onMessagesLoaded={handleAliasMessagesLoaded}
        onMarkAsRead={markMessagesAsRead}
        onMarkAsUnread={markMessagesAsUnread}
        onArchive={archiveMessages}
        onUndoArchive={unarchiveMessages}
        onReply={openReplyComposerFromMessage}
        onForward={openForwardComposerFromMessage}
        searchQuery={inboxSearchQuery}
        bodySearchLimit={bodySearchLimit}
        onSearchStatus={setMailboxSearchStatus}
      />
    ) : (
      renderAuthenticationPrompt("Aliases")
    );
  } else if (isArchivedViewActive) {
    listTitle = "Archived";
    listSubtitle = asName(user?.name);
    listBack = () => {
      onSelectSidebarItem("inbox");
    };
    listBody = hasAuthenticatedIdentity ? (
      <GroupedMailboxList
        messages={inboxSearchResults}
        mailboxType="inbox"
        showSelectAll
        openMessage={openMessage}
        openedMessageId={message?.id || message?.identifier}
        onMarkAsRead={markMessagesAsRead}
        onMarkAsUnread={markMessagesAsUnread}
        onUnarchive={unarchiveMessages}
        onUndoUnarchive={archiveMessages}
        onReply={openReplyComposerFromMessage}
        onForward={openForwardComposerFromMessage}
        status={isLoading && !archivedForList.length ? "loading" : "ready"}
        highlightTerms={inboxSearchStatus.terms}
        emptyIcon={<ArchiveOutlinedIcon />}
        emptyTitle={hasSearchQuery ? "No matches" : "Nothing archived"}
        emptyHint={
          hasSearchQuery
            ? "Try fewer words, or search message bodies."
            : "Select messages in the inbox and choose Archive to tidy them away. They stay on QDN."
        }
        emptyAction={
          hasSearchQuery ? undefined : (
            <Button variant="outlined" onClick={() => onSelectSidebarItem("inbox")} sx={{ minHeight: 44 }}>
              Back to inbox
            </Button>
          )
        }
      />
    ) : (
      renderAuthenticationPrompt("Inbox")
    );
  } else if (isThreadsView) {
    const selectedGroupName =
      typeof selectedGroup?.name === "string" && selectedGroup.name.trim()
        ? selectedGroup.name.trim()
        : "";
    listTitle = selectedGroupName || "Threads";
    listSubtitle = selectedGroupName ? "Group threads" : "Group mail";
    listBack = selectedGroup
      ? () => {
          setSelectedGroup(null);
          setCurrentThread(null);
        }
      : undefined;
    listBody = hasAuthenticatedIdentity ? (
      <ThreadsMailbox
        groups={groupOptionsWithThreads}
        joinedGroups={memberGroupOptions}
        groupAvatarUrlById={groupAvatarUrlById}
        isLoadingGroups={isLoadingGroupInstances}
        selectedGroup={selectedGroup}
        onSelectGroup={group => {
          setSelectedGroup(group);
          setCurrentThread(null);
        }}
        currentThreadId={currentThread?.threadId || currentThread?.identifier || null}
        onOpenThread={(thread, group) => {
          setSelectedGroup(group);
          setCurrentThread(thread);
          closeOpenMessage();
        }}
        onRequestComposeThread={handleRequestComposeThread}
        filterMode={filterMode}
        setFilterMode={setFilterMode}
      />
    ) : (
      renderAuthenticationPrompt("Threads")
    );
  } else if (activeMailboxItem === "drafts") {
    listTitle = "Drafts";
    listSubtitle = "Saved on this device";
    listBody = hasAuthenticatedIdentity ? (
      <DraftsMailbox
        address={user?.address || ""}
        onOpenDraft={handleOpenDraft}
        hideThreadDrafts={!showGroupThreads}
      />
    ) : (
      renderAuthenticationPrompt("Inbox")
    );
  } else {
    listTitle = asName(selectedInboxInstanceName) || "Inbox";
    listSubtitle = selectedInboxInstanceName ? "Inbox" : asName(user?.name);
    listBody = hasAuthenticatedIdentity ? (
      <>
        {isConversationView && (
          <ConversationList
            ownNames={ownedNameCandidates}
            openConversation={openConversation}
            onOpen={(conversation, archivedPart) => {
              const show = () => {
                closeOpenMessage();
                const { publisher, copies } = conversation.latest;
                showConversation({ key: conversation.key, message: { user: publisher, id: copies[0].id }, archived: archivedPart });
              };
              if (conversationComposer) conversationComposer.leave(show);
              else show();
            }}
            showArchive={showConversationArchive}
            onShowArchive={setShowConversationArchive}
            filter={inboxSearchQuery}
            status={
              isLoading || isLoadingCombinedAliasInbox
                ? "loading"
                : inboxLoadError
                  ? "error"
                  : "ready"
            }
            errorMessage={inboxLoadError || undefined}
            onRetry={() => void getMessages(true)}
            emptyHint="Everyone you write with shows up here."
            onCompose={() => onSelectSidebarItem("compose")}
          />
        )}
        {(!isConversationView || hasSearchQuery) && (
        <GroupedMailboxList
          messages={inboxSearchResults}
          mailboxType="inbox"
          showSelectAll
          openMessage={isConversationView ? (...args) => leavingComposer(() => void openMessage(...args)) : openMessage}
          openedMessageId={message?.id || message?.identifier}
          onMarkAsRead={markMessagesAsRead}
          onMarkAsUnread={markMessagesAsUnread}
          onArchive={archiveMessages}
          onUndoArchive={unarchiveMessages}
          onReply={isConversationView ? (...args) => leavingComposer(() => openReplyComposerFromMessage(...args)) : openReplyComposerFromMessage}
          onForward={isConversationView ? payload => leavingComposer(() => openForwardComposerFromMessage(payload)) : openForwardComposerFromMessage}
          highlightTerms={inboxSearchStatus.terms}
          status={
            isLoading ||
            (isLoadingCombinedAliasInbox &&
              (!selectedInboxInstanceName ||
                !combinedAliasInboxMessages[selectedInboxInstanceName]))
              ? "loading"
              : inboxLoadError
                ? "error"
                : "ready"
          }
          errorMessage={inboxLoadError || undefined}
          onRetry={() => void getMessages(true)}
          emptyTitle={hasSearchQuery ? "No matches" : "No mail yet"}
          emptyHint={
            hasSearchQuery
              ? "Try fewer words, or search message bodies."
              : (
                  <>
                    Mail sent to{" "}
                    {selectedInboxInstanceName || user?.name ? (
                      <NameText name={selectedInboxInstanceName || user?.name} />
                    ) : (
                      "you"
                    )}{" "}
                    shows up here.
                  </>
                )
          }
          emptyAction={
            hasSearchQuery ? undefined : (
              <Button
                variant="contained"
                onClick={() => onSelectSidebarItem("compose")}
                sx={{ minHeight: 44 }}
              >
                Compose
              </Button>
            )
          }
        />
        )}
      </>
    ) : (
      renderAuthenticationPrompt("Inbox")
    );
  }

  // A hit of the cross-mailbox search opens in its own mailbox.
  const openSearchResult = (hit: any) => {
    const ref = mailboxRefOf(hit);
    const id = getMessageIdentifier(hit);
    if (!id) return;
    if (ref?.kind === "sent") {
      onSelectSidebarItem("sent");
      const decrypted: any = hashMapMailMessages[id];
      const recipient =
        typeof decrypted?.recipient === "string" && decrypted.recipient.trim()
          ? decrypted.recipient.trim()
          : getSentRecipientDisplayLabel(id);
      void openMessage(hit?.user, id, hit, recipient, { autoMarkRead: false });
      return;
    }
    if (ref?.kind === "alias" && ref.alias) {
      onSelectSidebarItem(createAliasesInstanceItemId(ref.alias));
    } else if (ref?.kind === "archived") {
      onSelectSidebarItem(ARCHIVED_ITEM_ID);
    } else {
      onSelectSidebarItem("inbox");
    }
    // Inbox and alias hits are marked read, as a normal open there is.
    void openMessage(hit?.user, id, hit, undefined, {
      autoMarkRead: ref?.kind !== "archived",
    });
  };

  const searchPlaceholder = isSentViewActive
    ? "Search sent mail"
    : isArchivedViewActive
      ? "Search archived mail"
      : isAliasesViewActive && activeAliasInboxName
        ? `Search ${activeAliasInboxName}`
        : isConversationView
          ? "Search people and mail"
          : "Search mail";

  const listPane = (
    <>
      <PaneHeader
        title={listTitle}
        subtitle={listSubtitle}
        onBack={listBack}
        leading={menuButton}
        actions={settingsButton}
      />
      {isMailboxSearchView && hasAuthenticatedIdentity && (
        <MailboxSearchBar
          value={inboxSearchQuery}
          onChange={setInboxSearchQuery}
          placeholder={searchPlaceholder}
          status={activeSearchStatus}
          scope={searchScope}
          onScopeChange={setSearchScope}
          onSearchBodies={() =>
            setBodySearchLimit(limit => limit + BODY_SEARCH_STEP)
          }
          bodyStep={BODY_SEARCH_STEP}
          isLoadingScope={isAllMailSearch && isLoadingAllMail}
        />
      )}
      <PaneScroll>
        <Box className="step-1" sx={centeredColumnSx}>
          {isAllMailSearch ? (
            <SearchResultsList
              hits={allMailResults}
              terms={allMailStatus.terms}
              status={isLoadingAllMail && !allMailRows.length ? "loading" : "ready"}
              openedMessageId={message?.id || message?.identifier}
              onOpen={hit => leavingComposer(() => openSearchResult(hit))}
            />
          ) : (
            <React.Suspense fallback={<ListSkeleton />}>{listBody}</React.Suspense>
          )}
        </Box>
      </PaneScroll>
    </>
  );

  // ---- reading pane --------------------------------------------------------
  // A message still being fetched/decrypted shows in the reading pane too
  // (shared FetchingFromPeers state, full-screen on phones), not in a modal.
  const isOpeningMessage = Boolean(mailInfo) && isShow;
  // Archive / Move to inbox and Mark unread from the reader, where the list
  // offers them: the reader closes (on phones, back to the list) and a toast
  // says where the message went. The e / u shortcuts stay as they are.
  const readerCanArchive = isInboxViewActive || isArchivedViewActive || isAliasesViewActive;
  const readerCanMarkUnread = readerCanArchive;
  const readerArchive = (target: any) => {
    if (readerShowsArchived) unarchiveMessages([target]);
    else archiveMessages(copiesOf(target));
    closeOpenMessage();
    dispatch(
      setNotification({
        msg: readerShowsArchived ? "Moved to inbox" : "Archived. Find it under Archived.",
        alertType: "success",
      })
    );
  };
  const readerMarkUnread = (target: any) => {
    void markMessagesAsUnread([target]);
    closeOpenMessage();
    dispatch(setNotification({ msg: "Marked unread", alertType: "success" }));
  };
  // The opener wins: a click on another row replaces the message shown
  // (messageOpener.ts), so any row opens at once.
  const readingView = readingViewFor({ isOpeningMessage, isReadingOpen });
  const readingPane = readingView === "opening" ? (
    <>
      {isOnePane && (
        <PaneHeader
          title="Opening message"
          subtitle={asName(mailInfo?.name)}
          onBack={() => onOk(undefined)}
          backLabel="Back to messages"
        />
      )}
      <PaneScroll>
        <Box sx={centeredColumnSx}>
          <OpenMail open={isShow} handleClose={onOk} fileInfo={mailInfo} />
        </Box>
      </PaneScroll>
    </>
  ) : readingView === "message" ? (
    <>
      {isOnePane && (
        <PaneHeader
          title={typeof message?.subject === "string" && message.subject ? message.subject : "Message"}
          subtitle={typeof message?.user === "string" ? asName(message.user) : undefined}
          onBack={closeOpenMessage}
          backLabel="Back to messages"
        />
      )}
      <PaneScroll>
        <Box sx={centeredColumnSx}>
          {/* A message that cannot be drawn takes down the reader, not the mailbox. */}
          <ReaderErrorBoundary messageKey={`${message?.user || ""}|${message?.id || ""}`}>
          <React.Suspense fallback={<ListSkeleton rows={4} />}>
          <ShowMessageV2
            isOpen={isOpen}
            setIsOpen={setIsOpen}
            message={message}
            setReplyTo={openReplyComposerFromMessage}
            setForwardInfo={openForwardComposerFromMessage}
            onReplyAll={replyAllMessage =>
              openReplyComposerFromMessage(replyAllMessage, { replyAll: true })
            }
            onForward={info => openForwardComposerFromMessage(info.message)}
            alias={activeAliasInboxName}
            onClose={closeOpenMessage}
            onArchive={readerCanArchive ? readerArchive : undefined}
            archived={readerShowsArchived}
            onMarkUnread={readerCanMarkUnread ? readerMarkUnread : undefined}
          />
          </React.Suspense>
          </ReaderErrorBoundary>
        </Box>
      </PaneScroll>
    </>
  ) : null;

  const conversationPane =
    isConversationView && openConversation ? (
      <React.Suspense fallback={<ListSkeleton rows={4} />}>
        <ConversationFeed
          open={openConversation}
          ownNames={ownedNameCandidates}
          onePane={isOnePane}
          hidden={isHidden}
          onClose={closeConversation}
          onMarkRead={markMessagesAsRead}
          onMarkUnread={markMessagesAsUnread}
          onArchive={archiveMessages}
          onUnarchive={unarchiveMessages}
          onForward={openForwardComposerFromMessage}
          onOpenFull={(name, id, row) =>
            void openMessage(name, id, row, undefined, isArchivedId(archived, id) ? { autoMarkRead: false } : undefined)
          }
          onNewestReceived={setNewestReceived}
          onComposerChange={onConversationComposer}
        />
      </React.Suspense>
    ) : null;

  // ---- thread reading pane (group threads open like a message) --------------
  const threadReadingPane =
    isThreadsView && currentThread && hasAuthenticatedIdentity ? (
      <React.Suspense fallback={<ListSkeleton rows={4} />}>
      <Thread
        key={currentThread?.threadId || currentThread?.identifier}
        currentThread={currentThread}
        groupInfo={selectedGroup || { id: currentThread?.threadData?.groupId, name: currentThread?.groupName }}
        closeThread={() => setCurrentThread(null)}
      />
      </React.Suspense>
    ) : null;
  const isThreadReadingOpen = Boolean(threadReadingPane);

  // Hardware / browser Back on phones closes the open sub-pane (GO's back
  // button then works) instead of leaving the app.
  const phoneSubPaneKey = !isOnePane
    ? null
    : isComposeView
    ? composerBackKey
    : isThreadReadingOpen
    ? "thread"
    : isReadingOpen
    ? "message"
    : isOpeningMessage
    ? "opening"
    : isConversationOpen
    ? conversationComposer
      ? `conversation-compose:${conversationComposer.count}.${conversationBackCount}`
      : "conversation"
    : isConversationView && showConversationArchive && !hasSearchQuery
    ? "conversation-archive"
    : isThreadsView && selectedGroup
    ? "thread-group"
    : activeAliasInboxName
    ? "alias-inbox"
    : null;
  // Back has already left the composer's entry: a question is asked once there
  // is an entry for it again (as in useComposerCloseGuard). Before
  // usePhoneBackClose, so it can't run in the pass that asks for the new entry.
  useEffect(() => {
    if (!asksAfterBackRef.current || subPaneOf(location.state) !== phoneSubPaneKey) return;
    asksAfterBackRef.current = false;
    conversationComposer?.leave();
  }, [conversationComposer, location, phoneSubPaneKey]);
  usePhoneBackClose({
    enabled: isOnePane,
    activeKey: phoneSubPaneKey,
    onBack: () => {
      if (isComposeView) closeComposerOnBack(handleComposerClose);
      else if (phoneSubPaneKey === "thread") setCurrentThread(null);
      else if (phoneSubPaneKey === "message") closeOpenMessage();
      else if (phoneSubPaneKey === "opening") onOk(undefined);
      else if (phoneSubPaneKey === "conversation") closeConversation();
      else if (phoneSubPaneKey === "conversation-archive") setShowConversationArchive(false);
      else if (phoneSubPaneKey?.startsWith("conversation-compose")) {
        if (conversationComposer?.leave.asks()) {
          asksAfterBackRef.current = true;
          setConversationBackCount(count => count + 1);
        } else conversationComposer?.leave();
      }
      else if (phoneSubPaneKey === "thread-group") {
        setSelectedGroup(null);
        setCurrentThread(null);
      } else if (phoneSubPaneKey === "alias-inbox") {
        setSelectedAlias(null);
        setSelectedAliasScope(null);
        closeOpenMessage();
      }
    },
  });

  // ---- wide views (take the place of list + reading) -----------------------
  let wide: React.ReactNode | null = null;
  let wideKeepsChrome = false;
  if (isComposeView) {
    const composeTitle = replyTo
      ? composeReplyAll
        ? "Reply all"
        : "Reply"
      : forwardInfo
      ? "Forward"
      : composeMode === "alias"
      ? "New message as alias"
      : "New message";
    wide = (
      <>
        <PaneHeader
          title={composeTitle}
          subtitle={asName(composeRecipientAlias)}
          onBack={requestComposerClose}
          backLabel="Close composer"
        />
        <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <React.Suspense fallback={<ListSkeleton rows={3} />}>
          <NewMessage
            isFromTo={isFromTo}
            replyTo={replyTo}
            replyAll={composeReplyAll}
            setReplyTo={setReplyTo}
            setForwardInfo={setForwardInfo}
            forwardInfo={forwardInfo}
            recipientAlias={composeRecipientAlias || ""}
            requireSenderAlias={composeRequireReplyAlias}
            defaultReplyAlias={composeDefaultReplyAlias}
            hideButton
            inlineMode
            ownedNames={ownedNameCandidates}
            joinedGroups={memberGroupOptions}
            offerGroups={showGroupThreads}
            priorityRecipientNames={composePriorityRecipientNames}
            recentInboxMessages={combinedInboxMessages}
            openedMessagesById={hashMapMailMessages}
            composePrefill={composePrefill}
            onRequestClose={handleComposerClose}
            closeGuardRef={composerCloseGuardRef}
            onMailSent={conversationViewOn ? recordSentInConversations : undefined}
          />
          </React.Suspense>
        </Box>
      </>
    );
  } else if (isAliasesViewActive && !activeAliasInboxName) {
    wideKeepsChrome = true;
    wide = (
      <>
        <PaneHeader
          title="Aliases"
          subtitle="Inboxes for names you watch"
          leading={menuButton}
          actions={settingsButton}
        />
        <PaneScroll>
          <Box sx={centeredColumnSx}>
            {hasAuthenticatedIdentity ? (
              <React.Suspense fallback={<ListSkeleton rows={4} />}>
              <AliasesPage
                aliases={watchedAliases}
                aliasesWithMessages={watchedAliasesWithMessages}
                replyAliasLinks={aliasReplyLinks}
                isLoadingAliasesWithMessages={isLoadingWatchedAliasActivity}
                onOpenAlias={aliasName => {
                  setSelectedAlias(aliasName);
                  setSelectedAliasScope("aliases");
                }}
                onAddAlias={aliasName => {
                  setSelectedAlias(null);
                  setSelectedAliasScope(null);
                  const didAdd = addWatchedAliasByName(aliasName);
                  dispatch(
                    setNotification({
                      msg: didAdd
                        ? `Alias saved: ${aliasName}`
                        : "Alias is already saved or invalid",
                      names: didAdd ? [aliasName] : undefined,
                      alertType: didAdd ? "success" : "info",
                    })
                  );
                }}
                onRemoveAlias={aliasName => {
                  removeWatchedAlias(aliasName);
                }}
                onSetReplyAlias={(aliasName, replyAlias) => {
                  const didSet = setLinkedReplyAlias(aliasName, replyAlias);
                  dispatch(
                    setNotification({
                      msg: didSet
                        ? `Reply alias linked for ${aliasName}`
                        : "Reply alias is invalid or matches the inbox alias",
                      names: didSet ? [aliasName] : undefined,
                      alertType: didSet ? "success" : "info",
                    })
                  );
                }}
                onClearReplyAlias={aliasName => {
                  clearLinkedReplyAlias(aliasName);
                }}
                onRunAliasScan={runAliasScan}
                onCancelAliasScan={cancelAliasScan}
                hasScanCheckpoint={aliasScanCheckpointTimestamp > 0}
                scanCheckpointTimestamp={aliasScanCheckpointTimestamp}
                scanState={{
                  isRunning: isAliasScanRunning,
                  isCancelRequested: isAliasScanCancelRequested,
                  phase: aliasScanPhase,
                  scannedCount: aliasScanScannedCount,
                  totalCount: aliasScanTotalCount,
                  discoveredCount: aliasScanDiscoveredCount,
                  statusMessage: aliasScanStatusMessage,
                  paging: aliasScanPaging,
                }}
              />
              </React.Suspense>
            ) : (
              renderAuthenticationPrompt("Aliases")
            )}
          </Box>
        </PaneScroll>
      </>
    );
  }

  // ---- navigation ----------------------------------------------------------
  const rail = (
    <Rail
      items={sidebarItems}
      activeItemId={activeSidebarItem}
      onSelect={onSelectSidebarItem}
      avatarUrlByName={avatarUrlByNameLowercase}
      groupAvatarUrlById={groupAvatarUrlById}
      onOpenSettings={isDesktopLayout ? openSettings : undefined}
      version={packageJson.version}
      onClose={isDesktopLayout ? undefined : closeRail}
      onHideInboxName={hideInboxName}
      onShowInboxName={showInboxName}
    />
  );

  const bottomNav = (
    <BottomNav
      items={[
        { id: "inbox", label: "Inbox", icon: <InboxOutlinedIcon />, badge: unreadCounts.inbox || undefined },
        { id: "sent", label: "Sent", icon: <SendOutlinedIcon /> },
        ...(showGroupThreads
          ? [{ id: "threads", label: "Threads", icon: <ForumOutlinedIcon />, badge: Object.values(threadUnreadByGroup || {}).reduce((sum, n) => sum + (n || 0), 0) || undefined }]
          : []),
        { id: "aliases", label: "Aliases", icon: <AlternateEmailOutlinedIcon />, badge: unreadCounts.aliases || undefined },
        { id: "menu", label: "Menu", icon: <MenuIcon /> },
      ]}
      activeId={isComposeView ? null : activeMailboxItem}
      onSelect={id => {
        if (id === "menu") {
          setRailOpen(true);
          return;
        }
        onSelectSidebarItem(id);
      }}
    />
  );

  return (
    <MailShell
      mode={layoutMode}
      rail={rail}
      railOpen={railOpen}
      onRailOpenChange={setRailOpen}
      bottomNav={bottomNav}
      fab={<ComposeFab onClick={() => onSelectSidebarItem("compose")} />}
      banner={
        isMailBootstrapLoading ? (
          <LoadingBanner text="Fetching mail…" />
        ) : stateLoadFailure ? (
          <NoticeBanner
            text={publishedStateLoadFailureMessage(stateLoadFailure)}
            actionLabel="Try again"
            onAction={retryPublishedStateLoad}
            busy={isLoadingQdnState}
            busyLabel="Trying…"
            onDismiss={dismissStateLoadFailure}
          />
        ) : null
      }
      list={listPane}
      reading={threadReadingPane ?? readingPane ?? conversationPane}
      readingOpen={isReadingOpen || isOpeningMessage || isThreadReadingOpen || isConversationOpen}
      wide={wide}
      wideKeepsChrome={wideKeepsChrome}
      paneWidthsAccount={typeof user?.address === "string" ? user.address : ""}
      overlays={
        <>
          <LoadPublishedStateModal />
          <PublishStateConfirmModal />
          <ReplacePublishedStateModal />
          {conversationViewOn && hasAuthenticatedIdentity && (
            <React.Suspense fallback={null}>
              <ConversationSync
                address={user?.address || ""}
                inboxRows={combinedInboxMessages}
                archived={archived}
                onArchive={archiveMessages}
                onUnarchive={unarchiveMessages}
                ownNames={ownedNameCandidates}
                sentNames={allMailSentNames}
                openedMessages={hashMapMailMessages}
              />
            </React.Suspense>
          )}
          {shortcutsHelpOpen && (
            <React.Suspense fallback={null}>
              <ShortcutsHelpDialog
                open={shortcutsHelpOpen}
                onClose={() => setShortcutsHelpOpen(false)}
                hiddenActions={showGroupThreads ? undefined : HIDDEN_WITHOUT_THREADS}
              />
            </React.Suspense>
          )}
          {hasAuthenticatedIdentity && isInboxViewActive && run && (
            <React.Suspense fallback={null}>
              <MailTour run={run} onDone={handleTourDone} />
            </React.Suspense>
          )}
        </>
      }
    />
  );
};
