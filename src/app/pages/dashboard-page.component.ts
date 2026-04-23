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
  readonly stagePipeline = this.store.stagePipeline;
  readonly interactionMix = this.store.interactionMix;
  readonly ownerPerformance = this.store.ownerPerformance;
  readonly behaviorPatterns = this.store.behaviorPatterns;
  readonly pipelineChart = this.store.pipelineChart;
  readonly touchpointChart = this.store.touchpointChart;

  readonly hydrated = this.store.hydrated;
  readonly storageEngine = this.store.storageEngine;
  readonly contactCount = this.store.contactCount;

  stageWidth(count: number): number {
    const total = this.summary().totalContacts;
    return total > 0 ? (count / total) * 100 : 0;
  }
}
