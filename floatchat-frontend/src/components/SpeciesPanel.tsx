'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import ReactMarkdown from 'react-markdown';
import {
  Search,
  Info,
  Thermometer,
  Anchor,
  Waves,
  Map as MapIcon,
  Box,
  Globe,
  ChevronRight,
  AlertCircle,
  Database,
  MapPin,
  Droplets,
  Zap,
  X,
  RefreshCw,
  Download,
  Share2,
  BookOpen,
  Navigation,
  Clock,
  BarChart,
  Activity,
  ThermometerSun
} from 'lucide-react';
import { apiPost, errorMessage } from '@/lib/api';
import { formatCoord } from '@/lib/geo';

// Client-only globe
const SpeciesGlobe = dynamic(
  () => import('@/components/SpeciesGlobe'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
      </div>
    )
  }
);

type Year = 'Current' | '2030' | '2050' | '2100';

interface SpeciesData {
  scientific_name: string;
  common_name: string;
  habitat_type: string;
  depth_range: string;
  temperature_preference: string;
  educational_brief: string;
  detailed_explanation: string;
  error?: string | null;
}

interface MapPoint {
  lat: number;
  lng: number;
  label?: string;
  color?: string;
  type?: string;
  details?: { date?: string; dataset?: string; institution?: string; year?: number | null };
}

interface SpeciesMapResult {
  scientific_name: string;
  count: number;
  points: MapPoint[];
  error?: string | null;
}

interface AnalysisOverrides {
  offset?: number;
  year?: Year;
  fishing?: number;
  pollution?: number;
}
interface SuitabilityResult {
  status: string;
  score: 'HIGH' | 'MEDIUM' | 'LOW' | 'CRITICAL';

  // ✅ Phase 7 Nested Data
  env: {
    live_temp: number;
    sim_temp: number;
    sim_ph: number;
    sim_oxy: number;
    sim_fish: string;
    sim_poll: string;
    year: string;
    bio_range?: string;
    season?: string;
  };
  // ✅ Phase 7 AI Prediction
  prediction: {
    survival_chance: string;
    population_trend: string;
    key_risk: string;
    explanation: string;
  };
  reason?: string;
  climate_impacts?: string[];
  live_waves?: number;
  live_wind?: number;
  season?: string;
  bio_range?: string;
  data_source?: string;
  error?: string;
}

