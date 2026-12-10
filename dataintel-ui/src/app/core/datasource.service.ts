import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ConnectionTestResult, Datasource, DatasourceForm, Manifest } from './models';

@Injectable({ providedIn: 'root' })
export class DatasourceService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/datasources';

  list(): Observable<Datasource[]> {
    return this.http.get<Datasource[]>(this.base);
  }

  create(form: DatasourceForm): Observable<Datasource> {
    return this.http.post<Datasource>(this.base, clean(form));
  }

  update(id: number, form: DatasourceForm): Observable<Datasource> {
    return this.http.patch<Datasource>(`${this.base}/${id}`, clean(form));
  }

  remove(id: number): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(`${this.base}/${id}`);
  }

  test(id: number): Observable<ConnectionTestResult> {
    return this.http.post<ConnectionTestResult>(`${this.base}/${id}/test`, {});
  }

  /** Tests the form as it stands; `datasourceId` lets an edit reuse the stored password. */
  testUnsaved(form: DatasourceForm, datasourceId?: number): Observable<ConnectionTestResult> {
    const { name: _name, ...connection } = clean(form);
    return this.http.post<ConnectionTestResult>(`${this.base}/test`, { ...connection, ...(datasourceId ? { datasourceId } : {}) });
  }

  schema(id: number, refresh = false): Observable<Manifest> {
    return this.http.get<Manifest>(`${this.base}/${id}/schema`, { params: refresh ? { refresh: 'true' } : {} });
  }
}

/** Blank optional fields are left out, so the API applies its defaults (and keeps a stored password). */
function clean(form: DatasourceForm): Partial<DatasourceForm> {
  return Object.fromEntries(
    Object.entries(form).filter(([, value]) => value !== '' && value !== null && value !== undefined),
  ) as Partial<DatasourceForm>;
}
