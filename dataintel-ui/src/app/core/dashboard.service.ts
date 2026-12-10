import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ChartPin, DashboardDetail, DashboardSummary, PinnedChart } from './models';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/dashboards';

  list(): Observable<DashboardSummary[]> {
    return this.http.get<DashboardSummary[]>(this.base);
  }

  get(id: number): Observable<DashboardDetail> {
    return this.http.get<DashboardDetail>(`${this.base}/${id}`);
  }

  create(name: string): Observable<DashboardSummary> {
    return this.http.post<DashboardSummary>(this.base, { name });
  }

  rename(id: number, name: string): Observable<unknown> {
    return this.http.patch(`${this.base}/${id}`, { name });
  }

  remove(id: number): Observable<unknown> {
    return this.http.delete(`${this.base}/${id}`);
  }

  /** Pins a chart of an answer; `dashboardId` omitted pins to the first dashboard, creating one if needed. */
  pin(messageId: number, chartIndex: number, dashboardId?: number): Observable<PinnedChart> {
    return this.http.post<PinnedChart>(`${this.base}/${dashboardId ?? 'default'}/charts`, { messageId, chartIndex });
  }

  pins(conversationId: number): Observable<ChartPin[]> {
    return this.http.get<ChartPin[]>(`${this.base}/pins/conversation/${conversationId}`);
  }

  unpin(dashboardId: number, chartId: number): Observable<unknown> {
    return this.http.delete(`${this.base}/${dashboardId}/charts/${chartId}`);
  }

  renameChart(dashboardId: number, chartId: number, title: string): Observable<unknown> {
    return this.http.patch(`${this.base}/${dashboardId}/charts/${chartId}`, { title });
  }

  refreshChart(dashboardId: number, chartId: number): Observable<PinnedChart> {
    return this.http.post<PinnedChart>(`${this.base}/${dashboardId}/charts/${chartId}/refresh`, {});
  }

  refreshAll(dashboardId: number): Observable<DashboardDetail> {
    return this.http.post<DashboardDetail>(`${this.base}/${dashboardId}/refresh`, {});
  }

  /** Saves the board's grid: every chart's place (column, row) and size. */
  saveLayout(dashboardId: number, charts: { id: number; x: number; y: number; width: number; height: number }[]): Observable<DashboardDetail> {
    return this.http.put<DashboardDetail>(`${this.base}/${dashboardId}/layout`, { charts });
  }

  reorder(dashboardId: number, chartIds: number[]): Observable<DashboardDetail> {
    return this.http.post<DashboardDetail>(`${this.base}/${dashboardId}/charts/order`, { chartIds });
  }
}
