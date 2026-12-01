'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { Anchor, ChevronRight, Fish, Github, Globe, Radar, ShieldAlert, type LucideIcon } from 'lucide-react';

const DATA_SOURCES = [
  'OPEN-METEO MARINE · live sea-surface temperature & waves',
  'NOAA HURDAT2 · Atlantic hurricane tracks 1851–2024',
  'OBIS · global species occurrence records',
  'OPENSTREETMAP NOMINATIM · place search',
  'OPENROUTER LLMs · route briefings & SITREPs',
];

const DataSourceTicker = () => (
  <div className="w-full bg-slate-900/50 border-y border-slate-800 overflow-hidden py-2 relative z-20">
    <motion.div
      className="flex whitespace-nowrap gap-12 text-xs font-mono text-cyan-500/80 w-max"
      animate={{ x: ['0%', '-50%'] }}
      transition={{ repeat: Infinity, duration: 40, ease: 'linear' }}
    >
      {[0, 1].map((copy) => (
        <div key={copy} className="flex gap-12" aria-hidden={copy === 1}>
          {DATA_SOURCES.map((s) => (
            <span key={s}>► {s}</span>
          ))}
        </div>
      ))}
    </motion.div>
  </div>
);

const ACCENTS = {
  blue: { border: 'hover:border-blue-500/40', bg: 'bg-blue-500/10 group-hover:bg-blue-500/20', text: 'text-blue-400' },
  red: { border: 'hover:border-red-500/40', bg: 'bg-red-500/10 group-hover:bg-red-500/20', text: 'text-red-400' },
  amber: { border: 'hover:border-amber-500/40', bg: 'bg-amber-500/10 group-hover:bg-amber-500/20', text: 'text-amber-400' },
  cyan: { border: 'hover:border-cyan-500/40', bg: 'bg-cyan-500/10 group-hover:bg-cyan-500/20', text: 'text-cyan-400' },
} as const;

interface FeatureCardProps {
  href: string;
  icon: LucideIcon;
  title: string;
  description: string;
  accent: keyof typeof ACCENTS;
}

const FeatureCard = ({ href, icon: Icon, title, description, accent }: FeatureCardProps) => {
  const a = ACCENTS[accent];
  return (
    <motion.div whileHover={{ y: -5 }}>
      <Link
        href={href}
        className={`block h-full p-6 rounded-2xl bg-slate-900/40 border border-slate-800/50 group transition-colors ${a.border}`}
      >
        <div className={`w-12 h-12 rounded-lg flex items-center justify-center mb-4 transition-colors ${a.bg}`}>
          <Icon className={`w-6 h-6 ${a.text}`} />
        </div>
        <h3 className="text-lg font-bold text-white mb-2 font-mono flex items-center gap-2">
          {title}
          <ChevronRight className={`w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity ${a.text}`} />
        </h3>
        <p className="text-sm text-slate-400 leading-relaxed">{description}</p>
      </Link>
    </motion.div>
  );
};

export default function Home() {
  return (
    <div className="min-h-screen bg-slate-950 text-white selection:bg-cyan-500/30 overflow-x-hidden">
      <div className="fixed inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-900/20 via-slate-950 to-slate-950 pointer-events-none" />

      <section className="relative pt-36 pb-20 md:pt-48 md:pb-32 px-6">
        <div className="max-w-5xl mx-auto text-center relative z-10">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-950/30 border border-cyan-800/30 text-cyan-400 text-xs font-mono mb-6">
              <Radar className="w-3 h-3 animate-spin-slow" />
              AI-POWERED OCEAN INTELLIGENCE
            </div>
            <h1 className="text-5xl md:text-7xl font-bold tracking-tight mb-6 bg-gradient-to-b from-white to-slate-400 bg-clip-text text-transparent">
              The Ocean&apos;s <br /> Intelligence Network
            </h1>
            <p className="text-lg text-slate-400 max-w-2xl mx-auto mb-10 leading-relaxed">
              One command platform for naval operations and marine science. Watch live sea conditions on a 3D
              globe, get AI route briefings, replay 170 years of hurricanes, simulate maritime threats and model
              how species fare in 2030, 2050 and 2100.
            </p>
            <div className="flex flex-col md:flex-row items-center justify-center gap-4">
              <Link
                href="/live-ops"
                className="group px-8 py-4 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-medium transition-all shadow-[0_0_20px_rgba(8,145,178,0.3)] hover:shadow-[0_0_40px_rgba(8,145,178,0.5)] w-full md:w-auto flex items-center justify-center gap-2"
              >
                Launch Live Ops
                <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </Link>
              <a
                href="https://github.com/vedantdubey2407/FloatChat"
                target="_blank"
                rel="noopener noreferrer"
                className="px-8 py-4 bg-slate-900 hover:bg-slate-800 text-slate-300 rounded-xl font-medium border border-slate-800 transition-colors w-full md:w-auto flex items-center justify-center gap-2"
              >
                <Github className="w-4 h-4" />
                View Source
              </a>
            </div>
          </motion.div>
        </div>

        <div className="hidden md:block absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] border border-white/5 rounded-full pointer-events-none" />
        <div className="hidden md:block absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] border border-white/5 rounded-full pointer-events-none" />
      </section>

      <DataSourceTicker />

      <section className="py-24 bg-slate-950 relative z-10">
        <div className="max-w-7xl mx-auto px-6 grid md:grid-cols-2 lg:grid-cols-4 gap-6">
          <FeatureCard
            href="/live-ops"
            icon={Globe}
            title="Live Ops"
            accent="blue"
            description="3D globe of live sea-surface temperature and wave data. Ask the AI to fly anywhere, scan a point for hazards, or click two points to get an AI route briefing with live sea state."
          />
          <FeatureCard
            href="/war-room"
            icon={Anchor}
            title="War Room"
            accent="red"
            description="Replay every Atlantic hurricane season since 1851 from NOAA data, see which simulated vessels are in danger, and request an AI tactical SITREP for any storm."
          />
          <FeatureCard
            href="/situation-room"
            icon={ShieldAlert}
            title="Situation Room"
            accent="amber"
            description="Drop ships, storms, piracy and sanction zones on the globe. A live engine detects conflicts, scores global risk and NEXUS AI writes a strategic briefing."
          />
          <FeatureCard
            href="/ecology"
            icon={Fish}
            title="Marine Bio"
            accent="cyan"
            description="Look up any marine species, map its real OBIS sightings, and simulate warming, acidification, fishing and pollution to estimate survival in future decades."
          />
        </div>
      </section>

      <footer className="border-t border-slate-900 py-10 text-slate-500 text-sm">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row justify-between items-center gap-4">
          <span>Built by Vedant Dubey</span>
          <p>AI output is generated and may be inaccurate: not for real-world navigation.</p>
        </div>
      </footer>
    </div>
  );
}
