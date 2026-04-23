import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    loadComponent: () =>
      import('./pages/dashboard-page.component').then((m) => m.DashboardPageComponent)
  },
  { path: 'crm', pathMatch: 'full', redirectTo: 'crm/contacts' },
  {
    path: 'crm/contacts',
    loadComponent: () => import('./pages/crm-page.component').then((m) => m.CrmPageComponent)
  },
  {
    path: 'crm/pipeline',
    loadComponent: () =>
      import('./pages/pipeline-board-page.component').then((m) => m.PipelineBoardPageComponent)
  },
  {
    path: 'crm/timeline',
    loadComponent: () =>
      import('./pages/touchpoint-timeline-page.component').then((m) => m.TouchpointTimelinePageComponent)
  },
  { path: '**', redirectTo: 'dashboard' }
];
