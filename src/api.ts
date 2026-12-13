export type ThemeKey = 'sombre' | 'clair' | 'bleu_nuit' | 'emeraude';

export const THEME_OPTIONS: ThemeKey[] = ['clair', 'bleu_nuit'];

export const THEMES: Record<
  ThemeKey,
  {
    name: string;
    emoji: string;
    BG: string;
    CARD: string;
    TEXT: string;
    MUTED: string;
    ACCENT: string;
    GREEN: string;
    RED: string;
    ORANGE: string;
    BORDER: string;
    SIDEBAR: string;
    INPUT: string;
  }
> = {
  sombre: {
    name: 'Sombre',
    emoji: '🌙',
    BG: '#0f172a',
    CARD: '#161b2e',
    TEXT: '#f1f5f9',
    MUTED: '#94a3b8',
    ACCENT: '#3b82f6',
    GREEN: '#22c55e',
    RED: '#ef4444',
    ORANGE: '#f97316',
    BORDER: '#334155',
    SIDEBAR: '#0b1120',
    INPUT: '#1e293b',
  },
  clair: {
    name: 'Clair',
    emoji: '☀️',
    BG: '#f4f7fb',
    CARD: '#ffffff',
    TEXT: '#1e293b',
    MUTED: '#64748b',
    ACCENT: '#2563eb',
    GREEN: '#10b981',
    RED: '#ef4444',
    ORANGE: '#f59e0b',
    BORDER: '#e2e8f0',
    SIDEBAR: '#161b2e',
    INPUT: '#ffffff',
  },
  bleu_nuit: {
    name: 'Bleu Nuit',
    emoji: '🌃',
    BG: '#0c1930',
    CARD: '#132240',
    TEXT: '#e2e8f0',
    MUTED: '#b0bdd1',
    ACCENT: '#60a5fa',
    GREEN: '#4ade80',
    RED: '#fb7185',
    ORANGE: '#fbbf24',
    BORDER: '#2a3f6e',
    SIDEBAR: '#081428',
    INPUT: '#1a2b4a',
  },
  emeraude: {
    name: 'Émeraude',
    emoji: '🌿',
    BG: '#062e1f',
    CARD: '#0b3d2a',
    TEXT: '#d1fae5',
    MUTED: '#6ee7b7',
    ACCENT: '#34d399',
    GREEN: '#10b981',
    RED: '#fb7185',
    ORANGE: '#fbbf24',
    BORDER: '#145a3d',
    SIDEBAR: '#032015',
    INPUT: '#0f4a30',
  },
};

export function applyTheme(key: ThemeKey): void {
  const t = THEMES[key] || THEMES.clair;
  const r = document.documentElement.style;
  document.documentElement.dataset.theme = key;
  // Main theme variables
  r.setProperty('--bg', t.BG);
  r.setProperty('--card', t.CARD);
  r.setProperty('--text', t.TEXT);
  r.setProperty('--muted', t.MUTED);
  r.setProperty('--accent', t.ACCENT);
  r.setProperty('--green', t.GREEN);
  r.setProperty('--red', t.RED);
  r.setProperty('--orange', t.ORANGE);
  r.setProperty('--border', t.BORDER);
  r.setProperty('--sidebar', t.SIDEBAR);
  r.setProperty('--input', t.INPUT);
  const isNightTheme = key === 'bleu_nuit';
  r.setProperty('--button-primary-bg', isNightTheme ? '#2dd4bf' : t.ACCENT);
  r.setProperty('--button-primary-hover', isNightTheme ? '#14b8a6' : '#1d4ed8');
  r.setProperty('--button-primary-text', isNightTheme ? '#0c1930' : '#ffffff');
  r.setProperty(
    '--button-primary-shadow',
    isNightTheme ? 'rgba(45, 212, 191, 0.22)' : 'rgba(37, 99, 235, 0.35)'
  );
  r.setProperty(
    '--button-primary-shadow-hover',
    isNightTheme ? 'rgba(45, 212, 191, 0.32)' : 'rgba(37, 99, 235, 0.45)'
  );
  r.setProperty(
    '--button-primary-outline-hover',
    isNightTheme ? 'rgba(45, 212, 191, 0.12)' : 'rgba(37, 99, 235, 0.08)'
  );

  // Legacy/sidebar compatibility variables
  // For dark themes: lighten sidebar for alt; for light themes: darken slightly
  const isDarkTheme = key === 'sombre' || key === 'bleu_nuit' || key === 'emeraude';
  const isClarityTheme = key === 'clair';
  r.setProperty('--sidebar-bg', t.SIDEBAR);
  r.setProperty(
    '--sidebar-bg-alt',
    isClarityTheme ? '#1e243b' : colorLuminance(t.SIDEBAR, isDarkTheme ? 0.12 : -0.06)
  );
  r.setProperty('--card-bg', isClarityTheme ? 'rgba(255, 255, 255, 0.86)' : t.CARD);
  r.setProperty('--card-bg-alt', isClarityTheme ? 'rgba(255, 255, 255, 0.92)' : t.CARD);
  r.setProperty('--bg-alt', isClarityTheme ? '#eef3f9' : colorLuminance(t.BG, isDarkTheme ? 0.05 : 0.02));

  localStorage.setItem('gs_theme', key);
}

// Helper to lighten/darken a hex color (lum: positive = lighten, negative = darken)
function colorLuminance(hex: string, lum: number): string {
  hex = hex.replace('#', '');
  const num = parseInt(hex, 16);
  const amount = Math.round(255 * Math.abs(lum));
  const r = Math.max(0, Math.min(255, (num >> 16) + (lum >= 0 ? amount : -amount)));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + (lum >= 0 ? amount : -amount)));
  const b = Math.max(0, Math.min(255, (num & 0x0000FF) + (lum >= 0 ? amount : -amount)));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'GestStock',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(path, {
    credentials: 'include',
    ...options,
    headers,
  });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const errObj = data as { detail?: string; error?: string };
    throw new Error(errObj.detail || errObj.error || `Erreur HTTP ${res.status}`);
  }
  return data as T;
}

export function fmtDA(val: number | undefined | null): string {
  return `${Number(val || 0).toLocaleString('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} DA`;
}
