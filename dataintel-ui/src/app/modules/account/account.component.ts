import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { AuthService, DeviceSession, errorText } from '@core/auth.service';
import { ThemePickerComponent } from '../shell/theme-picker.component';
import { ROLE_LABEL } from '@core/workspace.service';

@Component({
  selector: 'app-account',
  imports: [FormsModule, DatePipe, ButtonModule, InputTextModule, ThemePickerComponent],
  template: `
    <div class="page">
      @if (auth.user(); as user) {
        <header>
          <h1>Your account</h1>
          <p class="muted">{{ user.email }}, {{ roles[user.role] }} in {{ user.workspace.name }}</p>
        </header>

        <section>
          <div class="about"><h2>Profile</h2><p class="muted">How teammates see you.</p></div>
          <form (ngSubmit)="saveName()">
            <label for="name">Name</label>
            <input pInputText id="name" name="name" [(ngModel)]="name" maxlength="120" autocomplete="name" />
            <p-button type="submit" label="Save name" [loading]="savingName()" [disabled]="!name.trim() || name.trim() === user.name" />
          </form>
        </section>

        <section>
          <div class="about"><h2>Theme</h2><p class="muted">For this browser. System follows your device.</p></div>
          <app-theme-picker />
        </section>

        <section>
          <div class="about"><h2>Password</h2><p class="muted">Changing it logs out your other devices.</p></div>
          <form (ngSubmit)="changePassword()">
            <input type="email" name="email" [value]="user.email" autocomplete="username" hidden />
            <label for="current">Current password</label>
            <input pInputText id="current" name="current" type="password" [(ngModel)]="current" maxlength="128" autocomplete="current-password" />
            <label for="next">New password</label>
            <input pInputText id="next" name="next" type="password" [(ngModel)]="next" maxlength="128" autocomplete="new-password" />
            <p class="muted small">At least 10 characters.</p>
            @if (passwordError()) { <p class="error-text" role="alert">{{ passwordError() }}</p> }
            <p-button type="submit" label="Change password" [loading]="savingPassword()" [disabled]="!current || next.length < 10" />
          </form>
        </section>

        <section>
          <div class="about"><h2>Devices</h2><p class="muted">Where you are logged in. Log out any you do not recognise.</p></div>
          <div>
            <ul>
              @for (s of sessions(); track s.id) {
                <li>
                  <div>
                    <strong>{{ s.device }}</strong> @if (s.current) { <span class="tag">This device</span> }
                    <p class="muted small">{{ s.ip }}, active {{ s.lastSeenAt | date: 'MMM d, HH:mm' }}</p>
                  </div>
                  @if (!s.current) { <p-button label="Log out" size="small" severity="secondary" [outlined]="true" [ariaLabel]="'Log out ' + s.device" (onClick)="revoke(s)" /> }
                </li>
              }
            </ul>
            @if (sessions().length > 1) { <p-button label="Log out all other devices" severity="danger" [text]="true" (onClick)="revokeOthers()" /> }
          </div>
        </section>
      }
    </div>
  `,
  styles: `
    .page { height: 100%; overflow-y: auto; padding: 36px 40px 60px; }
    header, section { max-width: 860px; margin: 0 auto; }
    header { margin-bottom: 28px; }
    h2 { font-size: 15px; }
    header p, .about p { margin: 5px 0 0; line-height: 1.5; }
    section { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 40px; padding: 28px 0; border-top: 1px solid var(--di-border); }
    form { display: flex; flex-direction: column; align-items: flex-start; max-width: 380px; }
    label { margin-bottom: 6px; font-size: 13px; font-weight: 550; }
    form input { width: 100%; margin-bottom: 16px; }
    form p { margin: -8px 0 16px; }
    app-theme-picker { max-width: 320px; }
    ul { list-style: none; margin: 0 0 10px; padding: 0; }
    li { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--di-border); }
    li:first-child { padding-top: 0; }
    li p { margin: 3px 0 0; }
    .small { font-size: 13px; }
    .tag { margin-left: 6px; padding: 2px 8px; border-radius: 20px; font-size: 12px; color: var(--di-success-text); background: var(--di-success-soft); }
    @media (max-width: 760px) { .page { padding: 24px 18px 40px; } section { grid-template-columns: 1fr; gap: 18px; } }
  `,
})
export class AccountComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  readonly roles = ROLE_LABEL;
  readonly sessions = signal<DeviceSession[]>([]);
  readonly savingName = signal(false);
  readonly savingPassword = signal(false);
  readonly passwordError = signal<string | null>(null);
  name = this.auth.user()?.name ?? '';
  current = '';
  next = '';

  ngOnInit(): void {
    this.loadSessions();
  }

  saveName(): void {
    this.savingName.set(true);
    this.auth.updateName(this.name.trim()).subscribe({
      next: () => {
        this.savingName.set(false);
        this.toast.add({ severity: 'success', summary: 'Name saved' });
      },
      error: (err) => {
        this.savingName.set(false);
        this.failed('Could not save your name', err);
      },
    });
  }

  changePassword(): void {
    this.savingPassword.set(true);
    this.passwordError.set(null);
    this.auth.changePassword(this.current, this.next).subscribe({
      next: () => {
        this.savingPassword.set(false);
        this.current = this.next = '';
        this.toast.add({ severity: 'success', summary: 'Password changed', detail: 'Your other devices were logged out.' });
        this.loadSessions();
      },
      error: (err) => {
        this.savingPassword.set(false);
        this.passwordError.set(errorText(err));
      },
    });
  }

  revoke(session: DeviceSession): void {
    this.auth.revoke(session.id).subscribe({ next: () => this.loadSessions(), error: (err) => this.failed('Could not log out that device', err) });
  }

  revokeOthers(): void {
    this.auth.revokeOthers().subscribe({ next: () => this.loadSessions(), error: (err) => this.failed('Could not log out your other devices', err) });
  }

  private loadSessions(): void {
    this.auth.sessions().subscribe({ next: (list) => this.sessions.set(list), error: (err) => this.failed('Could not load your devices', err) });
  }

  private failed(summary: string, err: unknown): void {
    this.toast.add({ severity: 'error', summary, detail: errorText(err) });
  }
}
