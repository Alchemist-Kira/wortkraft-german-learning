import type {
  TranscriptSegment,
  TranscriptTimingSource,
  TranscriptWord,
} from '../types/youtube';

export interface Json3Seg {
  utf8?: string;
  tOffsetMs?: number;
  acAsrConf?: number;
}

export interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  id?: number;
  wpWinPosId?: number;
  wsWinStyleId?: number;
  wWinId?: number;
  aAppend?: number;
  segs?: Json3Seg[];
}

export interface Json3Transcript {
  wireMagic?: string;
  events?: Json3Event[];
}

export interface RawCaptionSegmentToken {
  text: string;
  tOffsetMs?: number;
}

export interface RawCaptionCue {
  startMs: number;
  durationMs?: number;
  hasWordOffsets: boolean;
  segs: RawCaptionSegmentToken[];
}

export interface EnglishCue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface ParsedTranscriptTiming {
  timingSource: TranscriptTimingSource;
  segments: TranscriptSegment[];
  flatWords: TranscriptWord[];
}

export interface ActivePlaybackPosition {
  segmentIndex: number;
  wordIndex: number;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '\u2013',
  mdash: '\u2014',
  lsquo: '\u2018',
  rsquo: '\u2019',
  sbquo: '\u201A',
  ldquo: '\u201C',
  rdquo: '\u201D',
  bdquo: '\u201E',
  lsaquo: '\u2039',
  rsaquo: '\u203A',
  laquo: '\u00AB',
  raquo: '\u00BB',
  hellip: '\u2026',
  euro: '\u20AC',
  auml: '\u00E4',
  ouml: '\u00F6',
  uuml: '\u00FC',
  Auml: '\u00C4',
  Ouml: '\u00D6',
  Uuml: '\u00DC',
  szlig: '\u00DF',
  eacute: '\u00E9',
  egrave: '\u00E8',
  agrave: '\u00E0',
  ccedil: '\u00E7',
  copy: '\u00A9',
  reg: '\u00AE',
  trade: '\u2122',
  deg: '\u00B0',
  middot: '\u00B7',
  bull: '\u2022',
};

const ENTITY_REGEX = /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g;
const EDGE_PUNCT_REGEX =
  /^[\s"'„“”‚‘’«»‹›()[\]{}.,!?;:…–—-]+|[\s"'„“”‚‘’«»‹›()[\]{}.,!?;:…–—-]+$/g;
const NON_SPEECH_REGEX =
  /^(?:(?:\[[^\]]+\]|\([^)]+\)|\*[^*]+\*|[♪♫][^♪♫]*[♪♫]|[♪♫]+)\s*)+$/;
const TERMINAL_SENTENCE_REGEX = /[.!?…]["'”’»›)\]]*$/;
const SPACE_BEFORE_PUNCT_REGEX = /^[–—-]+$/;

export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input;
  return input.replace(ENTITY_REGEX, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const cp = Number.parseInt(entity.slice(2), 16);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
        return String.fromCodePoint(cp);
      }
      return full;
    }
    if (entity.startsWith('#')) {
      const cp = Number.parseInt(entity.slice(1), 10);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
        return String.fromCodePoint(cp);
      }
      return full;
    }
    return NAMED_HTML_ENTITIES[entity] ?? full;
  });
}

export function cleanWordToken(raw: string): string {
  return raw.replace(EDGE_PUNCT_REGEX, '');
}

export function isNonSpeechCueText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return NON_SPEECH_REGEX.test(trimmed);
}

function stripInlineXmlTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, '');
}

function parseAttrValue(attrs: string, name: string): string | undefined {
  const regex = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = regex.exec(attrs);
  if (!match) return undefined;
  return match[1] ?? match[2];
}

