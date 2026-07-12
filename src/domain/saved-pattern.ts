import { compilePathPattern } from "./pattern";

export const SAVED_PATTERNS_SCHEMA_VERSION = 1 as const;

export interface SavedPattern {
  readonly id: string;
  readonly name: string;
  readonly expression: string;
}

export interface SavedPatternsEnvelope {
  readonly version: typeof SAVED_PATTERNS_SCHEMA_VERSION;
  readonly patterns: readonly SavedPattern[];
}

export type SavedPatternValidation =
  | { readonly ok: true; readonly pattern: SavedPattern }
  | {
      readonly ok: false;
      readonly field: "id" | "name" | "expression";
      readonly error: string;
    };

export function validateSavedPattern(
  candidate: SavedPattern,
  existing: readonly SavedPattern[] = [],
): SavedPatternValidation {
  const id = candidate.id.trim();
  const name = candidate.name.trim();
  const expression = candidate.expression.trim();

  if (!id) return { ok: false, field: "id", error: "Pattern ID is required." };
  if (!name)
    return { ok: false, field: "name", error: "Pattern name is required." };
  if (!expression)
    return {
      ok: false,
      field: "expression",
      error: "Pattern expression is required.",
    };

  const compilation = compilePathPattern(expression);
  if (!compilation.ok)
    return { ok: false, field: "expression", error: compilation.error };

  const duplicate = existing.some(
    (entry) =>
      entry.id !== id && entry.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) {
    return { ok: false, field: "name", error: "Pattern names must be unique." };
  }

  return { ok: true, pattern: { id, name, expression } };
}

export type EnvelopeValidation =
  | { readonly ok: true; readonly envelope: SavedPatternsEnvelope }
  | { readonly ok: false; readonly error: string };

export function validateSavedPatternsEnvelope(
  value: unknown,
): EnvelopeValidation {
  if (!value || typeof value !== "object")
    return { ok: false, error: "Saved patterns are invalid." };
  const record = value as Record<string, unknown>;
  if (record.version !== SAVED_PATTERNS_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported saved-pattern schema version: ${String(record.version)}.`,
    };
  }
  if (!Array.isArray(record.patterns))
    return { ok: false, error: "Saved patterns are invalid." };

  const patterns: SavedPattern[] = [];
  for (const item of record.patterns) {
    if (!item || typeof item !== "object")
      return { ok: false, error: "A saved pattern is invalid." };
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.id !== "string" ||
      typeof entry.name !== "string" ||
      typeof entry.expression !== "string"
    ) {
      return { ok: false, error: "A saved pattern is invalid." };
    }
    const entryId = entry.id;
    if (patterns.some((pattern) => pattern.id === entryId.trim())) {
      return { ok: false, error: "Pattern IDs must be unique." };
    }
    const result = validateSavedPattern(
      { id: entry.id, name: entry.name, expression: entry.expression },
      patterns,
    );
    if (!result.ok) return { ok: false, error: result.error };
    patterns.push(result.pattern);
  }

  return {
    ok: true,
    envelope: { version: SAVED_PATTERNS_SCHEMA_VERSION, patterns },
  };
}
