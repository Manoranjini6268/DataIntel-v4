import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface SetupSteps {
  connected: boolean;
  asked: boolean;
  pinned: boolean;
  invited: boolean;
}

/** Setting up a workspace, and the sample one to try things in. */
@Injectable({ providedIn: 'root' })
export class GettingStartedService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/getting-started';

  progress() {
    return this.http.get<{ sampleAvailable: boolean; steps: SetupSteps }>(this.base);
  }

  /** Switches this browser to the sample workspace. The page must then reload: nothing on it belongs there. */
  openSample() {
    return this.http.post<{ conversationId: number | null }>(`${this.base}/sample`, {});
  }

  leaveSample() {
    return this.http.post(`${this.base}/sample/leave`, {});
  }

  deleteSample() {
    return this.http.delete(`${this.base}/sample`);
  }
}