function normalizeCueWhitespace(text: string): string {
  return text.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Parses YouTube `json3` caption payload (string or parsed object) into RawCaptionCue[].
 */
export function parseJson3Events(input: string | Json3Transcript): RawCaptionCue[] {
  let data: Json3Transcript;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return [];
    try {
      data = JSON.parse(trimmed) as Json3Transcript;
    } catch {
      return [];
    }
  } else {
    data = input;
  }

  if (!data || typeof data !== 'object' || !Array.isArray(data.events)) {
    return [];
  }

  const cues: RawCaptionCue[] = [];
  for (const ev of data.events) {
    if (!ev || typeof ev.tStartMs !== 'number' || !Number.isFinite(ev.tStartMs)) {
      continue;
    }
    if (!Array.isArray(ev.segs) || ev.segs.length === 0) {
      continue;
    }

    const startMs = Math.max(0, Math.round(ev.tStartMs));
    const durationMs =
      typeof ev.dDurationMs === 'number' &&
      Number.isFinite(ev.dDurationMs) &&
      ev.dDurationMs > 0
        ? Math.round(ev.dDurationMs)
        : undefined;

    const segs: RawCaptionSegmentToken[] = [];
    let anyExplicitOffset = false;

    for (let i = 0; i < ev.segs.length; i += 1) {
      const seg = ev.segs[i];
      if (!seg || typeof seg.utf8 !== 'string') continue;

      const text = decodeHtmlEntities(seg.utf8);
      if (text.trim().length === 0) continue;

      const hasOffset =
        typeof seg.tOffsetMs === 'number' && Number.isFinite(seg.tOffsetMs);
      if (i > 0 && hasOffset) {
        anyExplicitOffset = true;
      }

      segs.push({
        text,
        tOffsetMs: hasOffset ? Math.max(0, Math.round(seg.tOffsetMs as number)) : undefined,
      });
    }

    if (segs.length === 0) continue;

    // A cue has genuine word-level timing if it has multiple segs with offset markers,
    // or a single seg with an explicit offset > 0 paired with other segs.
    const hasWordOffsets =
      segs.length > 1 &&
      (anyExplicitOffset ||
        segs.some((s) => typeof s.tOffsetMs === 'number' && s.tOffsetMs > 0));

    cues.push({
      startMs,
      ...(durationMs !== undefined ? { durationMs } : {}),
      hasWordOffsets,
      segs,
    });
  }

  return cues;
}

/**
 * Parses YouTube `srv3` XML (`<p t="ms" d="ms"><s>...</s></p>`) without DOMParser.
 */
export function parseSrv3Xml(xml: string): RawCaptionCue[] {
  if (!xml || !xml.trim()) return [];

  const cues: RawCaptionCue[] = [];
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(xml)) !== null) {
    const attrs = pMatch[1] ?? '';
    const inner = pMatch[2] ?? '';

    const tRaw = parseAttrValue(attrs, 't');
    if (tRaw === undefined) continue;
    const tNum = Number.parseFloat(tRaw);
    if (!Number.isFinite(tNum)) continue;
    const startMs = Math.max(0, Math.round(tNum));

    const dRaw = parseAttrValue(attrs, 'd');
    const dNum = dRaw !== undefined ? Number.parseFloat(dRaw) : Number.NaN;
    const durationMs =
      Number.isFinite(dNum) && dNum > 0 ? Math.round(dNum) : undefined;

    const sRegex = /<s\b([^>]*)>([\s\S]*?)<\/s>/gi;
    const segs: RawCaptionSegmentToken[] = [];
    let sMatch: RegExpExecArray | null;
    let foundSTags = false;
    let anyExplicitOffset = false;

    while ((sMatch = sRegex.exec(inner)) !== null) {
      foundSTags = true;
      const sAttrs = sMatch[1] ?? '';
      const sText = decodeHtmlEntities(stripInlineXmlTags(sMatch[2] ?? ''));
      if (sText.trim().length === 0) continue;

      const sTRaw = parseAttrValue(sAttrs, 't');
      const sTNum = sTRaw !== undefined ? Number.parseFloat(sTRaw) : Number.NaN;
      const hasOffset = Number.isFinite(sTNum);
      if (segs.length > 0 && hasOffset) {
        anyExplicitOffset = true;
      }

      segs.push({
        text: sText,
        tOffsetMs: hasOffset ? Math.max(0, Math.round(sTNum)) : undefined,
      });
    }

    if (!foundSTags) {
      const plain = normalizeCueWhitespace(
        decodeHtmlEntities(stripInlineXmlTags(inner)),
      );
      if (!plain) continue;
      segs.push({ text: plain });
    }

    if (segs.length === 0) continue;

    const hasWordOffsets =
      segs.length > 1 &&
      (anyExplicitOffset ||
        segs.some((s) => typeof s.tOffsetMs === 'number' && s.tOffsetMs > 0));

    cues.push({
      startMs,
      ...(durationMs !== undefined ? { durationMs } : {}),
      hasWordOffsets,
      segs,
    });
  }

  return cues;
}

