const AUTO_APPLY_QDN_STATE_STORAGE_PREFIX = "qmail_auto_apply_qdn_state_";

const normalizeAddress = (address?: string | null): string => {
  return typeof address === "string" ? address.trim().toLowerCase() : "";
};

export const getAutoApplyQdnStateStorageKey = (
  address?: string | null
): string => {
  const normalizedAddress = normalizeAddress(address);
  return normalizedAddress
    ? `${AUTO_APPLY_QDN_STATE_STORAGE_PREFIX}${normalizedAddress}`
    : "";
};

/**
 * Settings → Sync → "Always fetch and apply published mail state". On by
 * default: only an account that switched it off (a stored `false`, from
 * Settings here or the 3.x menu) is asked first.
 */
export const readAutoApplyQdnState = (address?: string | null): boolean => {
  const storageKey = getAutoApplyQdnStateStorageKey(address);
  if (!storageKey) return false;

  try {
    const rawValue = localStorage.getItem(storageKey);
    if (rawValue === null) return true;
    return JSON.parse(rawValue) !== false;
  } catch {
    return true;
  }
};

export const writeAutoApplyQdnState = (
  address?: string | null,
  value?: boolean
): void => {
  const storageKey = getAutoApplyQdnStateStorageKey(address);
  if (!storageKey) return;

  try {
    localStorage.setItem(storageKey, JSON.stringify(Boolean(value)));
  } catch {
    // Ignore storage failures.
  }
};
