import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LucideAngularModule, ToastModule, ConfirmDialogModule],
  template: `
    <div class="shell">
      <nav class="rail">
        <div class="brand" title="DataIntel">
          <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M3 13h4v8H3zm7-6h4v14h-4zm7-4h4v18h-4z" /></svg>
        </div>
        <a routerLink="/chat" routerLinkActive="active" title="Chat"><lucide-icon name="message-square" [size]="20" /><span>Chat</span></a>
        <a routerLink="/dashboards" routerLinkActive="active" title="Dashboards"><lucide-icon name="layout-dashboard" [size]="20" /><span>Boards</span></a>
        <a routerLink="/datasources" routerLinkActive="active" title="Datasources"><lucide-icon name="database" [size]="20" /><span>Data</span></a>
      </nav>
      <main><router-outlet /></main>
    </div>
    <p-toast position="bottom-right" />
    <p-confirmdialog />
  `,
  styles: `
    .shell { display: flex; height: 100vh; }
    .rail { width: 72px; background: #10233a; display: flex; flex-direction: column; align-items: center; padding: 14px 0; gap: 6px; }
    .brand { color: #6fb6f0; margin-bottom: 18px; }
    .rail a { color: #9fb3c8; text-decoration: none; display: flex; flex-direction: column; align-items: center; gap: 4px;
      font-size: 11px; padding: 10px 0; width: 60px; border-radius: 10px; }
    .rail a:hover { background: rgba(255, 255, 255, .06); color: #fff; }
    .rail a.active { background: rgba(53, 142, 215, .22); color: #fff; }
    main { flex: 1; min-width: 0; overflow: hidden; }
  `,
})
export class AppComponent {}
