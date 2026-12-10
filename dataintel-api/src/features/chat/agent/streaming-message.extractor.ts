/**
 * The Datasource Agent answers with a single JSON object, so its token stream is not
 * something a chat bubble can show as it arrives — the first tokens are
 * `{"message": "`, and the closing tokens are chart data. This pulls the growing
 * value of the "message" field out of that partial JSON, one delta at a time, so the
 * UI can type out the answer while the charts and tables are still being written.
 *
 * A turn that drifts off the JSON contract and answers in prose is still an answer
 * (see DatasourceAgentService.parseResponse), so prose streams through verbatim.
 */

/** The escapes JSON defines, mapped to what they stand for. */
const SIMPLE_ESCAPES: Record<string, string> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

/** `\uXXXX` — the marker, plus four hex digits. */
const UNICODE_ESCAPE_LENGTH = 6;

/** The opening quote of the message value, wherever it sits among the fields. */
const MESSAGE_KEY = /"message"\s*:\s*"/;

/**
 * The start of an object or array, or of the fenced block holding one. Anchored, and
 * tested against text that has already been left-trimmed: a brace or backtick further
 * in belongs to the answer — `{segment}` in a sentence, a quoted `column_name` — and
 * matching those would hold a prose turn back forever, since nothing later un-decides
 * it and flush() declines to release text that still looks like structure.
 */
