import { Routes } from '@angular/router';
import { signedInGuard, signedOutGuard } from '@core/auth.service';

const loadAuth = () => import('./modules/auth/auth.component').then((m) => m.AuthComponent);

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'chat' },
  { path: 'login', loadComponent: loadAuth, canActivate: [signedOutGuard], data: { mode: 'login' }, title: 'Log in · DataIntel' },
  { path: 'register', loadComponent: loadAuth, canActivate: [signedOutGuard], data: { mode: 'register' }, title: 'Create your account · DataIntel' },
  { path: 'forgot-password', loadComponent: loadAuth, canActivate: [signedOutGuard], data: { mode: 'forgot' }, title: 'Reset your password · DataIntel' },
  { path: 'invite', loadComponent: () => import('./modules/auth/invite.component').then((m) => m.InviteComponent), title: 'Your invitation · DataIntel', data: { bare: true } },
  {
    path: '',
    canActivate: [signedInGuard],
    title: 'DataIntel',
    children: [
      { path: 'welcome', loadComponent: () => import('./modules/welcome/welcome.component').then((m) => m.WelcomeComponent), title: 'Welcome · DataIntel' },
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
      { path: 'team', loadComponent: () => import('./modules/team/team.component').then((m) => m.TeamComponent) },
      { path: 'account', loadComponent: () => import('./modules/account/account.component').then((m) => m.AccountComponent) },
    ],
  },
  { path: '**', redirectTo: 'chat' },
];
