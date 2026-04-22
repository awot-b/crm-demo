import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CreateClientInput } from '../core/models';

@Component({
  selector: 'app-borrower-form',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './borrower-form.component.html',
  styleUrl: './borrower-form.component.css'
})
export class BorrowerFormComponent {
  @Output() submitted = new EventEmitter<CreateClientInput>();
  @Output() cancelled = new EventEmitter<void>();

  draft: CreateClientInput = this.createDefaultDraft();

  submit(): void {
    if (!this.draft.fullName.trim() || !this.draft.businessType.trim()) {
      return;
    }

    this.submitted.emit({
      ...this.draft,
      fullName: this.draft.fullName.trim(),
      phone: this.draft.phone.trim(),
      village: this.draft.village.trim(),
      businessType: this.draft.businessType.trim()
    });
    this.draft = this.createDefaultDraft();
  }

  cancel(): void {
    this.cancelled.emit();
  }

  private createDefaultDraft(): CreateClientInput {
    return {
      fullName: '',
      phone: '',
      village: '',
      branch: 'Addis Central',
      assignedOfficer: 'Officer Miki',
      segment: 'individual',
      businessType: '',
      loanAmount: 50000,
      dueInDays: 15,
      latitude: 8.98,
      longitude: 38.76
    };
  }
}