/**
 * Parses classic YouTube `timedtext` XML (`<text start="sec" dur="sec">...</text>`)
 * without DOMParser.
 */
export function parseTimedTextXml(xml: string): RawCaptionCue[] {
  if (!xml || !xml.trim()) return [];

  const cues: RawCaptionCue[] = [];
  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;

  while ((match = textRegex.exec(xml)) !== null) {
    const attrs = match[1] ?? '';
    const inner = match[2] ?? '';

    const startRaw = parseAttrValue(attrs, 'start');
    if (startRaw === undefined) continue;
    const startSec = Number.parseFloat(startRaw);
    if (!Number.isFinite(startSec)) continue;
    const startMs = Math.max(0, Math.round(startSec * 1000));

    const durRaw = parseAttrValue(attrs, 'dur');
    const durSec = durRaw !== undefined ? Number.parseFloat(durRaw) : Number.NaN;
    const durationMs =
      Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec * 1000) : undefined;

    const text = normalizeCueWhitespace(
      decodeHtmlEntities(stripInlineXmlTags(inner)),
    );
    if (!text) continue;

    cues.push({
      startMs,
      ...(durationMs !== undefined ? { durationMs } : {}),
      hasWordOffsets: false,
      segs: [{ text }],
    });
  }

  return cues;
}

/**
 * Parses an English XML (`srv3` or `timedtext`) or `json3` caption payload
 * into flat EnglishCue entries for segment alignment.
 */
export function parseEnglishCues(rawPayload: string): EnglishCue[] {
  const trimmed = rawPayload.trim();
  if (!trimmed) return [];

  let rawCues: RawCaptionCue[];
  if (trimmed.startsWith('{')) {
    rawCues = parseJson3Events(trimmed);
  } else if (/<p\b/i.test(trimmed)) {
    rawCues = parseSrv3Xml(trimmed);
  } else {
    rawCues = parseTimedTextXml(trimmed);
  }

  const sorted = [...rawCues].sort((a, b) => a.startMs - b.startMs);
  const result: EnglishCue[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const cue = sorted[i];
    const joined = normalizeCueWhitespace(cue.segs.map((s) => s.text).join(' '));
    if (!joined) continue;

    const nextStart = i + 1 < sorted.length ? sorted[i + 1].startMs : undefined;
    const fallbackDur =
      nextStart !== undefined && nextStart > cue.startMs
        ? Math.min(4000, nextStart - cue.startMs)
        : 2500;
    const dur = cue.durationMs ?? fallbackDur;
    const endMs = Math.max(cue.startMs + 1, cue.startMs + dur);

    result.push({
      startMs: cue.startMs,
      endMs,
      text: joined,
    });
  }

  return result;
}

interface InternalWord {
  text: string;
  cleanWord: string;
  startMs: number;
  rawEndMs: number;
  isPunctuationOnly?: boolean;
  cueIndex: number;
  isNonSpeechCue: boolean;
}

function computeWordWeight(text: string, clean: string): number {
  const effective = clean || text;
  const syllables = (effective.match(/[aeiouyäöü]+/gi) ?? []).length || 1;
  let pauseMs = 0;
  if (/[,;:]$/.test(text)) pauseMs = 160;
  else if (/[.!?…]$/.test(text)) pauseMs = 280;
  return 95 + syllables * 145 + Math.max(1, effective.length) * 22 + pauseMs;
}

interface TokenWithRawOffset {
  text: string;
  cleanWord: string;
  rawOffsetMs?: number;
  isPunctuationOnly?: boolean;
}

function tokenizeCueSegments(
  cue: RawCaptionCue,
  isNonSpeech: boolean,
): TokenWithRawOffset[] {
  if (isNonSpeech) {
    const joined = normalizeCueWhitespace(cue.segs.map((s) => s.text).join(' '));
    return [
      {
        text: joined,
        cleanWord: cleanWordToken(joined),
        rawOffsetMs: cue.segs[0]?.tOffsetMs ?? 0,
      },
    ];
  }

  const tokens: TokenWithRawOffset[] = [];

  for (let sIdx = 0; sIdx < cue.segs.length; sIdx += 1) {
    const seg = cue.segs[sIdx];
    const segOffset = seg.tOffsetMs ?? (sIdx === 0 ? 0 : undefined);
    const parts = seg.text.match(/\S+/g);
    if (!parts) continue;

    for (const part of parts) {
      const clean = cleanWordToken(part);
      const isPunctOnly = clean.length === 0 && !isNonSpeechCueText(part);

      if (isPunctOnly && tokens.length > 0) {
        const prev = tokens[tokens.length - 1];
        const joiner = SPACE_BEFORE_PUNCT_REGEX.test(part) ? ' ' : '';
        prev.text = `${prev.text}${joiner}${part}`;
        continue;
      }

      tokens.push({
        text: part,
        cleanWord: clean,
        rawOffsetMs: segOffset,
        ...(isPunctOnly ? { isPunctuationOnly: true } : {}),
      });
    }
  }

  return tokens;
}

