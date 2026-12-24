import { AfterViewInit, Component, ElementRef, computed, input, model, output, signal, viewChild } from '@angular/core';

const LENGTH = 6;

/**
 * Six cells drawn over one real input, so paste, autofill from the keyboard and screen
 * readers work as they do for any field.
 */
@Component({
  selector: 'app-code-input',
  template: `
    <div class="cells" [class.focused]="focused()" [class.invalid]="invalid()">
      <input #field type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="20" aria-label="6-digit code"
        [attr.aria-invalid]="invalid()" [disabled]="disabled()" [value]="value()" (input)="onInput()" (focus)="focused.set(true)" (blur)="focused.set(false)" />
      @for (i of positions; track i) {
        <span class="cell" aria-hidden="true" [class.current]="i === current()">{{ value()[i] ?? '' }}</span>
      }
    </div>
  `,
  styles: `
    .cells { position: relative; display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; }
    input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; font-size: 16px; cursor: text; }
    .cell { height: 58px; display: grid; place-items: center; border: 1px solid var(--di-border-strong); border-radius: 12px; background: var(--di-surface);
      font-size: 24px; font-weight: 600; font-variant-numeric: tabular-nums; transition: border-color .15s, box-shadow .15s; }
    .cell:nth-of-type(3) { margin-right: 6px; }
    .focused .current { border-color: var(--di-accent); box-shadow: 0 0 0 3px var(--di-accent-ring); }
    .invalid .cell { border-color: var(--di-danger-text); }
    @media (max-width: 420px) { .cells { gap: 6px; } .cell { height: 50px; font-size: 20px; } }
  `,
})
export class CodeInputComponent implements AfterViewInit {
  readonly value = model('');
  readonly invalid = input(false);
  readonly disabled = input(false);
  /** All six digits are in. */
  readonly completed = output<string>();

  readonly positions = Array.from({ length: LENGTH }, (_, i) => i);
  readonly focused = signal(false);
  readonly current = computed(() => Math.min(this.value().length, LENGTH - 1));
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  ngAfterViewInit(): void {
    this.focus();
  }

  focus(): void {
    setTimeout(() => this.field().nativeElement.focus());
  }

  onInput(): void {
    const el = this.field().nativeElement;
    const digits = el.value.replace(/\D/g, '').slice(0, LENGTH);
    el.value = digits;
    if (digits === this.value()) return;
    this.value.set(digits);
    if (digits.length === LENGTH) this.completed.emit(digits);
  }
}
