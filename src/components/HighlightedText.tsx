import type { SpeechBoundary } from '../lib/speech';

interface HighlightedTextProps {
  text: string;
  active: boolean;
  boundary: SpeechBoundary | null;
  charOffset?: number;
}

interface TextSegment {
  value: string;
  start: number;
  end: number;
  isSpace: boolean;
}

function splitSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const regex = /(\S+|\s+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const value = match[0];
    segments.push({
      value,
      start: match.index,
      end: match.index + value.length,
      isSpace: /^\s+$/.test(value),
    });
  }
  return segments;
}

export function HighlightedText({
  text,
  active,
  boundary,
  charOffset = 0,
}: HighlightedTextProps) {
  if (!active || !boundary) {
    return <>{text}</>;
  }

  const localIndex = boundary.charIndex - charOffset;
  if (localIndex < 0 || localIndex >= text.length) {
    return <>{text}</>;
  }

  const segments = splitSegments(text);
  let activeIdx = segments.findIndex(
    (seg) => !seg.isSpace && localIndex >= seg.start && localIndex < seg.end,
  );
  if (activeIdx === -1) {
    activeIdx = segments.findIndex(
      (seg) => !seg.isSpace && seg.start >= localIndex,
    );
  }

  if (activeIdx === -1) {
    return <>{text}</>;
  }

  return (
    <>
      {segments.map((seg, idx) =>
        idx === activeIdx ? (
          <span key={`${seg.start}-${idx}`} className="speech-word-active">
            {seg.value}
          </span>
        ) : (
          <span key={`${seg.start}-${idx}`}>{seg.value}</span>
        ),
      )}
    </>
  );
}
