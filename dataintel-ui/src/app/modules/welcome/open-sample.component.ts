import { Component, inject, input, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { errorText } from '@core/auth.service';
import { GettingStartedService } from '@core/getting-started.service';

/** Opens the sample workspace. Making it runs real queries, which takes a moment the first time. */
@Component({
  selector: 'app-open-sample',
  imports: [ButtonModule],
  template: `
    <p-button [label]="busy() ? 'Preparing the sample' : 'Open the sample'" severity="secondary" [outlined]="true" [size]="size()" [loading]="busy()" (onClick)="open()" />
    @if (error()) { <p role="alert">{{ error() }}</p> }
  `,
  styles: `p { margin: 8px 0 0; font-size: 13px; color: var(--di-danger-text); }`,
})
export class OpenSampleComponent {
  private readonly api = inject(GettingStartedService);
  readonly size = input<'small' | undefined>();
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  open(): void {
    this.busy.set(true);
    this.error.set(null);
    this.api.openSample().subscribe({
      next: ({ conversationId }) => location.assign(conversationId ? `/chat/${conversationId}` : '/chat'),
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.code === 'ERR_SAMPLE_FAILED' ? err.error.message : errorText(err));
      },
    });
  }
}
