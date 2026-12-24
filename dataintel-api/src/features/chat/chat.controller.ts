import { Body, Controller, Delete, Get, HttpStatus, Param, ParseIntPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthContext, CurrentAuth } from '../../common/auth/auth-context';
import { ChatService } from './chat.service';
import { ChatPromptDto, RenameConversationDto } from './dtos/chat.dto';
import { ChatStreamEvent } from './dtos/chat-stream.dto';

/** A comment frame this often keeps proxies from closing a connection during a long query. */
const SSE_KEEP_ALIVE_MS = 15_000;

@ApiTags('Chat')
@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post()
  @ApiProduces('text/event-stream')
  @ApiOperation({
    summary: 'Ask a question: General Chat, or the Datasource Agent when a datasource is chosen',
    description:
      'Streams the turn as server-sent events: `conversation`, a `step` per tool call as it starts and ends, ' +
      '`delta` fragments of the answer, and `done` with the stored answer and its charts, tables and KPIs. ' +
      'A refusal before the first event is an ordinary JSON error; a failure after it is an `error` event.',
  })
  async send(@CurrentAuth() auth: AuthContext, @Body() body: ChatPromptDto, @Res() res: Response): Promise<void> {
    let clientGone = false;
    const abort = new AbortController();
    const keepAlive = setInterval(() => {
      if (!clientGone && res.headersSent) res.write(': ping\n\n');
    }, SSE_KEEP_ALIVE_MS);
    // `close` on the response, not the request: the request's fires once its body is read.
    res.on('close', () => {
      clientGone = true;
      abort.abort();
      clearInterval(keepAlive);
    });

    const emit = (event: ChatStreamEvent): void => {
      if (clientGone) return;
      if (!res.headersSent) {
        res.writeHead(HttpStatus.OK, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders();
      }
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      await this.chat.streamMessage(auth, body.message, emit, {
        conversationId: body.conversationId,
        datasourceId: body.datasourceId,
        signal: abort.signal,
      });
    } catch (err) {
      clearInterval(keepAlive);
      if (!res.headersSent) throw err;
      emit({ type: 'error', code: 'ERR_CHAT_FAILED', message: 'Sorry — I could not finish that answer.' });
    }
    clearInterval(keepAlive);
    if (!clientGone) res.end();
  }

  @Get('conversations')
  list(@CurrentAuth() auth: AuthContext, @Query('datasourceId') datasourceId?: string) {
    return this.chat.listConversations(auth, datasourceId ? Number(datasourceId) : undefined);
  }

  @Get('conversations/:id/messages')
  messages(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number) {
    return this.chat.getMessages(auth, id);
  }

  @Patch('conversations/:id')
  rename(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number, @Body() body: RenameConversationDto) {
    return this.chat.rename(auth, id, body.title);
  }

  @Delete('conversations/:id')
  remove(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number) {
    return this.chat.remove(auth, id);
  }
}
