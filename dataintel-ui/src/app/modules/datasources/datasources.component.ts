import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { PasswordModule } from 'primeng/password';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '@core/auth.service';
import { DatasourceService } from '@core/datasource.service';
import { ConnectionTestResult, Datasource, DatasourceForm, DatasourceType, Manifest } from '@core/models';

const DEFAULT_PORT: Record<DatasourceType, number> = { MYSQL: 3306, ELASTICSEARCH: 9200 };

function blankForm(type: DatasourceType = 'MYSQL'): DatasourceForm {
  return { name: '', type, host: 'localhost', port: DEFAULT_PORT[type], databaseName: '', username: '', password: '', useSsl: false };
}

@Component({
  selector: 'app-datasources',
  imports: [
    FormsModule, DatePipe, DecimalPipe, ButtonModule, DialogModule, InputTextModule, InputNumberModule, PasswordModule,
    SelectModule, ToggleSwitchModule, LucideAngularModule,
  ],
  templateUrl: './datasources.component.html',
  styleUrl: './datasources.component.scss',
})
export class DatasourcesComponent implements OnInit {
  private readonly api = inject(DatasourceService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  /** Owners and admins manage datasources; members ask questions of them. */
  readonly canManage = this.auth.canManageData;
  readonly inSample = this.auth.inSample;

  readonly datasources = signal<Datasource[]>([]);
  readonly loading = signal(true);
  readonly testingId = signal<number | null>(null);

  readonly typeOptions = [
    { label: 'MySQL', value: 'MYSQL' },
    { label: 'Elasticsearch', value: 'ELASTICSEARCH' },
  ];

  dialogOpen = false;
  editing: Datasource | null = null;
  form: DatasourceForm = blankForm();
  readonly saving = signal(false);
  readonly testingForm = signal(false);
  readonly formTest = signal<ConnectionTestResult | null>(null);
  readonly formError = signal<string | null>(null);

  schemaOpen = false;
  readonly schemaFor = signal<Datasource | null>(null);
  readonly schema = signal<Manifest | null>(null);
  readonly schemaLoading = signal(false);
  readonly schemaError = signal<string | null>(null);
  readonly schemaFilter = signal('');
  readonly filteredModels = computed(() => {
    const q = this.schemaFilter().trim().toLowerCase();
    const models = this.schema()?.models ?? [];
    return q ? models.filter((m) => m.name.toLowerCase().includes(q) || m.columns.some((c) => c.name.toLowerCase().includes(q))) : models;
  });

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.has('add')) {
      if (this.canManage()) this.openCreate();
      // Used once, so a reload does not open it again.
      void this.router.navigate([], { queryParams: {}, replaceUrl: true });
    }
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.list().subscribe({
      next: (list) => {
        this.datasources.set(list);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.toast.add({ severity: 'error', summary: 'Could not load datasources', detail: messageOf(err) });
      },
    });
  }

  openCreate(): void {
    this.editing = null;
    this.form = blankForm();
    this.resetFormState();
    this.dialogOpen = true;
  }

  openEdit(ds: Datasource): void {
    this.editing = ds;
    this.form = {
      name: ds.name, type: ds.type, host: ds.host, port: ds.port, databaseName: ds.databaseName === '*' ? '' : (ds.databaseName ?? ''),
      username: ds.username ?? '', password: '', useSsl: ds.useSsl,
    };
    this.resetFormState();
    this.dialogOpen = true;
  }

  onTypeChange(type: DatasourceType): void {
    if (!this.form.port || Object.values(DEFAULT_PORT).includes(this.form.port)) this.form.port = DEFAULT_PORT[type];
    this.formTest.set(null);
  }

  testForm(): void {
    this.testingForm.set(true);
    this.formTest.set(null);
    this.api.testUnsaved(this.form, this.editing?.id).subscribe({
      next: (result) => {
        this.formTest.set(result);
        this.testingForm.set(false);
      },
      error: (err) => {
        this.formTest.set({ ok: false, message: messageOf(err) });
        this.testingForm.set(false);
      },
    });
  }

  save(): void {
    if (!this.form.name.trim() || !this.form.host.trim()) {
      this.formError.set('A name and a host are required.');
      return;
    }
    if (this.form.type === 'MYSQL' && !this.form.databaseName.trim()) {
      this.formError.set('A MySQL datasource needs a database name.');
      return;
    }
    this.saving.set(true);
    this.formError.set(null);
    const first = !this.editing && !this.datasources().length;
    const request = this.editing ? this.api.update(this.editing.id, this.form) : this.api.create(this.form);
    request.subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.dialogOpen = false;
        this.toast.add(
          saved.status === 'CONNECTED'
            ? { severity: 'success', summary: `${saved.name} is connected` }
            : { severity: 'warn', summary: `${saved.name} was saved but could not connect`, detail: saved.lastError ?? '' },
        );
        // The first one: go straight to what can be asked of it.
        if (first && saved.status === 'CONNECTED') return this.chatWith(saved);
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        this.formError.set(messageOf(err));
      },
    });
  }

  test(ds: Datasource): void {
    this.testingId.set(ds.id);
    this.api.test(ds.id).subscribe({
      next: (result) => {
        this.testingId.set(null);
        this.toast.add(
          result.ok
            ? { severity: 'success', summary: `${ds.name} is reachable`, detail: result.serverVersion ? `Server ${result.serverVersion}` : '' }
            : { severity: 'error', summary: `${ds.name} could not connect`, detail: result.message },
        );
        this.load();
      },
      error: (err) => {
        this.testingId.set(null);
        this.toast.add({ severity: 'error', summary: 'Test failed', detail: messageOf(err) });
      },
    });
  }

  remove(ds: Datasource): void {
    this.confirm.confirm({
      header: `Delete ${ds.name}?`,
      message: 'Charts pinned from it are deleted with it. Chats stay, and the database itself is not touched.',
      acceptLabel: 'Delete',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text',
      accept: () =>
        this.api.remove(ds.id).subscribe({
          next: () => {
            this.toast.add({ severity: 'success', summary: `${ds.name} deleted` });
            this.load();
          },
          error: (err) => this.toast.add({ severity: 'error', summary: 'Could not delete', detail: messageOf(err) }),
        }),
    });
  }

  openSchema(ds: Datasource, refresh = false): void {
    this.schemaFor.set(ds);
    this.schemaOpen = true;
    this.schemaLoading.set(true);
    this.schemaError.set(null);
    if (!refresh) this.schema.set(null);
    this.api.schema(ds.id, refresh).subscribe({
      next: (manifest) => {
        this.schema.set(manifest);
        this.schemaLoading.set(false);
      },
      error: (err) => {
        this.schemaError.set(messageOf(err));
        this.schemaLoading.set(false);
      },
    });
  }

  chatWith(ds: Datasource): void {
    this.router.navigate(['/chat'], { queryParams: { datasourceId: ds.id } });
  }

  readonly statusLabel: Record<Datasource['status'], string> = { CONNECTED: 'Connected', FAILED: 'Connection failed', UNTESTED: 'Not tested yet' };

  /** What a database admin runs to give DataIntel a login that can only read. A bare underscore in a GRANT matches any character. */
  readerSql(): string {
    const database = this.form.databaseName.trim().replace(/`/g, '``').replace(/_/g, '\\_') || 'your_database';
    return `CREATE USER 'dataintel_reader'@'%' IDENTIFIED BY 'choose-a-password';\nGRANT SELECT ON \`${database}\`.* TO 'dataintel_reader'@'%';`;
  }

  copyReaderSql(): void {
    navigator.clipboard?.writeText(this.readerSql()).then(() => this.toast.add({ severity: 'info', summary: 'Copied', life: 1500 }));
  }

  private resetFormState(): void {
    this.formTest.set(null);
    this.formError.set(null);
    this.saving.set(false);
  }
}

export function messageOf(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    let body = err.error as { message?: string | string[] } | string | null;
    // A streamed request reads its body as text, so a JSON error arrives as a string.
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body) as { message?: string | string[] };
      } catch {
        /* not JSON: fall through */
      }
    }
    if (body && typeof body === 'object' && body.message) return Array.isArray(body.message) ? body.message.join('; ') : body.message;
    if (err.status === 0) return 'The API is not reachable.';
    return err.message;
  }
  return String(err);
}