function distributeWeightedWindow(
  tokens: TokenWithRawOffset[],
  startIdx: number,
  endIdxInclusive: number,
  windowStartMs: number,
  windowEndMs: number,
): number[] {
  const count = endIdxInclusive - startIdx + 1;
  const safeEnd = Math.max(windowStartMs + count, windowEndMs);
  const totalSpan = safeEnd - windowStartMs;

  const weights: number[] = [];
  let totalWeight = 0;
  for (let i = startIdx; i <= endIdxInclusive; i += 1) {
    const w = computeWordWeight(tokens[i].text, tokens[i].cleanWord);
    weights.push(w);
    totalWeight += w;
  }

  const minFloor = Math.max(1, Math.min(80, Math.floor(totalSpan / count)));
  const remaining = Math.max(0, totalSpan - minFloor * count);

  const starts: number[] = [];
  let cursor = windowStartMs;
  for (let k = 0; k < count; k += 1) {
    starts.push(cursor);
    const extra =
      totalWeight > 0 ? Math.round(remaining * (weights[k] / totalWeight)) : 0;
    const step = Math.max(1, minFloor + extra);
    cursor += step;
  }

  // Ensure strictly within [windowStartMs, safeEnd) with monotonic +1 minimum
  for (let k = 1; k < count; k += 1) {
    if (starts[k] <= starts[k - 1]) {
      starts[k] = starts[k - 1] + 1;
    }
  }

  return starts;
}

