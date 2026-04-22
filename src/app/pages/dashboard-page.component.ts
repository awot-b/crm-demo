import { CommonModule, CurrencyPipe, DecimalPipe, PercentPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PortfolioStoreService } from '../core/portfolio-store.service';
import { ReportChartComponent } from '../shared/report-chart.component';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [CommonModule, CurrencyPipe, DecimalPipe, PercentPipe, ReportChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-page.component.html',
  styleUrl: './dashboard-page.component.css'
})
export class DashboardPageComponent {
  private readonly store = inject(PortfolioStoreService);

  readonly summary = this.store.summary;
  readonly riskQueue = this.store.riskQueue;
  readonly repaymentReport = this.store.repaymentReport;
  readonly hydrated = this.store.hydrated;
  readonly storageEngine = this.store.storageEngine;
  readonly clientCount = this.store.clientCount;

  exposureWidth(outstanding: number): number {
    const totalOutstanding = this.summary().totalOutstanding;
    return totalOutstanding > 0 ? (outstanding / totalOutstanding) * 100 : 0;
  }
}
