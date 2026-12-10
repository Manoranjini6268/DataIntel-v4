import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'chat' },
  { path: 'datasources', loadComponent: () => import('./modules/datasources/datasources.component').then((m) => m.DatasourcesComponent) },
  { path: 'chat', loadComponent: () => import('./modules/chat/chat.component').then((m) => m.ChatComponent) },
  { path: 'chat/:id', loadComponent: () => import('./modules/chat/chat.component').then((m) => m.ChatComponent) },
  { path: 'dashboards', loadComponent: () => import('./modules/dashboards/dashboards.component').then((m) => m.DashboardsComponent) },
  { path: 'dashboards/:id', loadComponent: () => import('./modules/dashboards/dashboards.component').then((m) => m.DashboardsComponent) },
  { path: '**', redirectTo: 'chat' },
];