const OBJECT_START = /^[{[`]/;

/**
 * How much text may arrive ahead of the object before the turn is taken for prose. The
 * agent sometimes writes a line of its own first ("Here is the result:"), and
 * DatasourceAgentService.parseResponse digs the object out of exactly that — so
 * committing to prose on the first few tokens would stream the raw object, chart data
 * and all, into the chat bubble.
 */
const PREAMBLE_ALLOWANCE = 200;

/**
 * Where a prose turn stops being prose. The agent sometimes answers in prose AND
 * THEN writes the object it was asked for — a summary, then a fenced block carrying
 * the same answer plus every chart row behind it. Prose mode is never un-decided, so
 * without this the whole object streams into the chat bubble, and a turn that fails
 * after it leaves that raw JSON on screen for good.
 *
 * A fence and a line-leading brace open the structure; the message key catches an
 * object that opened some other way. All three are anchored to something prose does
 * not ordinarily contain: a single backtick around a column name and a `{segment}`
 * placeholder mid-sentence both stay prose.
 */
const STRUCTURE_MARKERS = [
  { text: '```', keep: 0 },
  // The newline is the blank line ending the prose, not part of the object.
  { text: '\n{', keep: 1 },
  { text: '"message"', keep: 0 },
];

/**
 * The longest marker, less one: how much of the tail is held back so a marker split
 * across two chunks is never half-emitted before it can be recognised. flush() releases
 * whatever this was still holding.
 */
const MARKER_HOLDBACK = Math.max(...STRUCTURE_MARKERS.map(({ text }) => text.length)) - 1;

type Mode = 'undecided' | 'json' | 'prose';

interface Decoded {
  text: string;
  length: number;
}

export class StreamingMessageExtractor {
  private buffer = '';
  private mode: Mode = 'undecided';

  /** How far into `buffer` the text emitted so far reaches. */
  private cursor = 0;

  /** Set once the message string closes — the fields after it are not ours. */
  private finished = false;

  /**
   * Takes the next raw chunk and returns the text to append to the message shown to
   * the user — often '', since a chunk can be pure structure.
   */
  push(chunk: string): string {
    if (this.finished) {
      return '';
    }

    this.buffer += chunk;

    if (this.mode === 'undecided') {
      this.decideMode();
    }

    if (this.mode === 'prose') {
      return this.drainProse();
    }

    return this.mode === 'json' ? this.drainJsonString() : '';
  }

  /**
   * The message field decides it: once that key arrives the turn is on contract, and
   * whatever preceded it was structure or preamble rather than the answer. Anything
   * else stays undecided while an object could still be coming — whitespace on its
   * own, an object whose "message" field has not arrived, and a short preamble.
   */
  private decideMode(): void {
    const trimmed = this.buffer.trimStart();
    if (!trimmed) {
      return;
    }

    const key = MESSAGE_KEY.exec(this.buffer);
    if (key && this.isPreamble(this.buffer.slice(0, key.index))) {
      this.mode = 'json';
      this.cursor = key.index + key[0].length;

      return;
    }

    if (OBJECT_START.test(trimmed) || trimmed.length <= PREAMBLE_ALLOWANCE) {
      return;
    }

    this.mode = 'prose';
    this.cursor = this.buffer.length - trimmed.length;
  }

  /**
   * Whether what precedes the message key is the structure around it rather than an
   * answer in its own right — the object's opening brace, a fence, or a line of lead-in.
   *
   * Without this the decision would hinge on chunk size: a turn that writes a long prose
   * answer AND THEN the object reads as on-contract when it happens to arrive in one
   * chunk (the key is already in the buffer) and as prose when it dribbles in. Whichever
   * text is shown, it should be the same text every time.
   */
  private isPreamble(before: string): boolean {
    const trimmed = before.trimStart();

    return OBJECT_START.test(trimmed) || trimmed.length <= PREAMBLE_ALLOWANCE;
  }

  /**
   * The text still held back when the stream ends: a prose answer short enough to have
   * fitted inside the preamble allowance, or the tail one was holding against a split
   * marker. An object that never reached its message field is left to the caller's
   * parser instead, so its structure never reaches the bubble.
   */
  flush(): string {
    if (this.finished || this.mode === 'json') {
      return '';
    }

    if (this.mode === 'undecided') {
      const trimmed = this.buffer.trimStart();
      if (!trimmed || OBJECT_START.test(trimmed)) {
        return '';
      }

      this.mode = 'prose';
      this.cursor = this.buffer.length - trimmed.length;
    }

    return this.drainProse(true);
  }

  /**
   * Prose, up to the point the turn starts writing structure — and no further, since
   * everything after that belongs to the object the caller's parser will read. Short
   * of a marker, the last few characters are held back in case they are the start of
   * one; `final` releases them because no more chunks are coming.
   */
  private drainProse(final = false): string {
    const structure = this.structureStart();
    const end = structure ?? (final ? this.buffer.length : Math.max(this.cursor, this.buffer.length - MARKER_HOLDBACK));

    const text = this.buffer.slice(this.cursor, end);
    this.cursor = end;

    if (structure !== undefined) {
      this.finished = true;
    }

    return text;
  }

  /** Where the earliest structure marker starts, among the text not yet emitted. */
  private structureStart(): number | undefined {
    const found = STRUCTURE_MARKERS.map(({ text, keep }) => {
      const at = this.buffer.indexOf(text, this.cursor);
      return at === -1 ? -1 : at + keep;
    }).filter((index) => index !== -1);

    return found.length ? Math.min(...found) : undefined;
  }

  /**
   * Decodes as much of the message string as has arrived intact. A chunk can end
   * mid-escape (`\` or `\u12`), and emitting those raw would show the escape itself to
   * the user — so decoding stops there and resumes on the next chunk.
   */
  private drainJsonString(): string {
    let text = '';
    let i = this.cursor;

    while (i < this.buffer.length) {
      const char = this.buffer[i];

      if (char === '"') {
        this.finished = true;
        break;
      }

      if (char === '\\') {
        const escape = this.decodeEscape(i);
        if (!escape) break;

        text += escape.text;
        i += escape.length;
        continue;
      }

      text += char;
      i++;
    }

    this.cursor = i;

    return text;
  }

  /** Undefined while the escape sequence is still arriving. */
  private decodeEscape(at: number): Decoded | undefined {
    const marker = this.buffer[at + 1];
    if (marker === undefined) {
      return undefined;
    }

    if (marker !== 'u') {
      return { text: SIMPLE_ESCAPES[marker] ?? marker, length: 2 };
    }

    if (this.buffer.length < at + UNICODE_ESCAPE_LENGTH) {
      return undefined;
    }

    const digits = this.buffer.slice(at + 2, at + UNICODE_ESCAPE_LENGTH);
    const code = Number.parseInt(digits, 16);

    return {
      text: Number.isNaN(code) ? this.buffer.slice(at, at + UNICODE_ESCAPE_LENGTH) : String.fromCharCode(code),
      length: UNICODE_ESCAPE_LENGTH,
    };
  }
}
