import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { Observable, finalize } from 'rxjs';
import { AuthService, errorText } from '@core/auth.service';
import { InvitePreview, WorkspaceService } from '@core/workspace.service';

/** Holds the link's token through a login. It is taken out of the address bar at once. */
const TOKEN_KEY = 'di-invite';

/** Where an invitation link leads: create an account, log in, or accept with the account in use. */
@Component({
  selector: 'app-invite',
  imports: [FormsModule, RouterLink, LucideAngularModule],
  styleUrl: './auth.component.scss',
  template: `
    <div class="auth solo">
      <section class="form-side">
        <span class="brand"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3 13h4v8H3zm7-6h4v14h-4zm7-4h4v18h-4z" /></svg> DataIntel</span>
        <main class="panel">
          @if (invite(); as i) {
            <h1>Join {{ i.workspace }}</h1>
            <p class="lead"><strong>{{ i.invitedBy }}</strong> invited you as {{ i.role === 'ADMIN' ? 'an Admin' : 'a Member' }}. This invitation is for <strong>{{ i.email }}</strong>.</p>

            @if (auth.user(); as user) {
              @if (user.email === i.email) {
                <button class="primary" type="button" [disabled]="busy()" (click)="accept()">Join {{ i.workspace }}</button>
              } @else {
                <p class="message error"><lucide-icon name="circle-alert" [size]="15" /> You are logged in as {{ user.email }}.</p>
                <button class="primary" type="button" [disabled]="busy()" (click)="switchAccount()">Log out and continue</button>
              }
            } @else if (i.hasAccount) {
              <button class="primary" type="button" (click)="logIn()">Log in to join</button>
            } @else {
              <form (ngSubmit)="join()" novalidate>
                <label for="email">Email</label>
                <input id="email" name="email" type="email" [value]="i.email" autocomplete="username" readonly />
                <label for="name">Your name</label>
                <input id="name" name="name" [(ngModel)]="name" autocomplete="name" maxlength="120" />
                <label for="password">Password</label>
                <div class="password">
                  <input id="password" name="password" [type]="showPassword() ? 'text' : 'password'" [(ngModel)]="password" autocomplete="new-password" maxlength="128" />
                  <button type="button" (click)="showPassword.set(!showPassword())" [attr.aria-pressed]="showPassword()">{{ showPassword() ? 'Hide' : 'Show' }}</button>
                </div>
                <p class="hint">At least 10 characters. A short phrase works well.</p>
                <button class="primary" type="submit" [disabled]="busy()">Create account and join</button>
              </form>
            }
          } @else if (!loading()) {
            <h1>This invitation cannot be used</h1>
          } @else {
            <p class="lead">Opening your invitation…</p>
          }
          @if (error()) { <p class="message error" role="alert"><lucide-icon name="circle-alert" [size]="15" /> {{ error() }}</p> }
          @if (!invite() && !loading()) { <p class="switch"><a routerLink="/chat">Go to DataIntel</a></p> }
        </main>
      </section>
    </div>
  `,
})
export class InviteComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly api = inject(WorkspaceService);
  private readonly router = inject(Router);
  private readonly token = takeToken(inject(ActivatedRoute).snapshot.fragment);

  readonly invite = signal<InvitePreview | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly showPassword = signal(false);
  name = '';
  password = '';

  ngOnInit(): void {
    history.replaceState(history.state, '', '/invite');
    this.auth.load().subscribe({ next: () => this.open(), error: (err) => this.fail(err) });
  }

  join(): void {
    if (!this.name.trim()) return this.error.set('Enter your name.');
    if (this.password.length < 10) return this.error.set('Use a password of at least 10 characters.');
    this.enter(this.auth.joinByInvite(this.token, this.name.trim(), this.password));
  }

  accept(): void {
    this.enter(this.auth.acceptInvite(this.token));
  }

  logIn(): void {
    void this.router.navigate(['/login'], { queryParams: { next: '/invite' }, state: { email: this.invite()?.email } });
  }

  switchAccount(): void {
    this.busy.set(true);
    this.auth.logout('/invite').catch((err) => {
      this.busy.set(false);
      this.error.set(errorText(err));
    });
  }

  private open(): void {
    this.api.preview(this.token).subscribe({
      next: (invite) => {
        this.invite.set(invite);
        this.loading.set(false);
      },
      error: (err) => this.fail(err),
    });
  }

  private enter(request: Observable<unknown>): void {
    this.busy.set(true);
    this.error.set(null);
    request.pipe(finalize(() => this.busy.set(false))).subscribe({
      next: () => {
        sessionStorage.removeItem(TOKEN_KEY);
        void this.router.navigateByUrl('/chat');
      },
      error: (err) => this.error.set(errorText(err)),
    });
  }

  private fail(err: unknown): void {
    this.error.set(errorText(err));
    this.loading.set(false);
  }
}

function takeToken(fragment: string | null): string {
  if (fragment) sessionStorage.setItem(TOKEN_KEY, fragment);
  return fragment || sessionStorage.getItem(TOKEN_KEY) || 'none';
}
