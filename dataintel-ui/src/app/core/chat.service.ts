import {
  HttpClient,
  HttpDownloadProgressEvent,
  HttpEvent,
  HttpEventType,
  HttpResponse,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, defer, from } from 'rxjs';
import { concatMap } from 'rxjs/operators';
import { ChatStreamEvent, ConversationMessages, ConversationSummary } from './models';

/** Server-sent events are separated by a blank line, and each carries `data:` lines. */
const FRAME_SEPARATOR = '\n\n';
const DATA_PREFIX = 'data:';

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);

  conversations(): Observable<ConversationSummary[]> {
    return this.http.get<ConversationSummary[]>('/api/chat/conversations');
  }

  messages(conversationId: number): Observable<ConversationMessages> {
    return this.http.get<ConversationMessages>(`/api/chat/conversations/${conversationId}/messages`);
  }

  rename(conversationId: number, title: string): Observable<{ id: number; title: string }> {
    return this.http.patch<{ id: number; title: string }>(`/api/chat/conversations/${conversationId}`, { title });
  }

  remove(conversationId: number): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(`/api/chat/conversations/${conversationId}`);
  }

  /**
   * One chat turn, emitted as it happens: steps, answer text, and
   * the finished answer. Read as HTTP progress (CDMP's approach) so the request stays a
   * POST through HttpClient. Unsubscribing aborts the request, which stops the turn.
   */
  /** `datasourceId` null is General Chat; a number has the Datasource Agent answer from it. */
  stream(message: string, target: { conversationId?: number; datasourceId: number | null }): Observable<ChatStreamEvent> {
    return this.readEventStream(() =>
      this.http.post('/api/chat', { message, ...target }, { observe: 'events', responseType: 'text', reportProgress: true }),
    );
  }

  private readEventStream(request: () => Observable<HttpEvent<string>>): Observable<ChatStreamEvent> {
    return defer(() => {
      // Each progress event carries the whole body so far; this marks how much was parsed.
      let consumed = 0;
      return request().pipe(
        concatMap((event) => {
          const body = bodySoFar(event);
          if (body === undefined) return EMPTY;
          const isFinal = event.type === HttpEventType.Response;
          const lastBreak = body.lastIndexOf(FRAME_SEPARATOR);
          if (!isFinal && lastBreak === -1) return EMPTY;
          const complete = isFinal ? body : body.slice(0, lastBreak + FRAME_SEPARATOR.length);
          const events = parseFrames(complete.slice(consumed));
          consumed = Math.max(consumed, complete.length);
          return from(events);
        }),
      );
    });
  }
}

function bodySoFar(event: HttpEvent<string>): string | undefined {
  if (event.type === HttpEventType.DownloadProgress) return (event as HttpDownloadProgressEvent).partialText;
  if (event.type === HttpEventType.Response) return (event as HttpResponse<string>).body ?? '';
  return undefined;
}

function parseFrames(text: string): ChatStreamEvent[] {
  return text
    .split(FRAME_SEPARATOR)
    .map((frame) => {
      const payload = frame
        .split('\n')
        .filter((line) => line.startsWith(DATA_PREFIX))
        .map((line) => line.slice(DATA_PREFIX.length).trim())
        .join('');
      if (!payload) return undefined;
      try {
        return JSON.parse(payload) as ChatStreamEvent;
      } catch {
        return undefined; // one lost frame is not a failed turn
      }
    })
    .filter((event): event is ChatStreamEvent => event !== undefined);
}
