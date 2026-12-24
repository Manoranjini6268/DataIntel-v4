import { Component, inject } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { ThemeChoice, ThemeService } from '@core/theme.service';

@Component({
  selector: 'app-theme-picker',
  imports: [LucideAngularModule],
  template: `
    <div class="seg" role="group" aria-label="Theme">
      @for (o of options; track o.value) {
        <button type="button" [class.on]="theme.choice() === o.value" [attr.aria-pressed]="theme.choice() === o.value" (click)="theme.choose(o.value)">
          <lucide-icon [name]="o.icon" [size]="14" /> {{ o.label }}
        </button>
      }
    </div>
  `,
  styles: `
    .seg { display: flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--di-hover); }
    button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; height: 28px; padding: 0 10px; border: 0; border-radius: 6px;
      background: none; font: inherit; font-size: 13px; color: var(--di-muted); cursor: pointer; }
    button:hover { color: var(--di-text); }
    button.on { background: var(--di-surface); color: var(--di-text); box-shadow: 0 0 0 1px var(--di-border); }
    @media (pointer: coarse) { button { height: 40px; } }
  `,
})
export class ThemePickerComponent {
  readonly theme = inject(ThemeService);
  readonly options: { value: ThemeChoice; label: string; icon: string }[] = [
    { value: 'light', label: 'Light', icon: 'sun' },
    { value: 'dark', label: 'Dark', icon: 'moon' },
    { value: 'system', label: 'System', icon: 'monitor' },
  ];
}
