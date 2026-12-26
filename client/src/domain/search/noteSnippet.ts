import { normalizeNodeSearchText } from "@/domain/search/nodeLabelSearch";

const MAX_NOTE_SNIPPET_LENGTH = 80;

type OffsetChange = {
  normalizedStart: number;
  normalizedEnd: number;
  originalStart: number;
  originalEnd: number;
};

const combiningMark = new RegExp("^\\p{M}", "u");

export function indexNote(note: string) {
  const normalized = normalizeNodeSearchText(note);
  const changes: OffsetChange[] = [];
  if (note.length <= MAX_NOTE_SNIPPET_LENGTH ||
      (note.toLowerCase() === normalized && note.length === normalized.length)) {
    return { note, normalized, changes };
  }

  // 互換分解後の結合文字、ハングルの中声・終声は直前の文字とまとめる。
  // 書記素単位で分けると、互換字母「ㄱㅏ」などの合成を見落とす。
  let originalStart = 0;
  let normalizedStart = 0;
  function record(originalEnd: number) {
    const part = note.slice(originalStart, originalEnd);
    const length = normalizeNodeSearchText(part).length;
    const normalizedEnd = normalizedStart + length;
    if (part.length !== length) {
      changes.push({ originalStart, originalEnd, normalizedStart, normalizedEnd });
    }
    originalStart = originalEnd;
    normalizedStart = normalizedEnd;
  }

  let offset = 0;
  let previous = "";
  for (const character of note) {
    const decomposed = character.normalize("NFKD");
    const joinsHangul =
      (/[\u1100-\u1112]$/.test(previous) && /^[\u1161-\u1175]/.test(decomposed)) ||
      (/[\u1161-\u1175]$/.test(previous) && /^[\u11a8-\u11c2]/.test(decomposed));
    if (offset > 0 && !combiningMark.test(decomposed) && !joinsHangul) {
      record(offset);
    }
    previous = decomposed;
    offset += character.length;
  }
  record(offset);
  return { note, normalized, changes };
}

function originalOffset(changes: OffsetChange[], position: number, isEnd: boolean) {
  let delta = 0;
  for (const change of changes) {
    if (position <= change.normalizedStart) break;
    if (position < change.normalizedEnd) {
      return isEnd ? change.originalEnd : change.originalStart;
    }
    delta = change.originalEnd - change.normalizedEnd;
  }
  return position + delta;
}

function formatSnippetText(text: string): string {
  return text.replace(/\r\n|\r|\n/g, " ");
}

export function extractNoteSnippet(
  { note, changes }: ReturnType<typeof indexNote>,
  normalizedQuery: string,
  normStart: number,
): string {
  const codePoints = Array.from(note);
  const total = codePoints.length;
  if (total <= MAX_NOTE_SNIPPET_LENGTH) {
    return formatSnippetText(note);
  }

  const normEnd = normStart + normalizedQuery.length;
  const start = originalOffset(changes, normStart, false);
  const end = originalOffset(changes, normEnd, true);
  const matchStart = Array.from(note.slice(0, start)).length;
  const matchEnd = matchStart + Array.from(note.slice(start, end)).length;

  const matchLength = matchEnd - matchStart;
  const bothEllipsisBudget = MAX_NOTE_SNIPPET_LENGTH - 2;
  const singleEllipsisBudget = MAX_NOTE_SNIPPET_LENGTH - 1;

  const contextBefore = Math.floor(
    Math.max(0, bothEllipsisBudget - matchLength) / 2,
  );
  let windowStart = Math.max(0, matchStart - contextBefore);
  let windowEnd: number;

  if (windowStart === 0) {
    windowEnd = Math.min(total, singleEllipsisBudget);
  } else {
    windowEnd = Math.min(total, windowStart + bothEllipsisBudget);
    if (windowEnd === total) {
      windowStart = Math.max(0, total - singleEllipsisBudget);
    }
  }

  const prefix = windowStart > 0 ? "…" : "";
  const suffix = windowEnd < total ? "…" : "";
  const body = formatSnippetText(
    codePoints.slice(windowStart, windowEnd).join(""),
  );
  return `${prefix}${body}${suffix}`;
}
