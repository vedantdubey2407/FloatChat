'use client';

import { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import ReactMarkdown from 'react-markdown';
import { useHurricanePlayback } from '@/hooks/useHurricanePlayback';
import { useAIAnalyst } from '@/hooks/useAIAnalyst';
import { SCENARIO_DATA } from '@/utils/scenarioData';
import type { ImpactAnalysis, Scenario, TacticalMarker } from '@/types/tactical';

const TacticalGlobe = dynamic(() => import('@/components/TacticalGlobe'), {
  ssr: false,
  loading: () => <div className="flex items-center justify-center h-full text-blue-500 animate-pulse">Initializing tactical display…</div>,
});

type Mode = 'SIMULATION' | 'HISTORICAL';

const SCENARIOS: Scenario[] = [
  { id: 'hurricane', name: 'Atlantic Hurricane', icon: '🌪️', lat: 25, lng: -40, radius: 25 },
  { id: 'pirates', name: 'Somali Pirates', icon: '🏴‍☠️', lat: 12.5, lng: 50, radius: 6 },
  { id: 'suez', name: 'Suez Canal Blockage', icon: '⚓', lat: 30.5, lng: 32.5, radius: 4 },
  { id: 'arctic', name: 'Arctic Freeze', icon: '❄️', lat: 78, lng: 15, radius: 20 },
];

/** Fixed briefings for the scenarios whose markers are static. */
const STATIC_IMPACT: Record<'pirates' | 'suez' | 'arctic', Omit<ImpactAnalysis, 'count'> & { count?: number }> = {
  pirates: {
    severity: 'CRITICAL',
    sitrep: 'Hostile skiff activity detected in the Gulf of Aden. Convoy transit with armed escort recommended.',
    threateningStorms: ['Pirate Group Alpha', 'Somali Coast'],
  },
  suez: {
    count: 45,
    severity: 'CRITICAL',
    sitrep: 'Canal transit suspended due to a grounding. Roughly $9B of daily trade halted. Reroute via the Cape of Good Hope.',
    threateningStorms: ['Vessel grounding'],
  },
  arctic: {
    count: 12,
    severity: 'MODERATE',
    sitrep: 'Pack ice expanding. Northern Sea Route impassable without icebreaker escort.',
    threateningStorms: ['Polar vortex'],
  },
};

const INITIAL_IMPACT: ImpactAnalysis = {
  count: 0,
  severity: 'LOW',
  sitrep: 'ALL CLEAR: No active threats detected. Fleet operations normal.',
};

const SEVERITY = {
  CRITICAL: { badge: 'bg-red-500 text-white', border: 'border-red-500/50', text: 'text-red-400' },
  MODERATE: { badge: 'bg-orange-500 text-white', border: 'border-orange-500/50', text: 'text-orange-400' },
  LOW: { badge: 'bg-green-500 text-white', border: 'border-green-500/50', text: 'text-green-400' },
} as const;

export default function WarRoomPage() {
  const [mode, setMode] = useState<Mode>('SIMULATION');
  const [activeScenario, setActiveScenario] = useState<Scenario | null>(null);
  const [scenarioMarkers, setScenarioMarkers] = useState<TacticalMarker[]>([]);
  const [impact, setImpact] = useState<ImpactAnalysis>(INITIAL_IMPACT);
  const [showSitrep, setShowSitrep] = useState(false);

  const playback = useHurricanePlayback();
  const { activeStorms, currentDate, setCurrentDate, selectedYear, focusedStormId, focusedStormStats, seasonStats } = playback;
  const { analyzeStorm, analysisResult, isAnalyzing, error, clearAnalysis } = useAIAnalyst();

  const switchMode = (next: Mode) => {
    setMode(next);
    setActiveScenario(null);
    setScenarioMarkers([]);
    setImpact(INITIAL_IMPACT);
    playback.setFocusedStormId(null);
    clearAnalysis();
    setShowSitrep(false);
  };

  const selectScenario = (scenario: Scenario) => {
    setActiveScenario(scenario);
    if (scenario.id === 'hurricane') {
      setScenarioMarkers([]); // impact is computed live by the globe
      return;
    }
    const markers = SCENARIO_DATA[scenario.id];
    const preset = STATIC_IMPACT[scenario.id];
    setScenarioMarkers(markers);
    setImpact({ ...preset, count: preset.count ?? markers.length });
  };

  const selectStorm = useCallback(
    (id: string | null) => {
      playback.setFocusedStormId(id);
      clearAnalysis();
      setShowSitrep(false);
    },
    [playback, clearAnalysis],
  );

  // The globe reports live impact only for computed threats (historical storms, hurricane scenario)
  const handleAnalysisUpdate = useCallback(
    (data: ImpactAnalysis) => {
      if (mode === 'HISTORICAL' || activeScenario?.id === 'hurricane' || !activeScenario) {
        setImpact(data);
      }
    },
    [mode, activeScenario],
  );

  const requestSitrep = () => {
    if (!focusedStormStats) return;
    const storm = activeStorms.find((s) => s.id === focusedStormId);
    analyzeStorm({
      name: focusedStormStats.name,
      wind: focusedStormStats.currentWind,
      lat: storm?.lat ?? 0,
      lng: storm?.lng ?? 0,
      category: focusedStormStats.currentCategory,
      lifecycle: focusedStormStats.lifecyclePhase,
      affected_ships: impact.count,
    });
    setShowSitrep(true);
  };

  const yearStart = new Date(selectedYear, 0, 1).getTime();
  const yearEnd = new Date(selectedYear, 11, 31).getTime();

  return (
    <div className="w-full min-h-screen lg:h-screen bg-slate-950 relative lg:overflow-hidden flex flex-col lg:flex-row pt-16">
      {/* LEFT PANEL */}
      <aside className="w-full lg:w-80 lg:h-full bg-black/40 backdrop-blur-xl border-b lg:border-b-0 lg:border-r border-white/10 p-5 relative z-10 flex flex-col gap-5 lg:overflow-y-auto custom-scrollbar">
        <div className="flex p-1 bg-gray-900 rounded-lg border border-white/10" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'SIMULATION'}
            onClick={() => switchMode('SIMULATION')}
            className={`flex-1 py-2 text-[10px] font-bold rounded transition-colors ${mode === 'SIMULATION' ? 'bg-blue-600 text-white' : 'text-gray-500 hover:text-white'}`}
          >
            HYPOTHETICAL
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'HISTORICAL'}
            onClick={() => switchMode('HISTORICAL')}
            className={`flex-1 py-2 text-[10px] font-bold rounded transition-colors ${mode === 'HISTORICAL' ? 'bg-red-600 text-white' : 'text-gray-500 hover:text-white'}`}
          >
            HISTORICAL
          </button>
        </div>

        {mode === 'SIMULATION' && (
          <div className="space-y-5 animate-fade-in">
            <div>
              <h2 className="text-blue-500 text-xs font-bold tracking-[0.2em] mb-2">SCENARIO INJECTION</h2>
              <h1 className="text-3xl text-white font-black uppercase italic">
                Simulate
                <br />
                Disaster
              </h1>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
              {SCENARIOS.map((scenario) => (
                <button
                  key={scenario.id}
                  type="button"
                  onClick={() => selectScenario(scenario)}
                  aria-pressed={activeScenario?.id === scenario.id}
                  className={`p-4 rounded-xl border text-left transition-colors ${
                    activeScenario?.id === scenario.id
                      ? 'bg-blue-900/40 border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.3)] text-white'
                      : 'bg-gray-900 border-gray-700 hover:border-blue-500 text-gray-300'
                  }`}
                >
                  <span className="font-bold">
                    {scenario.icon} {scenario.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {mode === 'HISTORICAL' && (
          <div className="space-y-5 animate-fade-in">
            <div>
              <h2 className="text-red-500 text-xs font-bold tracking-[0.2em] mb-2">NOAA ARCHIVES</h2>
              <h1 className="text-3xl text-white font-black uppercase italic">
                Historical
                <br />
                Replay
              </h1>
            </div>

            {playback.loadError && <p className="text-red-400 text-xs">{playback.loadError}</p>}

            <div className="p-4 bg-gray-900 rounded-xl border border-white/10 space-y-4">
              <label className="flex justify-between items-center">
                <span className="text-gray-400 text-xs font-bold">SELECT YEAR</span>
                <select
                  value={selectedYear}
                  onChange={(e) => playback.setSelectedYear(Number(e.target.value))}
                  className="bg-black text-white border border-gray-600 rounded px-2 py-1 text-sm font-mono"
                >
                  {playback.availableYears.length > 0 ? (
                    playback.availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))
                  ) : (
                    <option>Loading…</option>
                  )}
                </select>
              </label>

              <button
                type="button"
                onClick={playback.togglePlaying}
                className={`w-full py-3 rounded font-bold text-sm tracking-widest transition-colors ${playback.isPlaying ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'} text-white`}
              >
                {playback.isPlaying ? '⏸ PAUSE' : '▶ PLAY SEASON'}
              </button>

              <div className="flex items-center justify-between border-t border-white/10 pt-3">
                <span className="text-gray-500 text-[10px] font-bold">SPEED</span>
                <div className="flex gap-1">
                  {([200, 100, 20] as const).map((speed) => (
                    <button
                      key={speed}
                      type="button"
                      onClick={() => playback.setPlaybackSpeed(speed)}
                      aria-pressed={playback.playbackSpeed === speed}
                      className={`px-3 py-1 text-[10px] font-mono rounded border ${playback.playbackSpeed === speed ? 'bg-red-500/20 border-red-500 text-red-300' : 'bg-black border-gray-700 text-gray-500 hover:text-white'}`}
                    >
                      {speed === 200 ? '1x' : speed === 100 ? '2x' : '10x'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-center p-2 bg-black rounded border border-white/5">
                <div className="text-gray-500 text-[10px] uppercase">Current date</div>
                <div className="text-xl font-mono font-bold text-white">
                  {currentDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </div>
              </div>
            </div>

            {seasonStats && (
              <div className="bg-slate-900/80 border border-white/10 rounded-xl p-4 space-y-4">
                <div className="flex items-baseline justify-between">
                  <div>
                    <div className="text-gray-400 text-xs uppercase tracking-widest mb-1">Season summary</div>
                    <div className="text-2xl font-bold text-white">{selectedYear}</div>
                  </div>
                  <div className={`text-sm font-bold ${seasonStats.classificationColor}`}>{seasonStats.classification}</div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-center">
                  <Mini label="Total storms" value={String(seasonStats.totalStorms)} />
                  <Mini label="Peak wind" value={`${seasonStats.maxWind} kt`} />
                  <Mini label="Major (Cat 3+)" value={String(seasonStats.majorHurricanesCount)} color="text-red-400" />
                  <Mini label="Duration" value={seasonStats.seasonDuration} />
                </div>
                <div className="text-xs text-gray-400">
                  Strongest: <span className="text-white font-semibold">{seasonStats.strongestStorm || 'n/a'}</span> · Focus:{' '}
                  <span className="text-blue-400">{seasonStats.dominantRegion}</span>
                </div>
              </div>
            )}
          </div>
        )}

        <p className="mt-auto text-white/40 text-[10px] font-mono">
          {mode === 'HISTORICAL'
            ? `${activeStorms.length} active storm cell${activeStorms.length === 1 ? '' : 's'} · Source: NOAA HURDAT2 (1851–2024). Historical replay, not a forecast. Click a storm label for details.`
            : 'Vessels are a simulated fleet. Impact figures are illustrative.'}
        </p>
      </aside>

      {/* CENTER: globe */}
      <div className="flex-1 h-[60vh] lg:h-full relative bg-gradient-to-b from-slate-900 to-black">
        <TacticalGlobe
          activeScenario={mode === 'SIMULATION' ? activeScenario : null}
          activeStorms={mode === 'HISTORICAL' ? activeStorms : []}
          scenarioMarkers={scenarioMarkers}
          onUpdateAnalysis={handleAnalysisUpdate}
          focusedStormId={focusedStormId}
          onStormSelect={selectStorm}
        />
        {mode === 'HISTORICAL' && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-3/4 lg:w-1/2 z-20">
            <input
              type="range"
              aria-label="Replay date"
              min={yearStart}
              max={yearEnd}
              step={6 * 60 * 60 * 1000}
              value={Math.min(Math.max(currentDate.getTime(), yearStart), yearEnd)}
              onChange={(e) => setCurrentDate(new Date(Number(e.target.value)))}
              className="w-full accent-red-500"
            />
          </div>
        )}
      </div>

      {/* RIGHT PANEL */}
      <aside className="w-full lg:w-80 lg:h-full bg-black/40 backdrop-blur-xl border-t lg:border-t-0 lg:border-l border-white/10 p-5 relative z-10 lg:overflow-y-auto custom-scrollbar space-y-6">
        {focusedStormStats && mode === 'HISTORICAL' && (
          <section className="space-y-4">
            <h2 className="text-blue-400 text-xs font-bold tracking-[0.2em]">STORM INTELLIGENCE</h2>
            <div className="bg-slate-900/90 border border-blue-500/50 rounded-xl p-4 space-y-4">
              <div className="flex items-baseline justify-between">
                <div className="text-2xl font-bold text-white truncate mr-2">{focusedStormStats.name}</div>
                <div className="text-gray-400 font-mono text-sm">{focusedStormStats.year}</div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-black/40 rounded-lg p-3 border border-white/5">
                  <div className="text-gray-500 text-[10px] uppercase mb-1">Current</div>
                  <div className="text-xl font-mono font-bold text-white">{focusedStormStats.currentWind} kt</div>
                  <div className={`text-sm font-bold ${focusedStormStats.categoryColor}`}>{focusedStormStats.currentCategory}</div>
                </div>
                <div className="bg-black/40 rounded-lg p-3 border border-white/5">
                  <div className="text-gray-500 text-[10px] uppercase mb-1">Peak</div>
                  <div className="text-xl font-mono font-bold text-white">{focusedStormStats.peakWind} kt</div>
                  <div className={`text-sm font-bold ${focusedStormStats.peakCategoryColor}`}>{focusedStormStats.peakCategory}</div>
                </div>
              </div>
              <div className="text-xs text-gray-300 bg-black/30 p-3 rounded border border-white/5">
                <span className={`font-bold ${focusedStormStats.lifecycleColor}`}>{focusedStormStats.lifecyclePhase}</span>
                <p className="mt-1">{focusedStormStats.lifecycleDescription}</p>
                {focusedStormStats.windChange !== 0 && (
                  <p className="mt-1 font-mono">
                    Wind change: {focusedStormStats.windChange > 0 ? '+' : ''}
                    {focusedStormStats.windChange} kt
                  </p>
                )}
              </div>
              <div className="text-xs text-gray-300 bg-black/30 p-3 rounded border border-white/5">
                <div className="font-bold text-white mb-1">{focusedStormStats.currentCategory} impact</div>
                {focusedStormStats.categoryContext}
              </div>
              <div className="text-xs text-gray-300 bg-black/30 p-3 rounded border border-yellow-500/30">
                ⚠️{' '}
                {['Cat 4', 'Cat 5'].includes(focusedStormStats.currentCategory)
                  ? 'Immediate course alteration required. Keep at least 200 nm away.'
                  : focusedStormStats.currentCategory === 'Cat 3'
                    ? 'Execute pre-planned diversions. Keep a 100 nm buffer.'
                    : 'Increase watch frequency and prepare for course adjustments.'}
              </div>

              <button
                type="button"
                onClick={requestSitrep}
                disabled={isAnalyzing}
                className="w-full py-3 rounded-lg font-bold text-sm tracking-wider bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 disabled:from-gray-700 disabled:to-gray-700 text-white flex items-center justify-center gap-2"
              >
                {isAnalyzing ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    GENERATING SITREP…
                  </>
                ) : (
                  '🧠 REQUEST AI SITREP'
                )}
              </button>
              {error && <p className="p-3 bg-red-900/30 border border-red-500/50 rounded-lg text-red-300 text-xs">{error}</p>}

              <button
                type="button"
                onClick={() => selectStorm(null)}
                className="w-full py-2 bg-black/50 border border-white/10 rounded text-xs text-gray-400 hover:text-white"
              >
                Clear focus & resume auto-tracking
              </button>
            </div>

            {showSitrep && analysisResult && (
              <div className="bg-gray-900/80 border border-purple-500/30 rounded-xl p-4 animate-fade-in">
                <div className="flex items-center justify-between mb-3 pb-3 border-b border-white/10">
                  <span className="text-purple-300 text-xs font-mono">AI SITREP · {analysisResult.metadata?.threat_level}</span>
                  <button type="button" onClick={() => setShowSitrep(false)} className="text-gray-500 hover:text-white text-sm">
                    ✕
                  </button>
                </div>
                <div className="prose prose-invert prose-sm max-w-none prose-headings:text-purple-300 prose-headings:text-sm prose-headings:uppercase prose-p:text-xs prose-li:text-xs">
                  <ReactMarkdown>{analysisResult.sitrep}</ReactMarkdown>
                </div>
              </div>
            )}
          </section>
        )}

        <ImpactPanel impact={impact} global={!focusedStormStats} />

        {mode === 'HISTORICAL' && !focusedStormStats && (
          <p className="p-4 bg-slate-900/50 border border-white/5 rounded-lg text-gray-400 text-xs leading-relaxed">
            Click any storm name on the globe for lifecycle analysis, threat assessment and an AI SITREP.
          </p>
        )}
      </aside>
    </div>
  );
}

function ImpactPanel({ impact, global }: { impact: ImpactAnalysis; global: boolean }) {
  const s = SEVERITY[impact.severity];
  const estimatedDelay = impact.count * 24;
  const estimatedCost = (impact.count * 1.2).toFixed(1);
  const muted = impact.count > 0 ? s.text : 'text-gray-500';

  return (
    <section>
      <h2 className="text-blue-400 text-xs font-bold tracking-[0.2em] mb-4">IMPACT FORECAST</h2>
      <div className={`mb-4 p-4 rounded-xl border ${s.border} bg-black/40`}>
        <div className="flex items-center justify-between mb-2">
          <span className="text-gray-400 text-xs uppercase">{global ? 'Global threat level' : 'Threat level'}</span>
          <span className={`px-3 py-1 rounded-full text-xs font-bold ${s.badge}`}>{impact.severity}</span>
        </div>
        <div className="text-sm font-mono font-bold text-white">
          {impact.count} VESSEL{impact.count !== 1 ? 'S' : ''} AT RISK
        </div>
        {impact.majorHurricaneThreat && <div className="text-xs text-red-400 font-bold mt-2">● MAJOR HURRICANE THREAT</div>}
      </div>
      <div className="mb-4 text-xs text-gray-300 leading-relaxed bg-black/30 p-4 rounded-xl border border-white/5">
        <div className="font-bold text-white mb-2">SITUATION REPORT</div>
        <p>{impact.sitrep}</p>
        {!!impact.threateningStorms?.length && (
          <p className="mt-2 text-[11px] text-gray-400">Threat sources: {impact.threateningStorms.join(', ')}</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Metric label="Vessels at risk" value={String(impact.count)} color={impact.count ? s.text : 'text-white'} />
        <Metric label="Est. fleet delay" value={`+${estimatedDelay}h`} color={muted} />
        <Metric label="Est. cost surge" value={`$${estimatedCost}M`} color={muted} />
        {!!impact.totalCargoValue && <Metric label="Cargo at risk" value={`$${impact.totalCargoValue}M`} color={s.text} />}
      </div>
    </section>
  );
}

function Metric({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="p-3 bg-gray-900/50 rounded-lg border border-white/5">
      <div className="text-gray-500 text-[10px] uppercase mb-1">{label}</div>
      <div className={`text-lg font-mono font-bold ${color}`}>{value}</div>
    </div>
  );
}

function Mini({ label, value, color = 'text-white' }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div className="text-gray-500 text-[10px] uppercase">{label}</div>
      <div className={`text-lg font-mono font-bold ${color}`}>{value}</div>
    </div>
  );
}
