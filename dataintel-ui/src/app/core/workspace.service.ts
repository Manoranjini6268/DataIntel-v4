import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { CurrentUser } from './auth.service';

export type AssignableRole = 'ADMIN' | 'MEMBER';
export const ROLE_LABEL: Record<CurrentUser['role'], string> = { OWNER: 'Owner', ADMIN: 'Admin', MEMBER: 'Member' };

export interface Member {
  userId: number;
  name: string;
  email: string;
  role: CurrentUser['role'];
  joinedAt: string;
}

export interface Invite {
  id: number;
  email: string;
  role: AssignableRole;
  invitedBy: string;
  expiresAt: string;
  expired: boolean;
}

export interface InvitePreview {
  workspace: string;
  invitedBy: string;
  email: string;
  role: AssignableRole;
  hasAccount: boolean;
}

@Injectable({ providedIn: 'root' })
export class WorkspaceService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/workspace';

  team() {
    return this.http.get<{ members: Member[]; invites: Invite[] }>(`${this.base}/team`);
  }

  invite(email: string, role: AssignableRole) {
    return this.http.post(`${this.base}/invites`, { email, role });
  }

  resend(inviteId: number) {
    return this.http.post(`${this.base}/invites/${inviteId}/resend`, {});
  }

  withdraw(inviteId: number) {
    return this.http.delete(`${this.base}/invites/${inviteId}`);
  }

  changeRole(userId: number, role: AssignableRole) {
    return this.http.patch(`${this.base}/members/${userId}`, { role });
  }

  remove(userId: number) {
    return this.http.delete(`${this.base}/members/${userId}`);
  }

  leave() {
    return this.http.post(`${this.base}/leave`, {});
  }

  switchTo(workspaceId: number) {
    return this.http.post(`${this.base}/switch`, { workspaceId });
  }

  preview(token: string) {
    return this.http.post<InvitePreview>('/api/invites/preview', { token });
  }
}