export default function SpeciesPanel() {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SpeciesData | null>(null);
  const [viewMode, setViewMode] = useState<'3D' | 'MAP'>('3D');
  const [mapPoints, setMapPoints] = useState<MapPoint[]>([]);
  const [obsCount, setObsCount] = useState(0);
  const [suitability, setSuitability] = useState<SuitabilityResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [simOffset, setSimOffset] = useState<number>(0);
  const [isSimulationMode, setIsSimulationMode] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState<string | null>(null);
  const [errors, setErrors] = useState<ApiError[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [timeRange, setTimeRange] = useState<'all' | 'recent' | 'historical'>('all');
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [year, setYear] = useState<Year>('Current');
  const [analysisPoint, setAnalysisPoint] = useState<MapPoint | null>(null);
  const [fishingPressure, setFishingPressure] = useState(0.0);
  const [pollutionLevel, setPollutionLevel] = useState(0.0);

  const exampleSpecies = [
    { name: 'Aurelia aurita', emoji: '🐙', type: 'Jellyfish' },
    { name: 'Carcharodon carcharias', emoji: '🦈', type: 'Shark' },
    { name: 'Chelonia mydas', emoji: '🐢', type: 'Turtle' },
    { name: 'Manta birostris', emoji: '🐋', type: 'Ray' },
    { name: 'Physeter macrocephalus', emoji: '🐳', type: 'Whale' },
    { name: 'Tursiops truncatus', emoji: '🐬', type: 'Dolphin' }
  ];

  const addError = useCallback((error: ApiError) => {
    setErrors(prev => [...prev.slice(-2), error]);
  }, []);

  const clearError = useCallback((index: number) => {
    setErrors(prev => prev.filter((_, i) => i !== index));
  }, []);

  const runSearch = async (rawTerm: string) => {
    const term = rawTerm.trim();
    if (!term || loading) return;

    setQuery(term);
    setLoading(true);
    setData(null);
    setMapPoints([]);
    setObsCount(0);
    setSuitability(null);
    setAnalysisPoint(null);
    setSimOffset(0);
    setYear('Current');
    setIsSimulationMode(false);
    setViewMode('3D');
    setErrors([]);
    setSearchHistory((prev) => [term, ...prev.filter((q) => q !== term)].slice(0, 5));

    try {
      // 1. Biology profile (LLM)
      const bio = await apiPost<SpeciesData>('/species-info', { query: term });
      setData(bio);
      if (bio.error) addError({ message: bio.error });

      // 2. Real occurrence records (OBIS): prefer the resolved scientific name
      const mapQuery = /^[A-Z][a-z]+ [a-z]+/.test(bio.scientific_name) ? bio.scientific_name : term;
      const mapData = await apiPost<SpeciesMapResult>('/species-map', { query: mapQuery });
      if (mapData.points.length > 0) {
        setMapPoints(mapData.points);
        setObsCount(mapData.count || mapData.points.length);
        setViewMode('MAP');
      } else if (mapData.error) {
        addError({ message: mapData.error });
      }
    } catch (err) {
      addError({ message: errorMessage(err) });
    } finally {
      setLoading(false);
      setActiveSuggestion(null);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(query);
  };

  const handleAnalyzeHabitat = async (overrides: AnalysisOverrides = {}) => {
    if (!data || mapPoints.length === 0) return;

    const offset = overrides.offset ?? simOffset;
    const targetYear = overrides.year ?? year;
    const fishing = overrides.fishing ?? fishingPressure;
    const pollution = overrides.pollution ?? pollutionLevel;
    const target = analysisPoint ?? mapPoints[Math.floor(mapPoints.length / 2)];

    setAnalyzing(true);
    setErrors([]);
    try {
      const result = await apiPost<SuitabilityResult>('/analyze-suitability', {
        species_temp_str: data.temperature_preference && data.temperature_preference !== 'N/A' ? data.temperature_preference : '10-25',
        lat: target.lat,
        lng: target.lng,
        year: targetYear,
        temp_offset: offset,
        fishing_pressure: fishing,
        pollution_level: pollution,
        ph_offset: 0,
        oxygen_offset: 0,
      });
      setSuitability(result);
      setIsSimulationMode(offset !== 0 || targetYear !== 'Current' || fishing > 0 || pollution > 0);
    } catch (error) {
      addError({ message: errorMessage(error) });
    } finally {
      setAnalyzing(false);
    }
  };

  /** Debounced re-analysis while sliders are being dragged */
  const scheduleAnalysis = (overrides: AnalysisOverrides) => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => handleAnalyzeHabitat(overrides), 500);
  };

  const handleQuickSearch = (species: string) => {
    setActiveSuggestion(species);
    runSearch(species);
  };

  const handleExportData = async () => {
    if (!data) return;

    setExporting(true);
    try {
      const exportData = {
        species: data,
        observations: {
          count: obsCount,
          points: mapPoints
        },
        suitability: suitability,
        simulation: {
          offset: simOffset,
          mode: isSimulationMode ? 'active' : 'inactive'
        },
        timestamp: new Date().toISOString()
      };

      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${data.scientific_name.replace(/\s+/g, '_')}_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Export failed', error);
      addError({ message: 'Export failed. Please try again.' });
    } finally {
      setExporting(false);
    }
  };

  const handleShare = async () => {
    if (!data) return;

    const shareData = {
      title: `${data.common_name} (${data.scientific_name})`,
      text: `Check out ${data.common_name} on the Marine Knowledge Engine`,
      url: window.location.href
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch (error) {
        console.error('Share failed', error);
      }
    } else {
      await navigator.clipboard.writeText(shareData.url);
      window.alert('Link copied to clipboard!');
    }
  };

  // Convert filteredPoints to useMemo
  const filteredPoints = useMemo(() => {
    if (!mapPoints || mapPoints.length === 0) return [];
    if (timeRange === 'all') return mapPoints;

    const now = new Date();
    const currentYear = now.getFullYear();

    return mapPoints.filter(point => {
      if (!point.details?.date) return true;
      const year = parseInt(point.details.date.substring(0, 4));
      if (isNaN(year)) return true;

      if (timeRange === 'recent') {
        return year >= currentYear - 5;
      } else if (timeRange === 'historical') {
        return year < currentYear - 5;
      }
      return true;
    });
  }, [mapPoints, timeRange]);

  // Cancel a pending debounced analysis on unmount
  useEffect(() => () => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
  }, []);

  return (
    <div className="w-full min-h-screen bg-slate-950 text-white flex flex-col px-4 md:px-6 pb-6 pt-20 md:pt-24 overflow-hidden relative">
      <div className="fixed inset-0 bg-gradient-to-br from-slate-950 via-blue-950/50 to-slate-950 -z-10" />
      <div className="fixed inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(59,130,246,0.1),transparent_50%)] -z-10" />
      <div className="fixed inset-0 bg-[radial-gradient(circle_at_70%_80%,rgba(6,182,212,0.05),transparent_50%)] -z-10" />

      <div className="absolute top-20 left-10 w-72 h-72 bg-blue-500/5 rounded-full blur-3xl animate-pulse" />
      <div className="absolute bottom-20 right-10 w-96 h-96 bg-cyan-500/5 rounded-full blur-3xl animate-pulse delay-1000" />

      {/* HEADER */}
      <header className="max-w-7xl mx-auto w-full mb-6 md:mb-8 shrink-0 relative">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="bg-gradient-to-br from-blue-500 to-cyan-500 p-2 rounded-xl shadow-lg">
              <Globe className="w-7 h-7 text-white" />
            </div>
            <div>
              <h1 className="text-2xl md:text-3xl font-bold bg-gradient-to-r from-blue-400 via-cyan-300 to-blue-400 bg-clip-text text-transparent">
                Marine Knowledge Engine
              </h1>
              <p className="text-slate-400 text-sm mt-1">
                Scientific intelligence for ocean biodiversity • Real-time habitat analysis
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="flex items-center gap-2 bg-slate-900/80 backdrop-blur-sm border border-slate-800 px-3 py-1.5 rounded-lg">
              <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
              <span className="text-xs font-medium text-gray-300">BIOLOGY</span>
            </div>
            <div className="flex items-center gap-2 bg-teal-900/30 backdrop-blur-sm border border-teal-800/50 px-3 py-1.5 rounded-lg">
              <div className="w-2 h-2 bg-teal-400 rounded-full animate-pulse" />
              <span className="text-xs font-medium text-teal-300">OBIS DATA</span>
            </div>
            <div className="flex items-center gap-2 bg-indigo-900/30 backdrop-blur-sm border border-indigo-800/50 px-3 py-1.5 rounded-lg">
              <div className="w-2 h-2 bg-indigo-400 rounded-full animate-pulse" />
              <span className="text-xs font-medium text-indigo-300">HABITAT</span>
            </div>
            <div className={`flex items-center gap-2 backdrop-blur-sm border px-3 py-1.5 rounded-lg ${isSimulationMode ? 'bg-amber-900/30 border-amber-800/50' : 'bg-green-900/30 border-green-800/50'}`}>
              <div className={`w-2 h-2 rounded-full ${isSimulationMode ? 'bg-amber-400 animate-pulse' : 'bg-green-400'}`} />
              <span className="text-xs font-medium text-gray-300">
                {isSimulationMode ? 'PREDICTIVE' : 'ENVIRONMENTAL'}
              </span>
            </div>
          </div>
        </div>

        {/* Search Form */}
        <form onSubmit={handleSearch} className="relative mb-6">
          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-blue-600 to-cyan-600 rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-1000 group-hover:duration-200" />
            <div className="relative">
              <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 z-10 transition-colors group-hover:text-blue-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search marine species (e.g., Aurelia aurita, Great White Shark, Blue Whale)"
                className="w-full bg-slate-900/80 backdrop-blur-sm border border-slate-700/50 rounded-xl py-3.5 md:py-4 px-6 pl-12 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-transparent transition-all shadow-lg placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={loading}
                className="absolute right-2 top-1/2 -translate-y-1/2 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 text-white font-medium px-5 md:px-6 py-2.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95 shadow-md flex items-center gap-2 group"
              >
                {loading ? (
                  <>
                    <span className="animate-spin">⟳</span>
                    <span className="hidden md:inline">Searching...</span>
                  </>
                ) : (
                  <>
                    Analyze
                    <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 mt-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
                <Zap className="w-3 h-3" />
                Quick search:
              </span>
              <div className="flex flex-wrap gap-2">
                {exampleSpecies.map((species) => (
                  <button
                    key={species.name}
                    type="button"
                    onClick={() => handleQuickSearch(species.name)}
                    className={`text-xs px-3 py-1.5 rounded-full border transition-all flex items-center gap-1.5 ${activeSuggestion === species.name
                      ? 'bg-blue-500/20 text-blue-300 border-blue-500/50 scale-105'
                      : 'text-slate-400 hover:text-blue-300 bg-slate-800/50 hover:bg-slate-800 border-slate-700'
                      }`}
                  >
                    <span>{species.emoji}</span>
                    <span>{species.name.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>

            {searchHistory.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Recent:</span>
                <div className="flex gap-1">
                  {searchHistory.slice(0, 3).map((term, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleQuickSearch(term)}
                      className="text-xs text-slate-400 hover:text-blue-300 px-2 py-1 rounded hover:bg-slate-800/50 transition-colors"
                    >
                      {term.length > 15 ? `${term.substring(0, 15)}...` : term}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </form>
      </header>

      {/* Error Display */}
      {errors.length > 0 && (
        <div className="max-w-7xl mx-auto w-full mb-4">
          {errors.map((error, idx) => (
            <div
              key={idx}
              className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 mb-2 flex items-center justify-between"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-sm text-red-300">{error.message}</span>
              </div>
              <button
                onClick={() => clearError(idx)}
                className="text-red-400 hover:text-red-300 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* MAIN CONTENT */}
      <main className="max-w-7xl mx-auto w-full flex-1 grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* LEFT COLUMN: VISUALIZER + STATS */}
        <div className="lg:col-span-1 flex flex-col gap-6">

          {/* VISUALIZER CONTAINER */}
          <div className="bg-slate-900/60 backdrop-blur-sm rounded-2xl border border-slate-800/50 h-[500px] lg:h-[600px] relative overflow-hidden group shadow-2xl shadow-blue-900/10">
            <div className="absolute inset-0 bg-gradient-to-br from-blue-900/10 via-transparent to-cyan-900/5 pointer-events-none" />

            {/* TOGGLES */}
            <div className="absolute top-4 left-4 right-4 z-10 flex justify-between">
              <div className="flex bg-black/60 backdrop-blur-sm rounded-lg p-1 border border-white/10 shadow-lg">
                <button
                  onClick={() => setViewMode('3D')}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md transition-all ${viewMode === '3D'
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
                >
                  <Box size={16} />
                  <span className="text-xs font-medium">3D View</span>
                </button>
                <button
                  disabled={mapPoints.length === 0}
                  onClick={() => mapPoints.length > 0 && setViewMode('MAP')}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md transition-all ${mapPoints.length === 0
                    ? 'opacity-40 cursor-not-allowed'
                    : viewMode === 'MAP'
                      ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
                >
                  <MapIcon size={16} />
                  <span className="text-xs font-medium">Global Map</span>
                </button>
              </div>

              {obsCount > 0 && (
                <div className="bg-teal-900/40 backdrop-blur-sm border border-teal-700/30 px-3 py-1.5 rounded-lg flex items-center gap-2">
                  <div className="w-2 h-2 bg-teal-400 rounded-full animate-pulse" />
                  <span className="text-xs font-medium text-teal-300">
                    {obsCount.toLocaleString()} records
                  </span>
                </div>
              )}
            </div>

            {/* 3D VIEW */}
            {viewMode === '3D' && (
              <div className="absolute inset-0 flex items-center justify-center text-center px-6">
                <div>
                  <div className="w-28 h-28 bg-gradient-to-br from-blue-500/20 to-cyan-500/20 rounded-full flex items-center justify-center mx-auto mb-4 border border-blue-500/50 shadow-[0_0_40px_rgba(59,130,246,0.3)] animate-pulse">
                    <span className="text-5xl">🐠</span>
                  </div>
                  <p className="text-sm font-medium text-blue-400 uppercase tracking-widest mb-2">
                    Species Overview
                  </p>
                  <p className="text-xs text-slate-500 mt-2 max-w-60 mx-auto">
                    {!data
                      ? 'Search a species to map where it has been observed.'
                      : obsCount > 0
                        ? 'Switch to Global Map to see real OBIS sightings.'
                        : 'No mapped sightings for this species, so habitat analysis needs a map.'}
                  </p>
                </div>
              </div>
            )}

            {/* MAP VIEW */}
            {viewMode === 'MAP' && (
              <div className="absolute inset-0">
                {mapPoints.length > 0 && filteredPoints.length > 0 ? (
                  <SpeciesGlobe markers={filteredPoints} onSelect={(p) => setAnalysisPoint(p)} />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="text-center">
                      <div className="w-16 h-16 border-4 border-teal-500/30 border-t-teal-500 rounded-full animate-spin mx-auto mb-4" />
                      <p className="text-sm text-slate-500">Loading map data...</p>
                    </div>
                  </div>
                )}

                {/* Map Controls Overlay */}
                <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between pointer-events-none">
                  <div className="bg-black/60 backdrop-blur-sm border border-teal-500/30 px-3 py-1.5 rounded-lg text-sm text-teal-300 font-medium flex items-center gap-2">
                    <Database className="w-3 h-3" />
                    <span>OBIS: <span className="font-bold text-white">{obsCount.toLocaleString()}</span></span>
                  </div>

                  {/* Time Filter */}
                  {obsCount > 0 && (
                    <div className="flex gap-1">
                      {(['all', 'recent', 'historical'] as const).map((range) => (
                        <button
                          key={range}
                          onClick={() => setTimeRange(range)}
                          className={`px-2 py-1 text-xs rounded border pointer-events-auto transition-all ${timeRange === range
                            ? 'bg-blue-500/20 text-blue-300 border-blue-500/50'
                            : 'bg-black/60 text-slate-400 border-slate-700 hover:border-slate-600'
                            }`}
                        >
                          {range.charAt(0).toUpperCase() + range.slice(1)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* HABITAT ANALYZER WITH CLIMATE SLIDER */}
                {mapPoints.length > 0 && viewMode === 'MAP' && (
                  <div className="absolute bottom-4 right-4 z-20 flex flex-col items-end gap-2 w-full max-w-xs px-4 lg:px-0 lg:max-w-none">

                    {/* RESULT CARD WITH SIMULATION */}
                    {suitability && (
                      <div className="bg-slate-900/95 backdrop-blur-md border border-white/10 p-5 rounded-2xl w-full lg:w-96 shadow-2xl mb-2 animate-fade-in overflow-hidden">

                        {/* 1. HEADER: Time Machine */}
                        <div className="flex justify-between items-center mb-4 border-b border-white/10 pb-3">
                          <div className="flex gap-1 bg-slate-800 p-1 rounded-lg">
                            {(['Current', '2030', '2050', '2100'] as const).map((yr) => (
                              <button
                                key={yr}
                                type="button"
                                disabled={analyzing}
                                onClick={() => {
                                  setYear(yr);
                                  handleAnalyzeHabitat({ year: yr });
                                }}
                                className={`px-2 py-1 text-[10px] font-bold rounded-md transition-all ${(suitability.env?.year || year) === yr
                                    ? 'bg-blue-600 text-white shadow-lg'
                                    : 'text-slate-400 hover:text-white hover:bg-white/10'
                                  }`}
                              >
                                {yr}
                              </button>
                            ))}
                          </div>
                          <button onClick={() => setSuitability(null)} className="text-slate-500 hover:text-white"><X className="w-4 h-4" /></button>
                        </div>

                        {/* 2. PREDICTION SCORE */}
                        <div className="flex items-center gap-4 mb-5">
                          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-3xl shadow-inner border ${suitability.prediction?.survival_chance === 'High' ? 'bg-green-500/20 border-green-500/50' :
                              suitability.prediction?.survival_chance === 'Moderate' ? 'bg-yellow-500/20 border-yellow-500/50' :
                                'bg-red-500/20 border-red-500/50'
                            }`}>
                            {suitability.prediction?.survival_chance === 'High' ? '🛡️' :
                              suitability.prediction?.survival_chance === 'Moderate' ? '⚠️' : '💀'}
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400 uppercase tracking-wider font-bold mb-0.5">Survival Probability</div>
                            <div className="text-2xl font-bold text-white leading-none">
                              {suitability.prediction?.survival_chance || 'Unknown'}
                            </div>
                            <div className="text-xs text-slate-400 mt-1 flex gap-2">
                              <span>Trend: <span className={suitability.prediction?.population_trend === 'Collapsing' ? 'text-red-400' : 'text-white'}>
                                {suitability.prediction?.population_trend}
                              </span></span>
                            </div>
                          </div>
                        </div>

                        {/* 3. COMPARISON VIEW (Live vs Future) */}
                        <div className="grid grid-cols-2 gap-4 mb-5 bg-slate-800/30 p-3 rounded-xl border border-white/5">
                          <div>
                            <h5 className="text-[10px] text-slate-500 uppercase mb-2">Current</h5>
                            <div className="space-y-1">
                              <div className="flex justify-between text-xs"><span className="text-slate-400">Temp</span> <span>{suitability.env?.live_temp ?? 'N/A'}°C</span></div>
                              <div className="flex justify-between text-xs"><span className="text-slate-400">pH</span> <span>8.10</span></div>
                              <div className="flex justify-between text-xs"><span className="text-slate-400">Waves</span> <span>{suitability.live_waves ?? 0} m</span></div>
                            </div>
                          </div>
                          <div className="border-l border-white/10 pl-4">
                            <h5 className="text-[10px] text-amber-500 uppercase mb-2">Future ({suitability.env?.year})</h5>
                            <div className="space-y-1">
                              <div className="flex justify-between text-xs font-bold text-white"><span className="text-slate-400 font-normal">Temp</span> <span>{suitability.env?.sim_temp ?? 'N/A'}°C</span></div>
                              <div className="flex justify-between text-xs font-bold text-white"><span className="text-slate-400 font-normal">pH</span> <span>{suitability.env?.sim_ph}</span></div>
                            </div>
                          </div>
                        </div>

                        {/* 4. SPECIFIC IMPACTS LIST (The part you wanted) */}
                        {suitability.climate_impacts && suitability.climate_impacts.length > 0 && (
                          <div className="mb-4 bg-red-900/10 border border-red-500/20 p-3 rounded-lg">
                            <div className="text-[10px] font-bold text-red-400 uppercase mb-2">Critical Stressors</div>
                            <ul className="space-y-1">
                              {suitability.climate_impacts.map((impact: string, index: number) => (
                                <li key={index} className="text-xs text-red-200 flex items-start gap-2">
                                  <span className="mt-0.5 text-red-500">•</span>
                                  {impact}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* 5. CONTROLS (Fishing/Pollution) */}
                        <div className="mb-4 space-y-3 border-t border-white/10 pt-3">
                          <div className="text-[10px] font-bold text-slate-400 uppercase flex justify-between">
                            <span>Human Stressors</span>
                            <span className="text-xs text-slate-600 font-normal">added on top of {suitability.env?.year} preset</span>
                          </div>

                          {/* Extra warming slider */}
                          <div>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-1">
                              <span>Extra warming</span>
                              <span className="text-white">{simOffset > 0 ? '+' : ''}{simOffset.toFixed(1)}°C</span>
                            </div>
                            <input
                              type="range" min="-2" max="6" step="0.5"
                              value={simOffset}
                              aria-label="Extra warming in degrees Celsius"
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                setSimOffset(v);
                                scheduleAnalysis({ offset: v });
                              }}
                              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                            />
                          </div>

                          {/* Fishing Slider */}
                          <div>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-1">
                              <span>Fishing Pressure</span>
                              <span className="text-white">{Math.round(fishingPressure * 100)}%</span>
                            </div>
                            <input
                              type="range" min="0" max="1" step="0.1"
                              value={fishingPressure}
                              aria-label="Fishing pressure"
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                setFishingPressure(v);
                                scheduleAnalysis({ fishing: v });
                              }}
                              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-red-500"
                            />
                          </div>

                          {/* Pollution Slider */}
                          <div>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-1">
                              <span>Pollution / Traffic</span>
                              <span className="text-white">{Math.round(pollutionLevel * 100)}%</span>
                            </div>
                            <input
                              type="range" min="0" max="1" step="0.1"
                              value={pollutionLevel}
                              aria-label="Pollution level"
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                setPollutionLevel(v);
                                scheduleAnalysis({ pollution: v });
                              }}
                              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-purple-500"
                            />
                          </div>
                        </div>

                        {/* 6. AI EXPLANATION */}
                        <div className="bg-blue-900/20 border border-blue-500/20 p-3 rounded-lg">
                          <div className="flex items-center gap-2 mb-1">
                            <Activity className="w-3 h-3 text-blue-400" />
                            <span className="text-[10px] font-bold text-blue-300 uppercase">Analysis</span>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed">
                            {suitability.prediction?.explanation}
                          </p>
                        </div>
                        <p className="mt-3 text-[10px] text-slate-500">
                          Location: {analysisPoint ? formatCoord(analysisPoint.lat, analysisPoint.lng) : 'median sighting'} ·
                          {' '}Thermal score {suitability.score} · {suitability.data_source ?? 'Open-Meteo'}
                        </p>

                      </div>
                    )}


                    {/* ANALYZE BUTTON */}
                    {!suitability && (
                      <p className="text-[10px] text-slate-300 bg-black/60 px-2 py-1 rounded">
                        {analysisPoint
                          ? `Analysing sighting at ${formatCoord(analysisPoint.lat, analysisPoint.lng)}`
                          : 'Tip: click a sighting on the globe to analyse that spot'}
                      </p>
                    )}
                    <div className="flex gap-2 w-full lg:w-auto justify-end">
                      <button
                        type="button"
                        onClick={() => handleAnalyzeHabitat()}
                        disabled={analyzing}
                        className="bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white text-sm font-medium py-2.5 px-4 rounded-xl shadow-lg flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed group flex-1 lg:flex-none"
                      >
                        {analyzing ? (
                          <>
                            <span className="animate-spin">⟳</span>
                            <span>Analyzing...</span>
                          </>
                        ) : (
                          <>
                            <Activity className="w-4 h-4" />
                            <span>{suitability ? 'Re-analyze' : 'Analyze Habitat'}</span>
                          </>
                        )}
                      </button>

                      {suitability && (
                        <button
                          type="button"
                          onClick={() => handleAnalyzeHabitat()}
                          disabled={analyzing}
                          className="p-2.5 rounded-xl border border-slate-700 hover:border-slate-600 disabled:opacity-50 transition-colors flex-none"
                          title="Re-analyze"
                        >
                          <RefreshCw className={`w-4 h-4 ${analyzing ? 'animate-spin' : ''}`} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* STATS CARD */}
          {data && (
            <div className="bg-slate-900/60 backdrop-blur-sm rounded-2xl border border-slate-800/50 p-6 shadow-lg">
              <div className="flex items-start justify-between mb-5">
                <div>
                  <h2 className="text-xl font-bold text-white">{data.common_name}</h2>
                  <p className="italic text-blue-300 text-sm mt-1 flex items-center gap-2">
                    {data.scientific_name}
                    {obsCount > 0 && (
                      <span className="text-xs font-normal text-slate-500 bg-slate-800/50 px-2 py-0.5 rounded-full">
                        Verified
                      </span>
                    )}
                  </p>
                  {isSimulationMode && (
                    <div className="flex items-center gap-1 mt-2">
                      <div className="w-2 h-2 bg-amber-400 rounded-full animate-pulse" />
                      <span className="text-xs text-amber-300 font-medium">
                        Scenario active ({suitability?.env?.year ?? year}{simOffset ? `, ${simOffset > 0 ? '+' : ''}${simOffset}°C` : ''})
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {obsCount > 0 && (
                    <div className="bg-blue-900/30 text-blue-300 text-xs font-medium px-3 py-1.5 rounded-full border border-blue-700/50 flex items-center gap-1.5">
                      <MapPin className="w-3 h-3" />
                      {obsCount} sightings
                    </div>
                  )}
                  <div className="flex gap-1">
                    <button
                      onClick={handleExportData}
                      disabled={exporting}
                      className="p-1.5 rounded-lg border border-slate-700 hover:border-slate-600 disabled:opacity-50 transition-colors"
                      title="Export data"
                    >
                      {exporting ? (
                        <span className="animate-spin">⟳</span>
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      onClick={handleShare}
                      className="p-1.5 rounded-lg border border-slate-700 hover:border-slate-600 transition-colors"
                      title="Share"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <StatCard
                  icon={<Waves className="w-4 h-4" />}
                  title="Habitat"
                  value={data.habitat_type}
                  color="blue"
                />
                <StatCard
                  icon={<Anchor className="w-4 h-4" />}
                  title="Depth Range"
                  value={data.depth_range}
                  color="cyan"
                />
                <StatCard
                  icon={<Thermometer className="w-4 h-4" />}
                  title="Temperature"
                  value={data.temperature_preference}
                  color="orange"
                />
                <StatCard
                  icon={<Globe className="w-4 h-4" />}
                  title="Distribution"
                  value={obsCount > 0 ? `${obsCount.toLocaleString()} records` : 'Pending'}
                  color="teal"
                />
              </div>

              {data.educational_brief && (
                <div className="mt-6 pt-5 border-t border-slate-800/50">
                  <div className="flex items-center gap-2 mb-2">
                    <BookOpen className="w-4 h-4 text-blue-400" />
                    <span className="text-sm font-medium text-slate-300">Quick Facts</span>
                  </div>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    {data.educational_brief}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: TEXT ANALYSIS */}
        {data && (
          <div className="lg:col-span-2 bg-slate-900/60 backdrop-blur-sm rounded-2xl border border-slate-800/50 p-6 md:p-8 overflow-y-auto custom-scrollbar shadow-lg lg:max-h-[800px]">
            <div className="sticky top-0 bg-slate-900/80 backdrop-blur-sm z-10 pb-5 mb-6 border-b border-slate-800/50">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="bg-gradient-to-br from-blue-500 to-cyan-500 p-2.5 rounded-xl text-white shadow-md">
                    <Info size={22} />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-white">
                      Ecological Analysis
                    </h3>
                    <p className="text-sm text-slate-400 mt-1">
                      Comprehensive habitat assessment and behavioral profile
                    </p>
                  </div>
                </div>
                {isSimulationMode && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-900/30 rounded-lg border border-amber-700/50">
                    <ThermometerSun className="w-4 h-4 text-amber-400" />
                    <span className="text-xs font-medium text-amber-300">
                      Scenario: {suitability?.env?.year ?? year}{simOffset ? ` ${simOffset > 0 ? '+' : ''}${simOffset}°C` : ''}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="prose prose-invert prose-lg max-w-none 
                          prose-headings:text-blue-300 prose-headings:font-semibold
                          prose-strong:text-white prose-strong:font-semibold
                          prose-a:text-cyan-400 prose-a:no-underline hover:prose-a:underline
                          prose-ul:my-4 prose-li:my-1
                          prose-p:text-slate-300 prose-p:leading-relaxed">
              <ReactMarkdown>
                {data.detailed_explanation}
              </ReactMarkdown>
            </div>
            {isSimulationMode && suitability?.climate_impacts && (
              <div className="mt-8 p-5 bg-gradient-to-r from-amber-900/10 via-orange-900/5 to-amber-900/5 border border-amber-700/30 rounded-xl">
                <div className="flex items-start gap-4">
                  <div className="bg-amber-500/20 p-2 rounded-lg">
                    <ThermometerSun className="w-5 h-5 text-amber-400" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-amber-300 mb-2">
                      Scenario context ({suitability.env?.year})
                    </p>
                    <p className="text-sm text-amber-500/90 leading-relaxed mb-3">
                      This what-if combines live sea-surface temperature at the selected sighting with simplified
                      warming, acidification, oxygen and human-pressure presets.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {suitability.climate_impacts.map((impact: string, index: number) => (
                        <div key={index} className="text-xs text-amber-600 flex items-start gap-2 bg-amber-900/10 p-2 rounded">
                          <span className="text-amber-500 mt-0.5">•</span>
                          <span>{impact}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}



            <div className="mt-8 p-5 bg-gradient-to-r from-yellow-900/10 via-amber-900/5 to-yellow-900/5 border border-yellow-700/30 rounded-xl">
              <div className="flex items-start gap-4">
                <div className="bg-yellow-500/20 p-2 rounded-lg">
                  <AlertCircle className="w-5 h-5 text-yellow-400" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-yellow-300 mb-2">
                    Data Source & Limitations
                  </p>
                  <p className="text-sm text-yellow-500/90 leading-relaxed">
                    {isSimulationMode
                      ? 'Scenarios add simplified IPCC-style warming, acidification and deoxygenation presets to live sea-surface temperature. Treat results as illustrative what-ifs, not forecasts.'
                      : 'The species profile is AI-generated and may contain errors. Sighting locations are real records from OBIS. This is not a conservation status assessment.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-4 mt-3 pt-3 border-t border-yellow-800/30">
                    <span className="text-xs text-yellow-600 flex items-center gap-1">
                      <Database className="w-3 h-3" />
                      Source: {isSimulationMode ? 'AI profile + OBIS + Open-Meteo + scenario presets' : 'AI profile + OBIS'}
                    </span>
                    <span className="text-xs text-yellow-600 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Mode: {isSimulationMode ? 'Simulation' : 'Live Analysis'}
                    </span>
                    <span className="text-xs text-yellow-600 flex items-center gap-1">
                      <BarChart className="w-3 h-3" />
                      Confidence: {isSimulationMode ? 'Low (what-if scenario)' : 'Medium (AI summary)'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* EMPTY STATE */}
      {!data && !loading && (
        <div className="flex-1 flex items-center justify-center text-slate-600 relative">
          <div className="text-center max-w-2xl mx-auto px-4 py-12">
            <div className="relative mb-10">
              <div className="w-40 h-40 bg-gradient-to-br from-blue-900/20 to-cyan-900/10 rounded-full mx-auto flex items-center justify-center border-2 border-slate-800/50 shadow-2xl">
                <div className="relative">
                  <Globe className="w-24 h-24 text-slate-700 opacity-20" />
                  <div className="absolute inset-0 border-2 border-dashed border-blue-500/20 rounded-full animate-spin-slow" />
                </div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-12 h-12 bg-gradient-to-br from-blue-500/30 to-cyan-500/30 rounded-full blur-xl" />
                </div>
              </div>

              <div className="absolute top-6 left-1/4 w-8 h-8 bg-blue-500/10 rounded-full animate-bounce" />
              <div className="absolute top-12 right-1/4 w-6 h-6 bg-cyan-500/10 rounded-full animate-bounce delay-300" />
            </div>

            <h3 className="text-2xl font-semibold text-slate-300 mb-4">
              Discover Marine Biodiversity
            </h3>
            <p className="text-slate-500 mb-8 text-lg leading-relaxed max-w-lg mx-auto">
              Enter a marine species name to begin comprehensive analysis.
              Our engine retrieves biological data, global observations,
              and habitat suitability metrics with climate simulation capabilities.
            </p>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-10">
              {exampleSpecies.map((species) => (
                <button
                  key={species.name}
                  onClick={() => handleQuickSearch(species.name)}
                  className="text-sm text-blue-400 hover:text-blue-300 bg-slate-900/50 hover:bg-slate-800/70 px-4 py-3 rounded-xl border border-slate-800 hover:border-blue-500/30 transition-all hover:scale-[1.02] hover:shadow-lg hover:shadow-blue-900/10 group text-left"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-lg">{species.emoji}</span>
                    <ChevronRight className="w-4 h-4 opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                  </div>
                  <div className="font-medium">{species.name.split(' ')[0]}</div>
                  <div className="text-xs text-slate-500 mt-1">{species.type}</div>
                  <div className="w-full h-px bg-gradient-to-r from-blue-500/0 via-blue-500/30 to-blue-500/0 mt-2 opacity-0 group-hover:opacity-100 transition-opacity" />
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-6 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-blue-500/50 rounded-full animate-pulse" />
                <span>Biological Data</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-teal-500/50 rounded-full animate-pulse delay-300" />
                <span>Global Observations</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-indigo-500/50 rounded-full animate-pulse delay-700" />
                <span>Habitat Analysis</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-amber-500/50 rounded-full animate-pulse delay-1000" />
                <span>Climate Simulation</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {loading && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="text-center">
            <div className="relative mb-6">
              <div className="w-20 h-20 border-4 border-slate-800 border-t-blue-500 rounded-full animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <Droplets className="w-8 h-8 text-blue-400 animate-pulse" />
              </div>
            </div>
            <p className="text-lg text-slate-300 font-medium">Retrieving marine data...</p>
            <p className="text-sm text-slate-500 mt-2">Querying biological databases and observation records</p>
          </div>
        </div>
      )}

      <footer className="max-w-7xl mx-auto w-full mt-8 pt-6 border-t border-slate-800/50 text-center text-xs text-slate-600 relative z-10">
        <p className="flex items-center justify-center gap-2">
          <Navigation className="w-3 h-3" />
          FloatChat Marine Bio • Sightings: OBIS • Sea conditions: Open-Meteo • Profiles: AI-generated
        </p>
      </footer>
    </div>
  );
}

interface StatCardProps {
  icon: React.ReactNode;
  title: string;
  value: string;
  color: 'blue' | 'cyan' | 'orange' | 'teal';
}
interface ApiError {
  message: string;
  status?: number;
}


function StatCard({ icon, title, value, color }: StatCardProps) {
  const colorClasses = {
    blue: 'text-blue-400 border-blue-500/20 bg-blue-500/10',
    cyan: 'text-cyan-400 border-cyan-500/20 bg-cyan-500/10',
    orange: 'text-orange-400 border-orange-500/20 bg-orange-500/10',
    teal: 'text-teal-400 border-teal-500/20 bg-teal-500/10'
  };

  return (
    <div className={`border rounded-xl p-4 transition-all hover:scale-[1.02] group ${colorClasses[color]}`}>
      <div className="flex items-center gap-2 mb-2">
        <div className="p-1.5 rounded-lg bg-white/5 group-hover:bg-white/10 transition-colors">
          <div className="text-current">
            {icon}
          </div>
        </div>
        <span className="text-sm font-medium text-slate-400 uppercase tracking-wide">
          {title}
        </span>
      </div>
      <p className="text-white font-semibold text-lg">{value}</p>
      <div className={`w-full h-px bg-gradient-to-r from-current/0 via-current/20 to-current/0 mt-3 opacity-0 group-hover:opacity-100 transition-opacity`} />
    </div>
  );
}