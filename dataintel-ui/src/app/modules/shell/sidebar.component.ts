import { Component, OnInit, ViewChild, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { ConfirmationService, MenuItem, MessageService } from 'primeng/api';
import { Menu, MenuModule } from 'primeng/menu';
import { AuthService, errorText } from '@core/auth.service';
import { AutofocusDirective } from '@core/autofocus.directive';
import { ChatService } from '@core/chat.service';
import { ConversationStore } from '@core/conversation.store';
import { ConversationSummary } from '@core/models';
import { ROLE_LABEL, WorkspaceService } from '@core/workspace.service';
import { ThemePickerComponent } from './theme-picker.component';

/** Workspace, pages, chats and account, down the left side; a drawer on a phone. */
@Component({
  selector: 'app-sidebar',
  imports: [FormsModule, RouterLink, RouterLinkActive, LucideAngularModule, MenuModule, AutofocusDirective, ThemePickerComponent],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.scss',
  host: { '[class.slim]': 'slim()' },
})
export class SidebarComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly chats = inject(ConversationStore);
  private readonly chat = inject(ChatService);
  private readonly workspaces = inject(WorkspaceService);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);

  /** Icons only. */
  readonly slim = input(false);
  readonly toggleSlim = output<void>();
  /** Something was chosen, so a phone's drawer can close. */
  readonly navigated = output<void>();
  readonly search = output<void>();
  readonly shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

  @ViewChild('chatMenu') private chatMenu?: Menu;

  readonly roles = ROLE_LABEL;
  readonly initials = computed(() => initialsOf(this.auth.user()?.name ?? ''));
  readonly workspaceInitial = computed(() => [...(this.auth.user()?.workspace.name ?? '')][0]?.toUpperCase() ?? '');

  readonly renamingId = signal<number | null>(null);
  renameText = '';
  chatItems: MenuItem[] = [];

  readonly workspaceItems = computed<MenuItem[]>(() => {
    const user = this.auth.user();
    if (!user) return [];
    return [
      ...user.workspaces.map((w) => ({
        label: w.name,
        icon: w.id === user.workspace.id ? 'pi pi-check' : 'pi pi-arrow-right-arrow-left',
        command: () => w.id !== user.workspace.id && this.switchTo(w.id),
      })),
      { separator: true },
      { label: this.auth.canManageData() ? 'Invite people' : 'See the team', icon: 'pi pi-users', command: () => this.go('/team') },
    ];
  });

  readonly accountItems: MenuItem[] = [
    { label: 'Your account', icon: 'pi pi-user', command: () => this.go('/account') },
    { label: 'Log out', icon: 'pi pi-sign-out', command: () => this.logout() },
  ];

  ngOnInit(): void {
    this.chats.load();
  }

  newChat(): void {
    this.chats.newChat();
    this.navigated.emit();
  }

  openChatMenu(event: Event, c: ConversationSummary): void {
    event.preventDefault();
    event.stopPropagation();
    this.chatItems = [
      { label: 'Rename', icon: 'pi pi-pencil', command: () => this.startRename(c) },
      { label: 'Delete', icon: 'pi pi-trash', command: () => this.remove(c) },
    ];
    this.chatMenu?.toggle(event);
  }

  saveRename(c: ConversationSummary): void {
    if (this.renamingId() !== c.id) return; // Enter saved it, and removing the field then blurs it
    const title = this.renameText.trim();
    this.renamingId.set(null);
    if (!title || title === c.title) return;
    this.chat.rename(c.id, title).subscribe({
      next: () => this.chats.load(),
      error: (err) => this.toast.add({ severity: 'error', summary: 'Could not rename the chat', detail: errorText(err) }),
    });
  }

  private startRename(c: ConversationSummary): void {
    this.renameText = c.title;
    this.renamingId.set(c.id);
  }

  private remove(c: ConversationSummary): void {
    this.confirm.confirm({
      header: 'Delete this chat?',
      message: `“${c.title}” and its answers will be deleted. Charts pinned to a dashboard stay there.`,
      acceptLabel: 'Delete',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: () =>
        this.chat.remove(c.id).subscribe({
          next: () => {
            if (this.router.url.startsWith(`/chat/${c.id}`)) this.chats.newChat();
            this.chats.load();
          },
          error: (err) => this.toast.add({ severity: 'error', summary: 'Could not delete the chat', detail: errorText(err) }),
        }),
    });
  }

  private go(path: string): void {
    void this.router.navigateByUrl(path);
    this.navigated.emit();
  }

  /** Reloads the app: everything on screen belongs to the workspace being left. */
  private switchTo(id: number): void {
    this.workspaces.switchTo(id).subscribe({
      next: () => location.assign('/chat'),
      error: (err) => this.toast.add({ severity: 'error', summary: 'Could not switch workspace', detail: errorText(err) }),
    });
  }

  private logout(): void {
    this.auth.logout().catch((err) => this.toast.add({ severity: 'error', summary: 'You are still logged in', detail: errorText(err) }));
  }
}

function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return [words[0], words.length > 1 ? words[words.length - 1] : undefined].map((w) => (w ? [...w][0].toUpperCase() : '')).join('');
}
