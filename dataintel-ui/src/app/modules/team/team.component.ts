import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { Observable, finalize } from 'rxjs';
import { AutofocusDirective } from '@core/autofocus.directive';
import { AuthService, errorText } from '@core/auth.service';
import { AssignableRole, Invite, Member, ROLE_LABEL, WorkspaceService } from '@core/workspace.service';

@Component({
  selector: 'app-team',
  imports: [FormsModule, DatePipe, ButtonModule, InputTextModule, SelectModule, AutofocusDirective],
  templateUrl: './team.component.html',
  styleUrl: './team.component.scss',
})
export class TeamComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly api = inject(WorkspaceService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);

  readonly user = this.auth.user;
  readonly canManage = this.auth.canManageData;
  readonly labels = ROLE_LABEL;
  readonly roleOptions: { label: string; value: AssignableRole }[] = [
    { label: 'Member', value: 'MEMBER' },
    { label: 'Admin', value: 'ADMIN' },
  ];

  readonly members = signal<Member[]>([]);
  readonly invites = signal<Invite[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly sending = signal(false);
  readonly inviteError = signal<string | null>(null);
  /** The row waiting on the server: "m3" or "i7". */
  readonly busy = signal<string | null>(null);
  readonly alone = computed(() => this.members().length === 1 && !this.invites().length);

  /** The workspace name being edited, or null. */
  readonly renaming = signal<string | null>(null);

  email = '';
  role: AssignableRole = 'MEMBER';

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.api.team().subscribe({
      next: ({ members, invites }) => {
        this.members.set(members);
        this.invites.set(invites);
        this.loadError.set(null);
        this.loading.set(false);
      },
      error: (err) => {
        this.loadError.set(errorText(err));
        this.loading.set(false);
      },
    });
  }

  /** The owner is fixed, and nobody changes their own role. */
  canChange(member: Member): boolean {
    return this.canManage() && member.role !== 'OWNER' && member.userId !== this.user()?.id;
  }

  rename(): void {
    const name = this.renaming()?.trim();
    if (!name) return;
    if (name === this.user()?.workspace.name) return this.renaming.set(null);
    this.auth.renameWorkspace(name).subscribe({
      next: () => {
        this.renaming.set(null);
        this.toast.add({ severity: 'success', summary: 'Workspace renamed', detail: name });
      },
      error: (err) => this.toast.add({ severity: 'error', summary: 'Could not rename the workspace', detail: errorText(err) }),
    });
  }

  invite(): void {
    const email = this.email.trim();
    this.inviteError.set(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return this.inviteError.set('Enter a valid email address.');
    this.sending.set(true);
    this.api.invite(email, this.role).pipe(finalize(() => this.sending.set(false))).subscribe({
      next: () => {
        this.email = '';
        this.toast.add({ severity: 'success', summary: 'Invitation sent', detail: email });
        this.load();
      },
      error: (err) => {
        this.inviteError.set(errorText(err));
        this.load(); // it may be saved even though its email failed
      },
    });
  }

  resend(invite: Invite): void {
    this.act(`i${invite.id}`, this.api.resend(invite.id), 'Invitation sent again', invite.email);
  }

  withdraw(invite: Invite): void {
    this.act(`i${invite.id}`, this.api.withdraw(invite.id), 'Invitation withdrawn', invite.email);
  }

  changeRole(member: Member, role: AssignableRole): void {
    if (role === member.role) return;
    this.act(`m${member.userId}`, this.api.changeRole(member.userId, role), `${member.name} is now ${role === 'ADMIN' ? 'an Admin' : 'a Member'}`);
  }

  remove(member: Member): void {
    this.confirm.confirm({
      header: `Remove ${member.name}?`,
      message: `They lose access to ${this.user()?.workspace.name} right away, and invitations they sent stop working. Their dashboards and datasources stay.`,
      acceptLabel: 'Remove',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: () => this.act(`m${member.userId}`, this.api.remove(member.userId), `${member.name} was removed`),
    });
  }

  leave(): void {
    this.confirm.confirm({
      header: `Leave ${this.user()?.workspace.name}?`,
      message: 'You lose access to its datasources, dashboards and your chats there. You will need a new invitation to come back.',
      acceptLabel: 'Leave',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: () =>
        this.api.leave().subscribe({
          next: () => location.assign('/login'),
          error: (err) => this.toast.add({ severity: 'error', summary: 'You could not leave', detail: errorText(err) }),
        }),
    });
  }

  private act(key: string, request: Observable<unknown>, summary: string, detail?: string): void {
    this.busy.set(key);
    request.pipe(finalize(() => this.busy.set(null))).subscribe({
      next: () => {
        this.toast.add({ severity: 'success', summary, detail });
        this.load();
      },
      error: (err) => {
        this.toast.add({ severity: 'error', summary: 'That did not work', detail: errorText(err) });
        this.load();
      },
    });
  }
}
