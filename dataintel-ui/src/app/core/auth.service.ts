import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Observable, catchError, firstValueFrom, map, of, tap, throwError } from 'rxjs';

export interface Workspace {
  id: number;
  name: string;
  /** The made-up shop to try things on. It cannot be changed or shared. */
  sample: boolean;
}

export interface CurrentUser {
  id: number;
  name: string;
  email: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  workspace: Workspace;
  /** Every workspace the user is in, this one included. */
  workspaces: Workspace[];
}

export interface Challenge {
  challengeId: string;
  resendAfterSeconds: number;
}

export interface DeviceSession {
  id: number;
  device: string;
  ip: string;
  lastSeenAt: string;
  current: boolean;
}

/** Who is signed in. The session itself is an httpOnly cookie this code cannot read. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/auth';

  /** Undefined until the first check, null when signed out. */
  private readonly state = signal<CurrentUser | null | undefined>(undefined);
  readonly user = computed(() => this.state() ?? null);
  readonly inSample = computed(() => !!this.user()?.workspace.sample);
  readonly canManageData = computed(() => !this.inSample() && ['OWNER', 'ADMIN'].includes(this.user()?.role ?? ''));

  /** The signed-in user, asking the API only the first time. */
  load(): Observable<CurrentUser | null> {
    const known = this.state();
    if (known !== undefined) return of(known);
    return this.http.get<CurrentUser>(`${this.base}/me`).pipe(
      tap((user) => this.state.set(user)),
      catchError((err: HttpErrorResponse) => {
        if (err.status !== 401) return throwError(() => err);
        this.state.set(null);
        return of(null);
      }),
    );
  }

  register(form: { name: string; workspaceName: string; email: string; password: string }) {
    return this.http.post<Challenge>(`${this.base}/register`, form);
  }

  login(email: string, password: string) {
    return this.signedIn(this.http.post<CurrentUser>(`${this.base}/login`, { email, password }));
  }

  requestLoginCode(email: string) {
    return this.http.post<Challenge>(`${this.base}/login-code`, { email });
  }

  forgotPassword(email: string) {
    return this.http.post<Challenge>(`${this.base}/forgot-password`, { email });
  }

  resend(challengeId: string) {
    return this.http.post<Challenge>(`${this.base}/resend`, { challengeId });
  }

  verify(challengeId: string, code: string) {
    return this.signedIn(this.http.post<CurrentUser>(`${this.base}/verify`, { challengeId, code }));
  }

  resetPassword(challengeId: string, code: string, password: string) {
    return this.signedIn(this.http.post<CurrentUser>(`${this.base}/reset-password`, { challengeId, code, password }));
  }

  /** Creates an account from an invitation and joins its workspace. */
  joinByInvite(token: string, name: string, password: string) {
    return this.signedIn(this.http.post<CurrentUser>('/api/invites/register', { token, name, password }));
  }

  acceptInvite(token: string) {
    return this.signedIn(this.http.post<CurrentUser>('/api/invites/accept', { token }));
  }

  changePassword(currentPassword: string, password: string) {
    return this.http.post(`${this.base}/change-password`, { currentPassword, password });
  }

  updateName(name: string) {
    return this.signedIn(this.http.patch<CurrentUser>(`${this.base}/me`, { name }));
  }

  renameWorkspace(name: string) {
    return this.signedIn(this.http.patch<CurrentUser>('/api/workspace', { name }));
  }

  sessions() {
    return this.http.get<DeviceSession[]>(`${this.base}/sessions`);
  }

  revoke(sessionId: number) {
    return this.http.delete(`${this.base}/sessions/${sessionId}`);
  }

  revokeOthers() {
    return this.http.delete(`${this.base}/sessions`);
  }

  /**
   * Reloads the page once signed out, so nothing of this user's stays in memory for the
   * next. A session that had already ended counts as signed out.
   */
  async logout(next = '/login'): Promise<void> {
    await firstValueFrom(
      this.http.post(`${this.base}/logout`, {}).pipe(catchError((err: HttpErrorResponse) => (err.status === 401 ? of(null) : throwError(() => err)))),
    );
    location.assign(next);
  }

  /** The API said the session is over. */
  expired(): void {
    this.state.set(null);
  }

  private signedIn(request: Observable<CurrentUser>): Observable<CurrentUser> {
    return request.pipe(tap((user) => this.state.set(user)));
  }
}

/** Sends a signed-out visitor to log in, and back to where they were going afterwards. */
export const signedInGuard: CanActivateFn = (_route, state) => {
  const router = inject(Router);
  return inject(AuthService)
    .load()
    .pipe(
      map((user) => (user ? true : router.createUrlTree(['/login'], state.url === '/' ? {} : { queryParams: { next: state.url } }))),
      // The API is down: the login page can say so, a blank page cannot.
      catchError(() => of(router.createUrlTree(['/login'], { queryParams: { next: state.url } }))),
    );
};

export const signedOutGuard: CanActivateFn = () => {
  const router = inject(Router);
  return inject(AuthService)
    .load()
    .pipe(
      map((user) => (user ? router.createUrlTree(['/chat']) : true)),
      catchError(() => of(true)),
    );
};

/** A session that ends while the app is open goes back to the login page. */
export const sessionInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return next(req).pipe(
    tap({
      error: (err: unknown) => {
        if (!(err instanceof HttpErrorResponse) || err.status !== 401 || !auth.user()) return;
        auth.expired();
        void router.navigate(['/login'], { queryParams: { next: router.url } });
      },
    }),
  );
};

/** What to tell the user about a failed request: the API's own words when it has some. */
export function errorText(err: unknown): string {
  const body = err instanceof HttpErrorResponse ? (err.error as { message?: string | string[] } | null) : null;
  const message = Array.isArray(body?.message) ? body.message[0] : body?.message;
  if (message && (err as HttpErrorResponse).status < 500) return message;
  return 'Something went wrong. Check your connection and try again.';
}
