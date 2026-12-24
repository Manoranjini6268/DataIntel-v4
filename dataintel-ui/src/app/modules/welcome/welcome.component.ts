import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { forkJoin } from 'rxjs';
import { AuthService } from '@core/auth.service';
import { DatasourceService } from '@core/datasource.service';
import { GettingStartedService } from '@core/getting-started.service';
import { OpenSampleComponent } from './open-sample.component';

/** The first page of a new workspace: connect a database, or try the sample. */
@Component({
  selector: 'app-welcome',
  imports: [ButtonModule, RouterLink, OpenSampleComponent],
  template: `
    @if (ready()) {
      <div class="page">
        <h1>Welcome, {{ firstName() }}. Where is your data?</h1>
        <section>
          <div>
            <h2>In my own database</h2>
            <p>Works with MySQL and Elasticsearch. Have the host, the database name and a login ready. A read-only login is enough, because DataIntel never changes your data.</p>
          </div>
          <p-button label="Connect a database" (onClick)="connect()" />
        </section>
        @if (sampleAvailable()) {
          <section>
            <div>
              <h2>I want to look around first</h2>
              <p>Open Brightcup, a made-up coffee equipment shop with 18 months of orders. It comes with a finished chat and a dashboard, and you can ask it anything. It stays separate from {{ auth.user()?.workspace?.name }}.</p>
            </div>
            <app-open-sample />
          </section>
        }
        <a routerLink="/chat">Skip this for now</a>
      </div>
    }
  `,
  styles: `
    :host { display: block; height: 100%; overflow: auto; }
    .page { box-sizing: border-box; display: flex; flex-direction: column; justify-content: safe center; min-height: 100%; max-width: 808px; margin: 0 auto; padding: 40px 24px 10vh; }
    h1 { margin-bottom: 28px; font-size: 28px; line-height: 1.2; letter-spacing: -.03em; text-wrap: balance; }
    section { display: flex; align-items: center; justify-content: space-between; gap: 40px; padding: 24px 0; border-top: 1px solid var(--di-border); }
    section > :last-child { flex: none; max-width: 200px; }
    h2 { font-size: 17px; letter-spacing: -.01em; }
    p { max-width: 54ch; margin: 6px 0 0; line-height: 1.55; color: var(--di-muted); text-wrap: pretty; }
    a { align-self: flex-start; padding: 8px 0; margin-top: 12px; color: var(--di-muted); }
    a:hover { color: var(--di-text); }
    @media (max-width: 640px) {
      .page { justify-content: flex-start; padding: 28px 20px; }
      h1 { font-size: 24px; }
      section { flex-direction: column; align-items: flex-start; gap: 16px; }
      section > :last-child { max-width: none; }
    }
  `,
})
export class WelcomeComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly datasources = inject(DatasourceService);
  private readonly started = inject(GettingStartedService);

  readonly ready = signal(false);
  readonly sampleAvailable = signal(false);
  readonly firstName = computed(() => this.auth.user()?.name.split(/\s+/)[0] ?? '');

  ngOnInit(): void {
    if (!this.auth.canManageData()) return this.skip();
    forkJoin([this.datasources.list(), this.started.progress()]).subscribe({
      next: ([list, progress]) => {
        if (list.length) return this.skip(); // set up already
        this.sampleAvailable.set(progress.sampleAvailable);
        this.ready.set(true);
      },
      error: () => this.skip(),
    });
  }

  connect(): void {
    void this.router.navigate(['/datasources'], { queryParams: { add: 1 } });
  }

  private skip(): void {
    void this.router.navigateByUrl('/chat', { replaceUrl: true });
  }
}
