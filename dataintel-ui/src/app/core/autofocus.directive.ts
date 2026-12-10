import { AfterViewInit, Directive, ElementRef, inject } from '@angular/core';

/**
 * Focuses (and selects) an input when Angular renders it. The `autofocus` attribute only
 * applies on page load, so an inline rename field shown later would otherwise sit unfocused.
 */
@Directive({ selector: '[appAutofocus]' })
export class AutofocusDirective implements AfterViewInit {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef);

  ngAfterViewInit(): void {
    setTimeout(() => {
      this.el.nativeElement.focus();
      this.el.nativeElement.select?.();
    });
  }
}
