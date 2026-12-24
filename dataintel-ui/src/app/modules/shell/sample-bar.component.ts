import { Component, inject, signal } from '@angular/core';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Observable } from 'rxjs';
import { errorText } from '@core/auth.service';
import { GettingStartedService } from '@core/getting-started.service';

/** Says, on every page of the sample, that its data is made up, and how to get out. */
@Component({
  selector: 'app-sample-bar',
  template: `
    <p><strong>Sample data</strong><span>Brightcup is a made-up shop.</span></p>
    <button type="button" class="press primary" [disabled]="busy()" (click)="leave()">Use my own data</button>
    <button type="button" class="press" [disabled]="busy()" (click)="remove()">Delete sample</button>
  `,
  styles: `
    :host { display: flex; align-items: center; gap: 4px; min-height: 40px; padding: 0 12px 0 20px; background: var(--di-accent-soft); font-size: 13px; }
    p { flex: 1; min-width: 0; margin: 0; }
    strong { font-weight: 600; }
    span { margin-left: 10px; }
    button { flex: none; min-height: 28px; padding: 0 10px; border: 0; border-radius: 6px; background: none; font: inherit; color: var(--di-text); cursor: pointer; }
    button:hover { background: var(--di-hover); }
    .primary { font-weight: 500; color: var(--di-accent-text); }
    @media (max-width: 640px) { :host { padding: 6px 8px 6px 16px; } button { min-height: 36px; } span { display: none; } }
  `,
})
export class SampleBarComponent {
  private readonly api = inject(GettingStartedService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  readonly busy = signal(false);

  leave(): void {
    // The welcome page moves on by itself once there is a datasource.
    this.go(this.api.leaveSample(), 'Could not switch workspace');
  }

  remove(): void {
    this.confirm.confirm({
      header: 'Delete the sample?',
      message: 'The sample shop goes, with every chat and dashboard you made in it. Your own workspace is not touched.',
      acceptLabel: 'Delete sample',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: () => this.go(this.api.deleteSample(), 'Could not delete the sample'),
    });
  }

  private go(request: Observable<unknown>, failed: string): void {
    this.busy.set(true);
    request.subscribe({
      next: () => location.assign('/welcome'),
      error: (err) => {
        this.busy.set(false);
        this.toast.add({ severity: 'error', summary: failed, detail: errorText(err) });
      },
    });
  }
}