function resolveCueWords(
  cue: RawCaptionCue,
  cueIndex: number,
  nextCueStartMs: number | undefined,
): InternalWord[] {
  const fullText = normalizeCueWhitespace(cue.segs.map((s) => s.text).join(' '));
  const isNonSpeech = isNonSpeechCueText(fullText);
  const tokens = tokenizeCueSegments(cue, isNonSpeech);
  if (tokens.length === 0) return [];

  let maxExplicitOffset = 0;
  for (const s of cue.segs) {
    if (typeof s.tOffsetMs === 'number' && s.tOffsetMs > maxExplicitOffset) {
      maxExplicitOffset = s.tOffsetMs;
    }
  }
  const estimatedNatural = Math.min(
    5000,
    Math.max(maxExplicitOffset + 600, tokens.length * 450, 900),
  );
  const fallbackDuration =
    nextCueStartMs !== undefined && nextCueStartMs > cue.startMs
      ? Math.min(estimatedNatural, nextCueStartMs - cue.startMs)
      : estimatedNatural;
  const resolvedDuration = cue.durationMs ?? fallbackDuration;
  const cueEndMs = Math.max(cue.startMs + tokens.length, cue.startMs + resolvedDuration);

  const result: InternalWord[] = [];

  if (cue.hasWordOffsets && !isNonSpeech) {
    // Fill any missing rawOffsetMs conservatively from previous token
    const rawStarts: number[] = [];
    let lastRaw = cue.startMs;
    for (let i = 0; i < tokens.length; i += 1) {
      const offset = tokens[i].rawOffsetMs;
      const candidate =
        offset !== undefined ? cue.startMs + offset : lastRaw;
      rawStarts.push(Math.max(cue.startMs, candidate));
      lastRaw = rawStarts[i];
    }

    // Subdivide colliding or non-increasing timestamps proportionally
    const resolvedStarts = new Array<number>(tokens.length);
    let i = 0;
    while (i < tokens.length) {
      const runStart =
        i > 0 ? Math.max(rawStarts[i], resolvedStarts[i - 1] + 1) : rawStarts[i];
      let j = i;
      while (j + 1 < tokens.length && rawStarts[j + 1] <= rawStarts[i]) {
        j += 1;
      }

      if (i === j) {
        resolvedStarts[i] = runStart;
      } else {
        let windowEnd: number;
        if (j + 1 < tokens.length && rawStarts[j + 1] > runStart) {
          windowEnd = rawStarts[j + 1];
        } else {
          const cap =
            nextCueStartMs !== undefined && nextCueStartMs > runStart
              ? Math.min(cueEndMs, nextCueStartMs)
              : cueEndMs;
          windowEnd = Math.max(runStart + (j - i + 1) * 120, cap);
        }

        const distributed = distributeWeightedWindow(
          tokens,
          i,
          j,
          runStart,
          windowEnd,
        );
        for (let k = 0; k < distributed.length; k += 1) {
          resolvedStarts[i + k] = distributed[k];
        }
      }
      i = j + 1;
    }

    for (let k = 0; k < tokens.length; k += 1) {
      const startMs = resolvedStarts[k];
      const rawEndMs =
        k + 1 < tokens.length
          ? Math.max(startMs + 1, resolvedStarts[k + 1])
          : Math.max(startMs + 150, cueEndMs);

      result.push({
        text: tokens[k].text,
        cleanWord: tokens[k].cleanWord,
        startMs,
        rawEndMs,
        ...(tokens[k].isPunctuationOnly ? { isPunctuationOnly: true } : {}),
        cueIndex,
        isNonSpeechCue: isNonSpeech,
      });
    }
  } else {
    // Phrase-to-word proportional estimation
    const effectiveEnd =
      nextCueStartMs !== undefined && nextCueStartMs > cue.startMs
        ? Math.max(cue.startMs + tokens.length, Math.min(cueEndMs, nextCueStartMs))
        : cueEndMs;

    const starts = distributeWeightedWindow(
      tokens,
      0,
      tokens.length - 1,
      cue.startMs,
      effectiveEnd,
    );

    for (let k = 0; k < tokens.length; k += 1) {
      const startMs = starts[k];
      const rawEndMs =
        k + 1 < tokens.length
          ? Math.max(startMs + 1, starts[k + 1])
          : Math.max(startMs + 150, effectiveEnd);

      result.push({
        text: tokens[k].text,
        cleanWord: tokens[k].cleanWord,
        startMs,
        rawEndMs,
        ...(tokens[k].isPunctuationOnly ? { isPunctuationOnly: true } : {}),
        cueIndex,
        isNonSpeechCue: isNonSpeech,
      });
    }
  }

  return result;
}

/**
 * Aligns English translation cues to merged German TranscriptSegments.
 * Each English cue is assigned to the single German segment with greatest
 * temporal overlap (tie-breaking by cue midpoint proximity).
 */
export function alignEnglishCues(
  segments: TranscriptSegment[],
  englishCues: EnglishCue[],
): TranscriptSegment[] {
  if (segments.length === 0 || englishCues.length === 0) {
    return segments;
  }

  const buckets = new Map<number, string[]>();
  const sortedEnglish = [...englishCues]
    .filter((c) => c.text.trim().length > 0)
    .sort((a, b) => a.startMs - b.startMs);

  for (const cue of sortedEnglish) {
    const cStart = cue.startMs;
    const cEnd = Math.max(cue.startMs + 1, cue.endMs);
    const cMid = (cStart + cEnd) / 2;

    let bestSegIdx = -1;
    let bestOverlap = 0;
    let bestMidDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const overlap = Math.max(
        0,
        Math.min(seg.endMs, cEnd) - Math.max(seg.startMs, cStart),
      );
      if (overlap <= 0) continue;

      const sMid = (seg.startMs + seg.endMs) / 2;
      const midDist = Math.abs(sMid - cMid);

      if (
        overlap > bestOverlap ||
        (overlap === bestOverlap && midDist < bestMidDist)
      ) {
        bestOverlap = overlap;
        bestMidDist = midDist;
        bestSegIdx = i;
      }
    }

    // Minor inter-segment gap fallback (<= 500ms) when there is no overlap
    if (bestSegIdx === -1) {
      let minGap = 500;
      for (let i = 0; i < segments.length; i += 1) {
        const seg = segments[i];
        const gap = Math.max(seg.startMs - cEnd, cStart - seg.endMs, 0);
        const sMid = (seg.startMs + seg.endMs) / 2;
        const midDist = Math.abs(sMid - cMid);
        if (gap < minGap || (gap === minGap && midDist < bestMidDist)) {
          minGap = gap;
          bestMidDist = midDist;
          bestSegIdx = i;
        }
      }
    }

    if (bestSegIdx !== -1) {
      const existing = buckets.get(bestSegIdx);
      if (existing) {
        existing.push(cue.text.trim());
      } else {
        buckets.set(bestSegIdx, [cue.text.trim()]);
      }
    }
  }

  return segments.map((seg, idx) => {
    const lines = buckets.get(idx);
    if (!lines || lines.length === 0) return seg;
    return {
      ...seg,
      englishText: lines.join(' '),
    };
  });
}

