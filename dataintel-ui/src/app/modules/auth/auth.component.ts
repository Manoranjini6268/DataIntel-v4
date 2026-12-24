import { Component, DestroyRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { LucideAngularModule } from 'lucide-angular';
import { Observable, finalize } from 'rxjs';
import { AuthService, Challenge, errorText } from '@core/auth.service';
import { CodeInputComponent } from './code-input.component';

export type AuthMode = 'login' | 'register' | 'forgot';
type Purpose = 'register' | 'login' | 'reset';

const PASSWORD_MIN = 10;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Keeps a pending code across a reload: people leave the tab to read the email. */
const PENDING_KEY = 'di-pending-code';

interface Pending {
  purpose: Purpose;
  email: string;
  challengeId: string;
  resendAt: number;
}

/** Login, registration and password reset. All three can lead to the same "enter the code" step. */
@Component({
  selector: 'app-auth',
  imports: [FormsModule, RouterLink, LucideAngularModule, CodeInputComponent],
  templateUrl: './auth.component.html',
  styleUrl: './auth.component.scss',
})
export class AuthComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly codeInput = viewChild(CodeInputComponent);

  private readonly data = toSignal(this.route.data, { initialValue: this.route.snapshot.data });
  readonly mode = computed(() => this.data()['mode'] as AuthMode);
  readonly pending = signal<Pending | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly showPassword = signal(false);
  readonly code = signal('');
  private readonly now = signal(Date.now());
  readonly resendIn = computed(() => Math.max(0, Math.ceil(((this.pending()?.resendAt ?? 0) - this.now()) / 1000)));

  name = '';
  workspaceName = '';
  /** Filled in when an invitation sends someone here. */
  email = (history.state as { email?: string } | null)?.email ?? '';
  password = '';
  readonly passwordMin = PASSWORD_MIN;

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    // The same page serves all three routes: moving between them starts afresh, but the email typed is kept.
    effect(() => {
      const purpose: Purpose = ({ login: 'login', register: 'register', forgot: 'reset' } as const)[this.mode()];
      const saved = readPending();
      this.pending.set(saved?.purpose === purpose ? saved : null);
      if (saved?.purpose === purpose) this.email = saved.email;
      this.reset();
    });
  }

  submit(): void {
    const email = this.email.trim();
    if (this.mode() === 'register' && !this.name.trim()) return this.error.set('Enter your name.');
    if (!EMAIL.test(email)) return this.error.set('Enter a valid email address.');
    if (this.mode() === 'register') {
      if (this.password.length < PASSWORD_MIN) return this.error.set(`Use a password of at least ${PASSWORD_MIN} characters.`);
      const workspaceName = this.workspaceName.trim() || `${this.name.trim().split(/\s+/)[0]}'s workspace`;
      return this.startCode('register', this.auth.register({ name: this.name.trim(), workspaceName, email, password: this.password }));
    }
    if (this.mode() === 'forgot') return this.startCode('reset', this.auth.forgotPassword(email));
    if (!this.password) return this.error.set('Enter your password, or use an email code instead.');
    this.run(this.auth.login(email, this.password), () => this.enter());
  }

  emailCode(): void {
    if (!EMAIL.test(this.email.trim())) return this.error.set('Enter your email first, then we can send a code.');
    this.startCode('login', this.auth.requestLoginCode(this.email.trim()));
  }

  submitCode(): void {
    const pending = this.pending();
    if (!pending || this.busy()) return;
    if (this.code().length !== 6) return this.error.set('Enter the 6-digit code from the email.');
    if (pending.purpose === 'reset') {
      if (this.password.length < PASSWORD_MIN) return this.error.set(`Use a password of at least ${PASSWORD_MIN} characters.`);
      return this.run(this.auth.resetPassword(pending.challengeId, this.code(), this.password), () => this.enter(), true);
    }
    this.run(this.auth.verify(pending.challengeId, this.code()), () => this.enter(pending.purpose === 'register' ? '/welcome' : '/chat'), true);
  }

  /** Typing the last digit submits, except for a reset, which still needs the new password. */
  codeCompleted(): void {
    if (this.pending()?.purpose !== 'reset') this.submitCode();
  }

  resend(): void {
    const pending = this.pending();
    if (!pending || this.resendIn() > 0) return;
    this.run(this.auth.resend(pending.challengeId), (challenge) => {
      this.remember({ ...pending, resendAt: Date.now() + challenge.resendAfterSeconds * 1000 });
      this.code.set('');
      this.notice.set('A new code is on its way. The previous one no longer works.');
      this.codeInput()?.focus();
    });
  }

  startOver(): void {
    this.remember(null);
    this.reset();
  }

  private startCode(purpose: Purpose, request: Observable<Challenge>): void {
    this.run(request, (challenge) => {
      this.remember({ purpose, email: this.email.trim(), challengeId: challenge.challengeId, resendAt: Date.now() + challenge.resendAfterSeconds * 1000 });
      this.password = '';
      this.reset();
    });
  }

  private run<T>(request: Observable<T>, done: (value: T) => void, isCode = false): void {
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
    request.pipe(finalize(() => this.busy.set(false))).subscribe({
      next: done,
      error: (err) => {
        this.error.set(errorText(err));
        if (isCode && (err as { error?: { code?: string } }).error?.code?.startsWith('ERR_CODE')) {
          this.code.set('');
          this.codeInput()?.focus();
        }
      },
    });
  }

  private enter(home = '/chat'): void {
    this.remember(null);
    const next = this.route.snapshot.queryParamMap.get('next');
    // Only a path inside the app, never another site.
    void this.router.navigateByUrl(next?.startsWith('/') && !next.startsWith('//') ? next : home);
  }

  private remember(pending: Pending | null): void {
    this.now.set(Date.now());
    this.pending.set(pending);
    if (pending) sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    else sessionStorage.removeItem(PENDING_KEY);
  }

  private reset(): void {
    this.code.set('');
    this.error.set(null);
    this.notice.set(null);
    this.showPassword.set(false);
  }
}

function readPending(): Pending | null {
  try {
    return JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as Pending | null;
  } catch {
    return null;
  }
}
