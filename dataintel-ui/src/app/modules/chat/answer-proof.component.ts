import { DatePipe } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { ChatMessage, ChatToolCall } from '@core/models';

const RUN_QUERY = 'datasource_run_query';

/**
 * What an answer stands on: the datasource it came from, the queries that ran, the rows
 * they returned and when. An answer that no query backs says so.
 */
@Component({
  selector: 'app-answer-proof',
  imports: [DatePipe, LucideAngularModule],
  template: `
    @if (queries().length) {
      <div class="strip">
        <span class="cell source"><lucide-icon name="database" [size]="14" /> {{ source() }}</span>
        <span class="cell">{{ plural(queries().length, 'query', 'queries') }}</span>
        <span class="cell">{{ plural(rows(), 'row', 'rows') }}</span>
        @if (duration(); as ms) { <span class="cell">{{ ms }}</span> }
        @if (message().createdAt; as at) { <span class="cell">Run {{ at | date: 'MMM d, HH:mm' }}</span> }
        <button type="button" [attr.aria-expanded]="open()" (click)="open.set(!open())">{{ open() ? 'Hide SQL' : 'View SQL' }} <lucide-icon name="chevron-down" [size]="14" [class.up]="open()" /></button>
      </div>
      @if (truncated()) { <p class="note warn"><lucide-icon name="circle-alert" [size]="14" /> A query reached the row limit, so the answer may not cover every row.</p> }
      @if (open()) {
        <div class="detail">
          @for (q of queries(); track q.resultId) {
            <section>
              <header>
                <span>{{ q.purpose || (queries().length > 1 ? 'Query ' + ($index + 1) : 'Query') }}, {{ plural(q.rowCount, 'row', 'rows') }}</span>
                <button type="button" class="icon-btn" title="Copy SQL" (click)="copy.emit(q.query)"><lucide-icon name="copy" [size]="14" /></button>
              </header>
              <pre><code>{{ q.query }}</code></pre>
            </section>
          }
          @if (retried()) { <p class="note">{{ plural(retried(), 'attempt', 'attempts') }} failed first and {{ retried() === 1 ? 'was' : 'were' }} corrected.</p> }
        </div>
      }
    } @else if (message().content.datasourceId) {
      <p class="note warn"><lucide-icon name="circle-alert" [size]="14" /> No query ran for this answer, so check any figures in it.</p>
    } @else if (message().content.datasourceId === null) {
      <p class="note">General knowledge. Your data was not queried.</p>
    }
  `,
  styles: `
    :host { display: block; font-size: 13px; color: var(--di-muted); }
    .strip { display: flex; flex-wrap: wrap; align-items: center; border-top: 1px solid var(--di-border); border-bottom: 1px solid var(--di-border); font-variant-numeric: tabular-nums; }
    .cell { display: inline-flex; align-items: center; gap: 6px; padding: 0 12px; line-height: 16px; margin: 9px 0; border-right: 1px solid var(--di-border); white-space: nowrap; }
    .cell:nth-last-child(1 of .cell) { border-right: 0; }
    .source { padding-left: 0; font-weight: 500; color: var(--di-text); }
    .source lucide-icon { color: var(--di-success-text); }
    .strip button { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; padding: 8px 0 8px 12px; border: 0; background: none; font: inherit; font-weight: 500; color: var(--di-accent-text); cursor: pointer; }
    .strip button:hover { text-decoration: underline; }
    lucide-icon { display: inline-flex; }
    .strip button lucide-icon { transition: transform .18s var(--di-ease); }
    .up { transform: rotate(180deg); }
    .note { display: flex; align-items: center; gap: 6px; margin: 0; padding-top: 9px; }
    .warn { color: var(--di-warning-text); }
    .detail { display: flex; flex-direction: column; gap: 14px; padding: 12px 0 2px; }
    section header { display: flex; align-items: center; justify-content: space-between; min-height: 28px; }
    pre { margin: 2px 0 0; padding: 12px 14px; border-radius: 6px; font-size: 12.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--di-text); background: var(--di-bg); }
    @media (max-width: 560px) { .cell { padding: 0 9px; } .source { padding-left: 0; } }
  `,
})
export class AnswerProofComponent {
  readonly message = input.required<ChatMessage>();
  readonly source = input('');
  readonly copy = output<string>();
  readonly open = signal(false);

  readonly queries = computed(() => this.message().content.queries ?? []);
  readonly rows = computed(() => this.queries().reduce((sum, q) => sum + q.rowCount, 0));
  private readonly runs = computed(() => this.message().toolCalls.filter((c: ChatToolCall) => c.toolName === RUN_QUERY));
  readonly retried = computed(() => this.runs().filter((c) => c.status === 'FAILURE').length);
  readonly truncated = computed(() => this.runs().some((c) => c.truncated));
  readonly duration = computed(() => {
    const ms = this.runs().reduce((sum, c) => sum + (c.status === 'SUCCESS' ? (c.durationMs ?? 0) : 0), 0);
    return !ms ? '' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
  });

  plural(n: number, one: string, many: string): string {
    return `${n.toLocaleString()} ${n === 1 ? one : many}`;
  }
}