/**
 * Builds normalized, strictly monotonic TranscriptSegments and flatWords
 * from raw caption cues.
 */
export function buildTranscriptFromCues(
  rawCues: RawCaptionCue[],
  options: {
    isAutoGenerated: boolean;
    englishCues?: EnglishCue[];
  },
): ParsedTranscriptTiming {
  if (rawCues.length === 0) {
    return {
      timingSource: options.isAutoGenerated ? 'word' : 'estimated',
      segments: [],
      flatWords: [],
    };
  }

  const sortedCues = [...rawCues].sort((a, b) => a.startMs - b.startMs);
  const anyWordOffsets = sortedCues.some((c) => c.hasWordOffsets);
  const timingSource: TranscriptTimingSource = anyWordOffsets ? 'word' : 'estimated';

  const internalWords: InternalWord[] = [];
  for (let i = 0; i < sortedCues.length; i += 1) {
    const nextStart = i + 1 < sortedCues.length ? sortedCues[i + 1].startMs : undefined;
    const words = resolveCueWords(sortedCues[i], i, nextStart);
    for (const w of words) {
      // Attach cross-cue standalone punctuation to preceding word if applicable
      if (
        w.isPunctuationOnly &&
        internalWords.length > 0 &&
        !internalWords[internalWords.length - 1].isNonSpeechCue
      ) {
        const prev = internalWords[internalWords.length - 1];
        const joiner = SPACE_BEFORE_PUNCT_REGEX.test(w.text) ? ' ' : '';
        prev.text = `${prev.text}${joiner}${w.text}`;
        continue;
      }
      internalWords.push(w);
    }
  }

  if (internalWords.length === 0) {
    return { timingSource, segments: [], flatWords: [] };
  }

  // Enforce strict global monotonicity:
  // w[i].startMs < w[i].endMs <= w[i+1].startMs and endMs >= startMs + 1
  for (let i = 1; i < internalWords.length; i += 1) {
    if (internalWords[i].startMs <= internalWords[i - 1].startMs) {
      internalWords[i].startMs = internalWords[i - 1].startMs + 1;
    }
  }

  const finalizedEnds = new Array<number>(internalWords.length);
  for (let i = 0; i < internalWords.length; i += 1) {
    const startMs = internalWords[i].startMs;
    const cappedTail = Math.max(startMs + 150, internalWords[i].rawEndMs);
    if (i + 1 < internalWords.length) {
      finalizedEnds[i] = Math.min(internalWords[i + 1].startMs, cappedTail);
    } else {
      finalizedEnds[i] = cappedTail;
    }
  }

  // Group into natural segments:
  // - Manual captions preserve cue boundaries.
  // - Auto-generated ASR captions group rolling cues into natural clauses/sentences.
  const groups: number[][] = [];
  let currentGroup: number[] = [];

  for (let i = 0; i < internalWords.length; i += 1) {
    const w = internalWords[i];

    if (currentGroup.length === 0) {
      currentGroup.push(i);
      continue;
    }

    const prevIdx = currentGroup[currentGroup.length - 1];
    const prev = internalWords[prevIdx];
    const prevEnd = finalizedEnds[prevIdx];

    let shouldBreak = false;
    if (!options.isAutoGenerated) {
      shouldBreak = w.cueIndex !== prev.cueIndex;
    } else {
      const gapMs = w.startMs - prevEnd;
      if (
        prev.isNonSpeechCue !== w.isNonSpeechCue ||
        prev.isNonSpeechCue ||
        TERMINAL_SENTENCE_REGEX.test(prev.text) ||
        gapMs > 1100 ||
        currentGroup.length >= 15
      ) {
        shouldBreak = true;
      }
    }

    if (shouldBreak) {
      groups.push(currentGroup);
      currentGroup = [i];
    } else {
      currentGroup.push(i);
    }
  }
  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }

  const flatWords: TranscriptWord[] = [];
  let segments: TranscriptSegment[] = groups.map((wordIndices, segIdx) => {
    const segWords: TranscriptWord[] = wordIndices.map((globalIdx) => {
      const raw = internalWords[globalIdx];
      const wordIndex = flatWords.length;
      const tw: TranscriptWord = {
        id: `w-${segIdx}-${wordIndex}`,
        index: wordIndex,
        segmentIndex: segIdx,
        text: raw.text,
        cleanWord: raw.cleanWord,
        startMs: raw.startMs,
        endMs: finalizedEnds[globalIdx],
        ...(raw.isPunctuationOnly ? { isPunctuationOnly: true } : {}),
      };
      flatWords.push(tw);
      return tw;
    });

    const isNonSpeech = wordIndices.every(
      (idx) => internalWords[idx].isNonSpeechCue,
    );

    return {
      index: segIdx,
      startMs: segWords[0].startMs,
      endMs: segWords[segWords.length - 1].endMs,
      text: segWords.map((w) => w.text).join(' '),
      ...(isNonSpeech ? { isNonSpeech: true } : {}),
      words: segWords,
    };
  });

  if (options.englishCues && options.englishCues.length > 0) {
    segments = alignEnglishCues(segments, options.englishCues);
  }

  return {
    timingSource,
    segments,
    flatWords,
  };
}

