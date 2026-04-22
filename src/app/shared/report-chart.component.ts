import { CommonModule, CurrencyPipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { RepaymentReportPoint } from '../core/models';

@Component({
  selector: 'app-report-chart',
  standalone: true,
  imports: [CommonModule, DecimalPipe, CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './report-chart.component.html',
  styleUrl: './report-chart.component.css'
})
export class ReportChartComponent {
  @Input({ required: true }) points: RepaymentReportPoint[] = [];

  chartWidth(value: number): number {
    if (Number.isNaN(value)) {
      return 0;
    }
    return Math.max(0, Math.min(100, value));
  }
}
