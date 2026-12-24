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
  Circle,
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
  PanelLeft,
  Menu,
  SquarePen,
  ChevronsUpDown,
  LogOut,
  Sun,
  Moon,
  Monitor,
  UserRound,
  Search,
  X,
  LucideAngularModule,
} from 'lucide-angular';
import { routes } from './app.routes';
import { sessionInterceptor } from '@core/auth.service';

// Lara on DataIntel's own tokens, so both themes come from styles.scss alone.
const scheme = {
  primary: { color: '{primary.500}', contrastColor: 'var(--di-on-accent)', hoverColor: '{primary.600}', activeColor: '{primary.700}' },
  highlight: { background: 'var(--di-accent-soft)', focusBackground: 'var(--di-accent-soft)', color: 'var(--di-accent-text)', focusColor: 'var(--di-accent-text)' },
  text: { color: 'var(--di-text)', hoverColor: 'var(--di-text)', mutedColor: 'var(--di-muted)', hoverMutedColor: 'var(--di-text)' },
  content: { background: 'var(--di-surface)', hoverBackground: 'var(--di-hover)', borderColor: 'var(--di-border)', color: 'var(--di-text)', hoverColor: 'var(--di-text)' },
  formField: {
    background: 'var(--di-surface)', disabledBackground: 'var(--di-bg)', filledBackground: 'var(--di-surface)',
    borderColor: 'var(--di-border-strong)', hoverBorderColor: 'var(--di-faint)', focusBorderColor: 'var(--di-accent)', color: 'var(--di-text)',
    placeholderColor: 'var(--di-faint)', iconColor: 'var(--di-muted)', shadow: 'none',
  },
  overlay: {
    select: { background: 'var(--di-raised)', borderColor: 'transparent', color: 'var(--di-text)' },
    popover: { background: 'var(--di-raised)', borderColor: 'transparent', color: 'var(--di-text)' },
    modal: { background: 'var(--di-raised)', borderColor: 'transparent', color: 'var(--di-text)' },
  },
  mask: { background: 'var(--di-scrim)', color: 'var(--di-text)' },
};

const DataIntelPreset = definePreset(Lara, {
  primitive: { borderRadius: { xs: '3px', sm: '5px', md: '6px', lg: '10px', xl: '14px' } },
  semantic: {
    transitionDuration: '0.12s',
    primary: {
      50: '#eef8f7', 100: '#dff1ef', 200: '#b5e0db', 300: '#83cbc4', 400: '#4cc5bb', 500: 'var(--di-accent)',
      600: 'var(--di-accent-hover)', 700: 'var(--di-accent-hover)', 800: '#07474a', 900: '#07383a', 950: '#042426',
    },
    formField: { paddingX: '0.7rem', paddingY: '0.45rem', borderRadius: '6px' },
    overlay: {
      select: { borderRadius: '10px', shadow: 'var(--di-shadow)' },
      popover: { borderRadius: '10px', shadow: 'var(--di-shadow)' },
      modal: { borderRadius: '14px', shadow: 'var(--di-shadow)' },
    },
    colorScheme: { light: scheme, dark: scheme },
  },
});

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideHttpClient(withFetch(), withInterceptors([sessionInterceptor])),
    provideAnimationsAsync(),
    providePrimeNG({ theme: { preset: DataIntelPreset, options: { darkModeSelector: '[data-theme="dark"]' } } }),
    importProvidersFrom(
      LucideAngularModule.pick({
        ArrowUp, ArrowLeft, ArrowRight, LayoutDashboard, Pin, PinOff, Check, ChevronDown, ChevronRight, Circle, CircleAlert, CircleCheckBig, Code2, Copy, Database, Ellipsis,
        LoaderCircle, Mail, MessageSquare, Pencil, Plus, RefreshCw, Sparkles, Square, Table2, ChartColumn, Trash2, Users, PanelLeft, Menu, SquarePen, ChevronsUpDown, LogOut, Sun, Moon, Monitor, UserRound, Search, X,
      }),
    ),
    MessageService,
    ConfirmationService,
  ],
};
