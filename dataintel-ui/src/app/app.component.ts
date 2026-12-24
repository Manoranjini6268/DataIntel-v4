import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { MenuItem, MessageService } from 'primeng/api';
import { MenuModule } from 'primeng/menu';
import { ToastModule } from 'primeng/toast';
import { AuthService, errorText } from '@core/auth.service';
import { WorkspaceService } from '@core/workspace.service';
import { ConfirmDialogModule } from 'primeng/confirmdialog';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LucideAngularModule, MenuModule, ToastModule, ConfirmDialogModule],
  template: `
    <div class="shell">
      @if (!bare() && auth.user(); as user) {
      <nav class="rail" aria-label="Main">
        <div class="brand" title="DataIntel">
          <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M3 13h4v8H3zm7-6h4v14h-4zm7-4h4v18h-4z" /></svg>
        </div>
        <a routerLink="/chat" routerLinkActive="active" title="Chat"><lucide-icon name="message-square" [size]="20" /><span>Chat</span></a>
        <a routerLink="/dashboards" routerLinkActive="active" title="Dashboards"><lucide-icon name="layout-dashboard" [size]="20" /><span>Boards</span></a>
        <a routerLink="/datasources" routerLinkActive="active" title="Datasources"><lucide-icon name="database" [size]="20" /><span>Data</span></a>
        <a routerLink="/team" routerLinkActive="active" title="Team"><lucide-icon name="users" [size]="20" /><span>Team</span></a>
        <span class="spacer"></span>
        <button type="button" class="avatar" [title]="user.name" [attr.aria-label]="'Account menu for ' + user.name" aria-haspopup="menu" (click)="menu.toggle($event)">{{ initials() }}</button>
        <p-menu #menu [popup]="true" [model]="items()" appendTo="body">
          <ng-template #start>
            <div class="who"><strong>{{ user.name }}</strong><span>{{ user.email }}</span><span>{{ user.workspace.name }}</span></div>
          </ng-template>
        </p-menu>
      </nav>
      }
      <main><router-outlet /></main>
    </div>
    <p-toast position="bottom-right" />
    <p-confirmdialog />
  `,
  styles: `
    .shell { display: flex; height: 100vh; }
    .rail { width: 72px; background: #10233a; display: flex; flex-direction: column; align-items: center; padding: 14px 0; gap: 6px; }
    .brand { color: #6fb6f0; margin-bottom: 18px; }
    .rail a { color: #9fb3c8; text-decoration: none; display: flex; flex-direction: column; align-items: center; gap: 4px;
      font-size: 11px; padding: 10px 0; width: 60px; border-radius: 10px; }
    .rail a:hover { background: rgba(255, 255, 255, .06); color: #fff; }
    .rail a.active { background: rgba(53, 142, 215, .22); color: #fff; }
    .spacer { flex: 1; }
    .avatar { width: 36px; height: 36px; border: 0; border-radius: 50%; font: inherit; font-size: 13px; font-weight: 600; color: #fff; background: var(--di-accent); cursor: pointer; }
    .avatar:hover { box-shadow: 0 0 0 3px rgba(255, 255, 255, .16); }
    .avatar:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .who { display: flex; flex-direction: column; gap: 2px; padding: 8px 12px 10px; border-bottom: 1px solid var(--di-border); font-size: 13px; color: var(--di-muted); }
    .who strong { font-size: 14px; color: var(--di-ink); }
    main { flex: 1; min-width: 0; overflow: hidden; }
  `,
})
export class AppComponent {
  readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly workspaces = inject(WorkspaceService);
  private readonly router = inject(Router);

  /** The invitation page stands alone, even for someone who is logged in. */
  readonly bare = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => Boolean(this.router.routerState.snapshot.root.firstChild?.data['bare'])),
    ),
    { initialValue: false },
  );

  readonly initials = computed(() => {
    const words = (this.auth.user()?.name ?? '').split(/\s+/).filter(Boolean);
    return [words[0], words.length > 1 ? words[words.length - 1] : undefined].map((w) => (w ? [...w][0].toUpperCase() : '')).join('');
  });

  readonly items = computed<MenuItem[]>(() => [
    ...this.otherWorkspaces(),
    { label: 'Your account', icon: 'pi pi-user', routerLink: '/account' },
    { label: 'Log out', icon: 'pi pi-sign-out', command: () => this.logout() },
  ]);

  private otherWorkspaces(): MenuItem[] {
    const user = this.auth.user();
    const others = user?.workspaces.filter((w) => w.id !== user.workspace.id) ?? [];
    if (!others.length) return [];
    return [...others.map((w) => ({ label: `Switch to ${w.name}`, icon: 'pi pi-arrow-right-arrow-left', command: () => this.switchTo(w.id) })), { separator: true }];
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
