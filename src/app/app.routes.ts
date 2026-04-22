import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    loadComponent: () =>
      import('./pages/dashboard-page.component').then((m) => m.DashboardPageComponent)
  },
  {
    path: 'crm',
    loadComponent: () => import('./pages/crm-page.component').then((m) => m.CrmPageComponent)
  },
  { path: '**', redirectTo: 'dashboard' }
];
