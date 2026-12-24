import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '@core/auth.service';
import { GettingStartedService, SetupSteps } from '@core/getting-started.service';
import { OpenSampleComponent } from './open-sample.component';

/** In the order they help: each needs the one before it, except inviting. */
const STEPS: { key: keyof SetupSteps; label: string; link?: string; params?: Record<string, number> }[] = [
  { key: 'connected', label: 'Connect a database', link: '/datasources', params: { add: 1 } },
  { key: 'asked', label: 'Ask it a question' },
  { key: 'pinned', label: 'Pin a chart from an answer' },
  { key: 'invited', label: 'Invite a teammate', link: '/team' },
];
const HIDDEN_KEY = 'di-setup-hidden';

/** What is left to set up in this workspace. Gone once it is all done, or when hidden. */
@Component({
  selector: 'app-setup-progress',
  imports: [RouterLink, LucideAngularModule, OpenSampleComponent],
  template: `
    @if (steps(); as s) {
      <section aria-labelledby="setup-title">
        <header><h2 id="setup-title">Set up {{ auth.user()?.workspace?.name }}</h2><button type="button" (click)="hide()">Hide</button></header>
        <ul>
          @for (step of s; track step.key) {
            <li [class.done]="step.done">
              <lucide-icon [name]="step.done ? 'circle-check-big' : 'circle'" [size]="15" />
              @if (step.link && !step.done) { <a [routerLink]="step.link" [queryParams]="step.params">{{ step.label }}</a> } @else { <span>{{ step.label }}</span> }
              @if (step.done) { <span class="sr">, done</span> }
            </li>
          }
        </ul>
        @if (sample()) { <div class="sample"><p>No database at hand? Try a made-up shop.</p><app-open-sample size="small" /></div> }
      </section>
    }
  `,
  styles: `
    section { box-sizing: border-box; width: 100%; max-width: 760px; margin: 24px auto 0; padding: 14px; border-top: 1px solid var(--di-border); }
    header { display: flex; justify-content: space-between; align-items: baseline; }
    h2 { font-size: 13px; }
    button { padding: 4px 0; border: 0; background: none; font: inherit; font-size: 13px; color: var(--di-muted); cursor: pointer; }
    button:hover { color: var(--di-text); }
    ul { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin: 8px 0 0; padding: 0; list-style: none; }
    li { display: flex; align-items: center; gap: 9px; min-height: 28px; }
    li.done { color: var(--di-faint); }
    lucide-icon { color: var(--di-faint); }
    .done lucide-icon { color: var(--di-success-text); }
    a { color: var(--di-accent-text); font-weight: 500; }
    .sample { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-top: 12px; }
    p { margin: 0; color: var(--di-muted); }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    @media (max-width: 520px) { ul { grid-template-columns: 1fr; } li { min-height: 36px; } }
  `,
})
export class SetupProgressComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly api = inject(GettingStartedService);

  private readonly done = signal<SetupSteps | null>(null);
  private readonly sampleAvailable = signal(false);
  readonly steps = computed(() => {
    const done = this.done();
    return done && Object.values(done).some((d) => !d) ? STEPS.map((s) => ({ ...s, done: done[s.key] })) : null;
  });
  readonly sample = computed(() => this.sampleAvailable() && !this.done()?.connected);

  ngOnInit(): void {
    if (!this.auth.canManageData() || this.hiddenIn().includes(this.workspaceId())) return;
    this.api.progress().subscribe({
      next: ({ sampleAvailable, steps }) => {
        this.sampleAvailable.set(sampleAvailable);
        this.done.set(steps);
      },
      error: () => undefined, // a reminder, not worth an error
    });
  }

  hide(): void {
    this.done.set(null);
    localStorage.setItem(HIDDEN_KEY, [...this.hiddenIn(), this.workspaceId()].join(','));
  }

  private workspaceId(): string {
    return String(this.auth.user()?.workspace.id);
  }

  private hiddenIn(): string[] {
    return (localStorage.getItem(HIDDEN_KEY) ?? '').split(',').filter(Boolean);
  }
}
