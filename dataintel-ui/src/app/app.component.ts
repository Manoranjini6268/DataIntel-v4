import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ToastModule } from 'primeng/toast';
import { filter, map } from 'rxjs';
import { AuthService } from '@core/auth.service';
import { ConversationStore } from '@core/conversation.store';
import { ThemeService } from '@core/theme.service';
import { CommandMenuComponent } from './modules/shell/command-menu.component';
import { SampleBarComponent } from './modules/shell/sample-bar.component';
import { SidebarComponent } from './modules/shell/sidebar.component';

const SLIM_KEY = 'di-sidebar-slim';
/** Below this the sidebar is a drawer; the same width as in the styles. */
const PHONE = '(max-width: 860px)';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, LucideAngularModule, ToastModule, ConfirmDialogModule, SidebarComponent, CommandMenuComponent, SampleBarComponent],
  template: `
    <div class="shell" [class.framed]="shown()" (keydown.escape)="drawer.set(false)">
      @if (shown()) {
        <header class="topbar">
          <button type="button" class="icon-btn" aria-label="Open menu" [attr.aria-expanded]="drawer()" (click)="drawer.set(true)"><lucide-icon name="menu" [size]="19" /></button>
          <strong>{{ auth.user()?.workspace?.name }}</strong>
          <button type="button" class="icon-btn" aria-label="New chat" (click)="chats.newChat()"><lucide-icon name="square-pen" [size]="18" /></button>
        </header>
        @if (drawer()) { <div class="scrim" (click)="drawer.set(false)"></div> }
        <app-sidebar [class.open]="drawer()" [slim]="slim() && !phone()" [attr.inert]="phone() && !drawer() ? '' : null" (toggleSlim)="toggleSlim()" (navigated)="drawer.set(false)" (search)="drawer.set(false); menu.open()" />
        <app-command-menu #menu />
      }
      <main>
        @if (shown() && auth.inSample()) { <app-sample-bar /> }
        <div class="content"><router-outlet /></div>
      </main>
    </div>
    <p-toast position="bottom-right" [breakpoints]="{ '480px': { width: 'calc(100vw - 32px)', right: '16px' } }" />
    <p-confirmdialog [style]="{ width: '420px', maxWidth: 'calc(100vw - 32px)' }" />
  `,
  styles: `
    .shell { display: flex; height: 100dvh; }
    app-sidebar { flex: none; }
    main { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: var(--di-surface); }
    .content { flex: 1; min-height: 0; }
    .framed main { margin: 8px 8px 8px 0; border-radius: 12px; box-shadow: 0 0 0 1px var(--di-border); }
    .topbar { display: none; }

    @media (max-width: 860px) {
      .shell { flex-direction: column; }
      .framed main { margin: 0; border-radius: 0; box-shadow: none; }
      .topbar { flex: none; display: flex; align-items: center; justify-content: space-between; height: 52px; padding: 0 8px; border-bottom: 1px solid var(--di-border); background: var(--di-bg); }
      .topbar strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
      .topbar .icon-btn { width: 40px; height: 40px; }
      app-sidebar { position: fixed; inset: 0 auto 0 0; z-index: 20; width: min(300px, 84vw); transform: translateX(-100%); visibility: hidden; transition: transform .24s var(--di-ease), visibility .24s; }
      app-sidebar.open { transform: none; visibility: visible; box-shadow: var(--di-shadow); }
      .scrim { position: fixed; inset: 0; z-index: 19; background: var(--di-scrim); }
    }
  `,
})
export class AppComponent {
  readonly auth = inject(AuthService);
  readonly chats = inject(ConversationStore);
  private readonly router = inject(Router);
  private readonly phoneQuery = matchMedia(PHONE);

  /** The invitation page stands alone, even for someone who is logged in. */
  private readonly bare = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => Boolean(this.router.routerState.snapshot.root.firstChild?.data['bare'])),
    ),
    { initialValue: true },
  );
  readonly shown = computed(() => !this.bare() && !!this.auth.user());

  readonly drawer = signal(false);
  readonly slim = signal(localStorage.getItem(SLIM_KEY) === '1');
  readonly phone = signal(this.phoneQuery.matches);

  constructor() {
    inject(ThemeService); // applies the theme from the start, on every page
    this.phoneQuery.addEventListener('change', (e) => this.phone.set(e.matches));
  }

  toggleSlim(): void {
    this.slim.update((slim) => !slim);
    localStorage.setItem(SLIM_KEY, this.slim() ? '1' : '0');
  }
}
