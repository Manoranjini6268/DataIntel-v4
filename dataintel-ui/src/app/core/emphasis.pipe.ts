import { Pipe, PipeTransform } from '@angular/core';

/** A piece of answer text: the key words the answer marked, inline code, or the plain text around them. */
export interface EmphasisSegment {
  text: string;
  strong: boolean;
  code?: boolean;
}

const INLINE_CODE = /`([^`\n]+)`/g;

// CDMP's emphasis rules: **pairs** at word edges are highlights; asterisks inside data stay.
const MARKED = /(?<![\p{L}\p{N}_*])\*\*(?=[^\s*])((?:[^*\n]|\*(?!\*))*?[^\s*])\*\*(?![\p{L}\p{N}_*])/gu;
const UNPAIRED_MARKER = /(?<![\p{L}\p{N}_*])\*\*(?=[^\s*])|(?<![\p{L}\p{N}_*])\*\*$|(?<=[^\s*])\*\*(?![\p{L}\p{N}_*])/gu;

export function emphasisSegments(text: string): EmphasisSegment[] {
  if (!text) return [];
  // `code` is literal: no emphasis inside it.
  if (text.includes('`')) {
    const segments: EmphasisSegment[] = [];
    let at = 0;
    for (const match of text.matchAll(INLINE_CODE)) {
      segments.push(...strongSegments(text.slice(at, match.index)));
      segments.push({ text: match[1], strong: false, code: true });
      at = (match.index ?? 0) + match[0].length;
    }
    segments.push(...strongSegments(text.slice(at)));
    return segments;
  }
  return strongSegments(text);
}

function strongSegments(text: string): EmphasisSegment[] {
  if (!text) return [];
  const segments: EmphasisSegment[] = [];
  const plain = (piece: string): void => {
    const cleaned = piece.replace(UNPAIRED_MARKER, '');
    if (cleaned) segments.push({ text: cleaned, strong: false });
  };
  let at = 0;
  for (const match of text.matchAll(MARKED)) {
    plain(text.slice(at, match.index));
    segments.push({ text: match[1], strong: true });
    at = (match.index ?? 0) + match[0].length;
  }
  plain(text.slice(at));
  return segments;
}

@Pipe({ name: 'emphasis' })
export class EmphasisPipe implements PipeTransform {
  transform(text: string | null | undefined): EmphasisSegment[] {
    return text ? emphasisSegments(text) : [];
  }
}
