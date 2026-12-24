import { Component, ElementRef, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '@core/auth.service';
import { ConversationStore } from '@core/conversation.store';
import { DashboardService } from '@core/dashboard.service';
import { DatasourceService } from '@core/datasource.service';

interface Entry {
  label: string;
  group: string;
  icon: string;
  run: () => void;
}

const MAX_CHATS = 6;
const MAX_MATCHES = 12;

/** Ctrl+K: go anywhere or ask any datasource by typing a few letters. Opens at once, since it is used all day. */
@Component({
  selector: 'app-command-menu',
  imports: [FormsModule, LucideAngularModule],
  template: `
    <dialog #dialog aria-label="Search" (click)="onBackdrop($event)" (close)="query.set('')">
      <div class="field">
        <lucide-icon name="search" [size]="17" />
        <input #input type="text" role="combobox" aria-expanded="true" aria-controls="command-list" aria-autocomplete="list" autocomplete="off" spellcheck="false"
          [attr.aria-activedescendant]="matches().length ? 'command-' + active() : null" placeholder="Search chats, dashboards and datasources" aria-label="Search"
          [ngModel]="query()" (ngModelChange)="query.set($event); active.set(0)" (keydown)="onKeydown($event)" />
      </div>
      <div class="list" id="command-list" role="listbox" aria-label="Results">
        @for (e of matches(); track $index; let i = $index) {
          @if (i === 0 || matches()[i - 1].group !== e.group) { <div class="group" role="presentation">{{ e.group }}</div> }
          <div class="entry" role="option" [id]="'command-' + i" [class.active]="i === active()" [attr.aria-selected]="i === active()" (pointermove)="active.set(i)" (click)="choose(e)">
            <lucide-icon [name]="e.icon" [size]="16" /><span>{{ e.label }}</span>
          </div>
        } @empty { <p>Nothing matches “{{ query() }}”.</p> }
      </div>
    </dialog>
  `,
  styles: `
    dialog { width: min(600px, calc(100vw - 24px)); max-height: 60vh; margin: 14vh auto auto; padding: 0; border: 0; border-radius: 14px; color: var(--di-text); background: var(--di-raised); box-shadow: var(--di-shadow); overflow: hidden; }
    dialog[open] { display: flex; flex-direction: column; }
    dialog::backdrop { background: var(--di-scrim); }
    .field { display: flex; align-items: center; gap: 12px; padding: 0 18px; border-bottom: 1px solid var(--di-border); color: var(--di-muted); }
    input { flex: 1; min-width: 0; height: 52px; border: 0; outline: 0; background: none; font: inherit; font-size: 16px; color: var(--di-text); }
    input::placeholder { color: var(--di-faint); }
    .list { padding: 6px 8px 8px; overflow-y: auto; }
    .group { padding: 10px 10px 4px; font-size: 12px; color: var(--di-faint); }
    .entry { display: flex; align-items: center; gap: 12px; min-height: 38px; padding: 0 10px; border-radius: 6px; cursor: pointer; scroll-margin: 8px; }
    .entry lucide-icon { color: var(--di-muted); }
    .entry span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .entry.active { background: var(--di-selected); }
    p { margin: 0; padding: 18px 10px; color: var(--di-muted); overflow-wrap: anywhere; }
    @media (pointer: coarse) { .entry { min-height: 46px; } }
  `,
  host: { '(document:keydown)': 'onShortcut($event)' },
})
export class CommandMenuComponent {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly chats = inject(ConversationStore);
  private readonly dashboards = inject(DashboardService);
  private readonly datasources = inject(DatasourceService);

  @ViewChild('dialog') private dialog!: ElementRef<HTMLDialogElement>;
  @ViewChild('input') private input!: ElementRef<HTMLInputElement>;

  readonly query = signal('');
  readonly active = signal(0);
  private readonly loaded = signal<Entry[]>([]);

  private readonly entries = computed<Entry[]>(() => [
    { label: 'New chat', group: 'Go to', icon: 'square-pen', run: () => this.chats.newChat() },
    this.page('Dashboards', 'layout-dashboard', '/dashboards'),
    this.page('Datasources', 'database', '/datasources'),
    this.page(this.auth.canManageData() ? 'Team and invitations' : 'Team', 'users', '/team'),
    this.page('Your account', 'user-round', '/account'),
    ...this.loaded(),
    ...this.chats.list().map((c) => ({ label: c.title, group: 'Chats', icon: 'message-square', run: () => void this.router.navigate(['/chat', c.id]) })),
  ]);

  readonly matches = computed(() => {
    const terms = this.query().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) {
      let chats = 0;
      return this.entries().filter((e) => e.group !== 'Chats' || chats++ < MAX_CHATS);
    }
    return this.entries().filter((e) => terms.every((t) => e.label.toLowerCase().includes(t))).slice(0, MAX_MATCHES);
  });

  open(): void {
    if (this.dialog.nativeElement.open) return;
    this.active.set(0);
    this.dialog.nativeElement.showModal();
    this.input.nativeElement.focus();
    this.loaded.set([]);
    const add = (entries: Entry[]) => this.loaded.update((list) => [...list, ...entries].sort((a, b) => a.group.localeCompare(b.group)));
    this.datasources.list().subscribe({
      next: (list) => add(list.filter((d) => d.status === 'CONNECTED').map((d) => ({ label: `Ask ${d.name}`, group: 'Ask', icon: 'database', run: () => void this.router.navigate(['/chat'], { queryParams: { datasourceId: d.id } }) }))),
      error: () => undefined, // the rest of the menu still works
    });
    this.dashboards.list().subscribe({
      next: (list) => add(list.map((b) => ({ label: b.name, group: 'Dashboards', icon: 'layout-dashboard', run: () => void this.router.navigate(['/dashboards', b.id]) }))),
      error: () => undefined,
    });
  }

  onShortcut(event: KeyboardEvent): void {
    if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (this.dialog.nativeElement.open) this.dialog.nativeElement.close();
    else this.open();
  }

  onKeydown(event: KeyboardEvent): void {
    const count = this.matches().length;
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      const entry = this.matches()[this.active()];
      if (entry) this.choose(entry);
    } else if (count && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      this.active.update((i) => (i + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
      setTimeout(() => this.dialog.nativeElement.querySelector('.entry.active')?.scrollIntoView({ block: 'nearest' }));
    }
  }

  onBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog.nativeElement) this.dialog.nativeElement.close();
  }

  choose(entry: Entry): void {
    this.dialog.nativeElement.close();
    entry.run();
  }

  private page(label: string, icon: string, path: string): Entry {
    return { label, icon, group: 'Go to', run: () => void this.router.navigateByUrl(path) };
  }
}
