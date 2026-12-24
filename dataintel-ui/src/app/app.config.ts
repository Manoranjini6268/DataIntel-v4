import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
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
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Table2,
  ChartColumn,
  Trash2,
  Users,
  X,
  LucideAngularModule,
} from 'lucide-angular';
import { routes } from './app.routes';
import { sessionInterceptor } from '@core/auth.service';

// Lara in DataIntel's accent; the same blue as --di-accent in styles.scss.
const BlueLara = definePreset(Lara, {
  semantic: {
    primary: {
      50: '#eef3ff', 100: '#dbe6ff', 200: '#bccfff', 300: '#8fafff', 400: '#5d8aff', 500: '#2f6bff',
      600: '#1f58e6', 700: '#1a48bd', 800: '#1b3f97', 900: '#1c3877', 950: '#142347',
    },
  },
});

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideHttpClient(withFetch(), withInterceptors([sessionInterceptor])),
    provideAnimationsAsync(),
    providePrimeNG({ theme: { preset: BlueLara, options: { darkModeSelector: false } } }),
    importProvidersFrom(
      LucideAngularModule.pick({
        ArrowUp, ArrowLeft, ArrowRight, LayoutDashboard, Pin, PinOff, Check, ChevronDown, ChevronRight, CircleAlert, CircleCheckBig, Code2, Copy, Database, Ellipsis,
        LoaderCircle, Mail, MessageSquare, Pencil, Plus, RefreshCw, Sparkles, Square, Table2, ChartColumn, Trash2, Users, X,
      }),
    ),
    MessageService,
    ConfirmationService,
  ],
};