/**
 * Convenience wrapper that auto-detects json3, srv3 XML, or timedtext XML
 * and produces normalized TranscriptSegments & flatWords.
 */
export function parseYouTubeCaptions(
  rawPayload: string | Json3Transcript,
  options: {
    isAutoGenerated: boolean;
    englishPayload?: string;
  },
): ParsedTranscriptTiming {
  let cues: RawCaptionCue[];
  if (typeof rawPayload !== 'string') {
    cues = parseJson3Events(rawPayload);
  } else {
    const trimmed = rawPayload.trim();
    if (!trimmed) {
      cues = [];
    } else if (trimmed.startsWith('{')) {
      cues = parseJson3Events(trimmed);
    } else if (/<p\b/i.test(trimmed)) {
      cues = parseSrv3Xml(trimmed);
    } else {
      cues = parseTimedTextXml(trimmed);
    }
  }

  const englishCues = options.englishPayload
    ? parseEnglishCues(options.englishPayload)
    : undefined;

  return buildTranscriptFromCues(cues, {
    isAutoGenerated: options.isAutoGenerated,
    englishCues,
  });
}

/**
 * O(log N) binary search resolving the active segment index and word index
 * for a given playback time in milliseconds. Pass `out` to reuse an object
 * for zero allocations inside a requestAnimationFrame loop.
 */
export function findActivePlaybackPosition(
  segments: readonly TranscriptSegment[],
  flatWords: readonly TranscriptWord[],
  timeMs: number,
  out?: ActivePlaybackPosition,
): ActivePlaybackPosition {
  const target: ActivePlaybackPosition = out ?? {
    segmentIndex: -1,
    wordIndex: -1,
  };

  if (
    !Number.isFinite(timeMs) ||
    flatWords.length === 0 ||
    segments.length === 0 ||
    timeMs < flatWords[0].startMs ||
    timeMs >= flatWords[flatWords.length - 1].endMs
  ) {
    target.segmentIndex = -1;
    target.wordIndex = -1;
    return target;
  }

  // Binary search flatWords for largest index where word.startMs <= timeMs
  let lo = 0;
  let hi = flatWords.length - 1;
  let wordCand = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (flatWords[mid].startMs <= timeMs) {
      wordCand = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (wordCand !== -1 && timeMs < flatWords[wordCand].endMs) {
    target.segmentIndex = flatWords[wordCand].segmentIndex;
    target.wordIndex = wordCand;
    return target;
  }

  // In a silence gap: check via O(log S) whether timeMs falls within a segment span
  let sLo = 0;
  let sHi = segments.length - 1;
  let segCand = -1;

  while (sLo <= sHi) {
    const mid = (sLo + sHi) >>> 1;
    if (segments[mid].startMs <= timeMs) {
      segCand = mid;
      sLo = mid + 1;
    } else {
      sHi = mid - 1;
    }
  }

  target.wordIndex = -1;
  target.segmentIndex =
    segCand !== -1 && timeMs < segments[segCand].endMs ? segCand : -1;
  return target;
}
