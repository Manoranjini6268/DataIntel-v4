import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { ChatService } from './chat.service';
import { ConversationSummary } from './models';

const DAY_MS = 86_400_000;

/** The user's chats, listed in the sidebar and refreshed by the chat page as it answers. */
@Injectable({ providedIn: 'root' })
export class ConversationStore {
  private readonly chat = inject(ChatService);
  private readonly router = inject(Router);

  readonly list = signal<ConversationSummary[]>([]);
  readonly loaded = signal(false);
  /** Fires when a new chat is asked for, which may be from the page that already shows one. */
  readonly startNew = new Subject<void>();

  readonly groups = computed(() => {
    const today = new Date().setHours(0, 0, 0, 0);
    const groups = [
      { label: 'Today', from: today, items: [] as ConversationSummary[] },
      { label: 'Last 7 days', from: today - 6 * DAY_MS, items: [] as ConversationSummary[] },
      { label: 'Older', from: -Infinity, items: [] as ConversationSummary[] },
    ];
    for (const c of this.list()) groups.find((g) => new Date(c.updatedAt).getTime() >= g.from)?.items.push(c);
    return groups.filter((g) => g.items.length);
  });

  load(): void {
    this.chat.conversations().subscribe({
      next: (list) => {
        this.list.set(list);
        this.loaded.set(true);
      },
      error: () => this.loaded.set(true),
    });
  }

  newChat(): void {
    this.startNew.next();
    void this.router.navigate(['/chat']);
  }
}
