'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';

const LINKS = [
  { href: '/live-ops', label: 'Live Ops', icon: '🌍', active: 'bg-blue-600 shadow-[0_0_15px_rgba(37,99,235,0.5)]' },
  { href: '/war-room', label: 'War Room', icon: '🚨', active: 'bg-red-600 shadow-[0_0_15px_rgba(220,38,38,0.5)]' },
  { href: '/situation-room', label: 'Situation Room', icon: '🧠', active: 'bg-indigo-600 shadow-[0_0_15px_rgba(79,70,229,0.5)]' },
  { href: '/ecology', label: 'Marine Bio', icon: '🦈', active: 'bg-teal-600 shadow-[0_0_15px_rgba(13,148,136,0.5)]' },
] as const;

type BackendStatus = 'checking' | 'online' | 'waking' | 'offline';

const STATUS_STYLE: Record<BackendStatus, { label: string; dot: string; text: string }> = {
  checking: { label: 'CONNECTING', dot: 'bg-slate-400', text: 'text-slate-300' },
  online: { label: 'ONLINE', dot: 'bg-emerald-500', text: 'text-emerald-400' },
  waking: { label: 'WAKING UP', dot: 'bg-amber-400', text: 'text-amber-300' },
  offline: { label: 'OFFLINE', dot: 'bg-red-500', text: 'text-red-400' },
};

/** Pings /health, which also wakes a sleeping free-tier backend. */
function useBackendStatus(): BackendStatus {
  const [status, setStatus] = useState<BackendStatus>('checking');

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const ping = async (attempt: number) => {
      const controller = new AbortController();
      const abort = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${API_BASE_URL}/health`, { signal: controller.signal });
        if (!cancelled) setStatus(res.ok ? 'online' : 'offline');
        if (res.ok) return;
      } catch {
        if (!cancelled) setStatus(attempt < 8 ? 'waking' : 'offline');
      } finally {
        clearTimeout(abort);
      }
      if (!cancelled && attempt < 8) timer = setTimeout(() => ping(attempt + 1), 8000);
    };

    ping(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return status;
}

export default function NavHeader() {
  const pathname = usePathname();
  const status = useBackendStatus();
  const [menuOpen, setMenuOpen] = useState(false);
  const style = STATUS_STYLE[status];

  return (
    <header className="fixed top-0 left-0 w-full z-50 h-16 bg-slate-950/85 backdrop-blur-md border-b border-white/10">
      <div className="h-full px-4 md:px-6 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3 shrink-0" onClick={() => setMenuOpen(false)}>
          <div className="w-9 h-9 bg-blue-600 rounded-lg flex items-center justify-center shadow-[0_0_20px_rgba(37,99,235,0.5)]">
            <span className="text-xl" aria-hidden>
              ⚓
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-white font-bold tracking-wider text-lg leading-none">
              FLOAT<span className="text-blue-400">CHAT</span>
            </span>
            <span className="hidden sm:block text-blue-300/60 text-[10px] tracking-[0.2em] uppercase mt-1">
              Marine Intelligence
            </span>
          </div>
        </Link>

        <nav
          aria-label="Main"
          className="hidden md:flex items-center gap-1 p-1 bg-white/5 border border-white/10 rounded-full"
        >
          {LINKS.map((link) => {
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActive ? 'page' : undefined}
                className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                  isActive ? `${link.active} text-white` : 'text-gray-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <span aria-hidden>{link.icon}</span> {link.label.toUpperCase()}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <div className="flex flex-col items-end" title={`Backend: ${API_BASE_URL}`}>
            <span className="hidden sm:block text-[10px] text-gray-500 font-mono tracking-widest">API</span>
            <span className={`${style.text} text-xs font-bold flex items-center gap-2 tracking-wider`}>
              <span className={`h-2 w-2 rounded-full ${style.dot} ${status !== 'offline' ? 'animate-pulse' : ''}`} />
              {style.label}
            </span>
          </div>
          <button
            type="button"
            className="md:hidden p-2 rounded-lg border border-white/10 text-gray-300"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav aria-label="Mobile" className="md:hidden border-b border-white/10 bg-slate-950/95 px-4 pb-4 flex flex-col gap-1">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setMenuOpen(false)}
              className={`px-4 py-3 rounded-lg text-sm font-bold ${
                pathname === link.href ? `${link.active} text-white` : 'text-gray-300 hover:bg-white/5'
              }`}
            >
              <span aria-hidden>{link.icon}</span> {link.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
