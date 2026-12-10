import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, importProvidersFrom, provideZoneChangeDetection } from '@angular/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideRouter } from '@angular/router';
import { definePreset } from '@primeuix/themes';
import Lara from '@primeuix/themes/lara';
import { MessageService, ConfirmationService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import {
  ArrowUp,
  ArrowLeft,
  ArrowRight,
  LayoutDashboard,
  Pin,
  PinOff,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheckBig,
  Code2,
  Copy,
  Database,
  Ellipsis,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Table2,
  ChartColumn,
  Trash2,
  X,
  LucideAngularModule,
} from 'lucide-angular';
import { routes } from './app.routes';

// The same blue Lara preset as CDMP's UI.
const BlueLara = definePreset(Lara, {
  semantic: {
    primary: {
      50: '#e3f2fd', 100: '#bbdefb', 200: '#90caf9', 300: '#64b5f6', 400: '#42a5f5', 500: '#2196f3',
      600: '#1e88e5', 700: '#1976d2', 800: '#1565c0', 900: '#0d47a1', 950: '#082f49',
    },
  },
});

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideHttpClient(withFetch()),
    provideAnimationsAsync(),
    providePrimeNG({ theme: { preset: BlueLara, options: { darkModeSelector: false } } }),
    importProvidersFrom(
      LucideAngularModule.pick({
        ArrowUp, ArrowLeft, ArrowRight, LayoutDashboard, Pin, PinOff, Check, ChevronDown, ChevronRight, CircleAlert, CircleCheckBig, Code2, Copy, Database, Ellipsis,
        LoaderCircle, MessageSquare, Pencil, Plus, RefreshCw, Sparkles, Square, Table2, ChartColumn, Trash2, X,
      }),
    ),
    MessageService,
    ConfirmationService,
  ],
};
