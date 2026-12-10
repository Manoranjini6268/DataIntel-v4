import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'chat' },
  { path: 'datasources', loadComponent: () => import('./modules/datasources/datasources.component').then((m) => m.DatasourcesComponent) },
  // One route for the chat page, with the conversation as a componentless child: moving
  // from /chat to /chat/:id (as a new conversation's first answer streams) keeps the same
  // page, so the answer in flight is not cancelled by the page being rebuilt.
  {
    path: 'chat',
    loadComponent: () => import('./modules/chat/chat.component').then((m) => m.ChatComponent),
    children: [{ path: ':id', children: [] }],
  },
  { path: 'dashboards', loadComponent: () => import('./modules/dashboards/dashboards.component').then((m) => m.DashboardsComponent) },
  { path: 'dashboards/:id', loadComponent: () => import('./modules/dashboards/dashboards.component').then((m) => m.DashboardsComponent) },
  { path: '**', redirectTo: 'chat' },
];
