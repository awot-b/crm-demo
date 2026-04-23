import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CreateContactInput, LeadStage } from '../core/models';

@Component({
  selector: 'app-contact-form',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './contact-form.component.html',
  styleUrl: './contact-form.component.css'
})
export class ContactFormComponent {
  @Output() submitted = new EventEmitter<CreateContactInput>();
  @Output() cancelled = new EventEmitter<void>();

  readonly ownerOptions = ['Miki', 'Selam', 'Dawit', 'Ruth', 'Abel', 'Marta'];
  readonly stageOptions: Array<{ value: LeadStage; label: string }> = [
    { value: 'initial-contact', label: 'Initial Contact' },
    { value: 'qualified', label: 'Qualified' },
    { value: 'proposal', label: 'Proposal' },
    { value: 'negotiation', label: 'Negotiation' }
  ];

  draft: CreateContactInput = this.createDefaultDraft();

  submit(): void {
    if (!this.draft.fullName.trim() || !this.draft.email.trim() || !this.draft.company.trim()) {
      return;
    }

    this.submitted.emit({
      ...this.draft,
      fullName: this.draft.fullName.trim(),
      email: this.draft.email.trim().toLowerCase(),
      phone: this.draft.phone.trim(),
      company: this.draft.company.trim(),
      title: this.draft.title.trim(),
      owner: this.draft.owner.trim(),
      city: this.draft.city.trim(),
      country: this.draft.country.trim(),
      notes: this.draft.notes.trim(),
      social: {
        linkedin: this.draft.social.linkedin.trim(),
        x: this.draft.social.x.trim(),
        telegram: this.draft.social.telegram.trim()
      },
      leadScore: Number(this.draft.leadScore),
      estimatedDealValue: Number(this.draft.estimatedDealValue)
    });

    this.draft = this.createDefaultDraft();
  }

  cancel(): void {
    this.cancelled.emit();
  }

  private createDefaultDraft(): CreateContactInput {
    return {
      fullName: '',
      email: '',
      phone: '',
      company: '',
      title: 'Operations Manager',
      owner: 'Miki',
      city: 'Addis Ababa',
      country: 'Ethiopia',
      social: {
        linkedin: '',
        x: '',
        telegram: ''
      },
      stage: 'initial-contact',
      leadScore: 68,
      estimatedDealValue: 65000,
      notes: ''
    };
  }
}
