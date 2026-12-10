import type { ChatMessageContent, ChatToolCall, ToolCallEventStatus } from '../agent/chat-agent-context';

/** The turn's server-sent events — the same protocol as CDMP's chat stream. */
export const CHAT_STREAM_EVENT = {
  /** The conversation the turn belongs to, known before the agent starts. */
  CONVERSATION: 'conversation',
  /** A tool call starting, succeeding or failing. */
  STEP: 'step',
  /** More of the answer text. */
  DELTA: 'delta',
  /** The answer streamed so far was discarded and the turn is being retried; clear it. */
  RESET: 'reset',
  /** The complete, persisted turn — charts and tables included. */
  DONE: 'done',
  ERROR: 'error',
} as const;

export type ChatStreamEvent =
  | { type: typeof CHAT_STREAM_EVENT.CONVERSATION; conversationId: number; title: string; datasourceId: number | null }
  | { type: typeof CHAT_STREAM_EVENT.STEP; id: string; toolName: string; status: ToolCallEventStatus }
  | { type: typeof CHAT_STREAM_EVENT.DELTA; text: string }
  | { type: typeof CHAT_STREAM_EVENT.RESET }
  | {
      type: typeof CHAT_STREAM_EVENT.DONE;
      conversationId: number;
      messageId: number;
      response: ChatMessageContent;
      toolCalls: ChatToolCall[];
    }
  | { type: typeof CHAT_STREAM_EVENT.ERROR; code: string; message: string };

export type ChatStreamEmitter = (event: ChatStreamEvent) => void;
