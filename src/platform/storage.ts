import {
  SAVED_PATTERNS_SCHEMA_VERSION,
  validateSavedPatternsEnvelope,
  type SavedPatternsEnvelope,
} from "../domain/saved-pattern";

const PATTERNS_KEY = "savedPatterns";
const FILTER_KEY = "hideViewed";
export const EMPTY_PATTERNS: SavedPatternsEnvelope = {
  version: SAVED_PATTERNS_SCHEMA_VERSION,
  patterns: [],
};

export async function loadPatterns(): Promise<SavedPatternsEnvelope> {
  const stored = await chrome.storage.sync.get(PATTERNS_KEY);
  if (stored[PATTERNS_KEY] === undefined) return EMPTY_PATTERNS;
  const result = validateSavedPatternsEnvelope(stored[PATTERNS_KEY]);
  if (!result.ok) throw new Error(result.error);
  return result.envelope;
}
export async function savePatterns(
  envelope: SavedPatternsEnvelope,
): Promise<void> {
  await chrome.storage.sync.set({ [PATTERNS_KEY]: envelope });
}
export async function loadHideViewed(): Promise<boolean> {
  const result = await chrome.storage.sync.get(FILTER_KEY);
  return result[FILTER_KEY] === true;
}
export async function saveHideViewed(value: boolean): Promise<void> {
  await chrome.storage.sync.set({ [FILTER_KEY]: value });
}
export { FILTER_KEY, PATTERNS_KEY };
