'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import ReactMarkdown from 'react-markdown';
import { NexusProvider, useNexus } from '@/context/NexusContext';
import { apiPost, errorMessage } from '@/lib/api';
import { formatCoord } from '@/lib/geo';
import type { EntityType, MaritimeEntity } from '@/types/nexus';
import type { TacticalMarker } from '@/types/tactical';

const TacticalGlobe = dynamic(() => import('@/components/TacticalGlobe'), { ssr: false });

type Tool = 'SELECT' | 'SHIP' | 'STORM' | 'PIRACY' | 'POLITICAL';

const DEFAULT_RADIUS_NM: Record<Exclude<Tool, 'SELECT'>, number> = { SHIP: 0, STORM: 300, PIRACY: 200, POLITICAL: 500 };
const DEFAULT_NAMES: Record<Exclude<Tool, 'SELECT'>, string> = {
  SHIP: 'Ship',
  STORM: 'Storm',
  PIRACY: 'Piracy Zone',
  POLITICAL: 'Sanction Zone',
};

function riskLevel(score: number): { label: string; color: string } {
  if (score >= 200) return { label: 'CRITICAL', color: 'text-red-400' };
  if (score >= 75) return { label: 'HIGH', color: 'text-orange-400' };
  if (score > 0) return { label: 'ELEVATED', color: 'text-yellow-400' };
  return { label: 'LOW', color: 'text-green-400' };
}

function SituationRoomContent() {
  const { entities, interactions, globalRiskScore, addEntity, updateEntityPosition, removeEntity, clearEntities, snapshot } =
    useNexus();

  const [selectedTool, setSelectedTool] = useState<Tool>('SELECT');
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const handleGlobeClick = (coords: { lat: number, lng: number }) => {
    if (selectedTool === 'SELECT') {
      if (selectedEntityId) {
        updateEntityPosition(selectedEntityId, coords.lat, coords.lng);
      }
      return;
    }

    const newId = `${selectedTool.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}`;
    const entity: MaritimeEntity = {
      id: newId,
      type: selectedTool as EntityType,
      name: `${DEFAULT_NAMES[selectedTool]} ${entities.filter((e) => e.type === selectedTool).length + 1}`,
      isActive: true,
      position: coords,
      radiusNm: DEFAULT_RADIUS_NM[selectedTool],
      severity: selectedTool === 'POLITICAL' || selectedTool === 'PIRACY' ? 'CRITICAL' : 'MODERATE',
      attributes: selectedTool === 'SHIP' ? { cargoValue: 100 } : {},
    };
    addEntity(entity);
  };

  const deleteSelected = () => {
    if (!selectedEntityId) return;
    removeEntity(selectedEntityId);
    setSelectedEntityId(null);
  };

  const handleEntitySelect = (id: string) => {
    // While deploying, clicking an existing marker drops the new asset on top of it
    const target = entities.find((e) => e.id === id);
    if (selectedTool !== 'SELECT' && target) {
      handleGlobeClick(target.position);
      return;
    }
    setSelectedEntityId(id);
    setSelectedTool('SELECT');
  };

  const visualEntities: TacticalMarker[] = entities.map((e) => ({
    id: e.id,
    type: e.type,
    position: e.position,
    name: e.name,
    radiusNm: e.radiusNm,
    severity: e.severity,
    isSelected: e.id === selectedEntityId,
  }));
  const selectedEntity = entities.find((e) => e.id === selectedEntityId) ?? null;
  const risk = riskLevel(globalRiskScore);

  const triggerAI = async () => {
    setIsAnalyzing(true);
    setAiAnalysis(null);
    try {
      const data = await apiPost<{ analysis: string }>('/analyze-situation', snapshot);
      setAiAnalysis(data.analysis);
    } catch (error) {
      setAiAnalysis(`## NEXUS OFFLINE\n${errorMessage(error)}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="w-full min-h-screen lg:h-screen pt-16 bg-gradient-to-br from-gray-950 via-black to-blue-950/30 flex flex-col lg:flex-row lg:overflow-hidden relative">
      {/* Subtle grid background */}
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:20px_20px] pointer-events-none" />

      {/* Glowing orbs */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-cyan-500/5 rounded-full blur-3xl animate-pulse" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-500/5 rounded-full blur-3xl" />

      {/* LEFT TOOLBAR - Enhanced Tactical Panel */}
      <aside className="w-full lg:w-80 bg-gradient-to-b from-gray-900/95 to-black/95 border-b lg:border-b-0 lg:border-r border-white/10 py-5 px-5 flex flex-col gap-6 shadow-2xl backdrop-blur-sm z-20 lg:overflow-y-auto custom-scrollbar">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-2 h-6 bg-gradient-to-b from-cyan-500 to-blue-500 rounded-full" />
            <h1 className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-400 font-bold tracking-widest text-sm uppercase">
              Nexus Command Interface
            </h1>
          </div>
          <p className="text-gray-400 text-[10px] tracking-widest font-medium">BUILD A SCENARIO, THEN ASK NEXUS AI</p>
        </div>

        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent" />
            <label className="text-gray-400 text-[10px] uppercase tracking-wider font-bold whitespace-nowrap">
              Control Mode
            </label>
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent" />
          </div>
          <ToolButton
            label="Select / Move"
            active={selectedTool === 'SELECT'}
            onClick={() => setSelectedTool('SELECT')}
            icon="👆"
            description="Select and reposition entities"
          />
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-blue-500/50 to-transparent" />
            <label className="text-gray-400 text-[10px] uppercase tracking-wider font-bold whitespace-nowrap">
              Deploy Assets
            </label>
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-blue-500/50 to-transparent" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <ToolButton label="Ship" active={selectedTool === 'SHIP'} onClick={() => setSelectedTool('SHIP')} icon="🚢" variant="ship" />
            <ToolButton label="Storm" active={selectedTool === 'STORM'} onClick={() => setSelectedTool('STORM')} icon="🌪️" variant="storm" />
            <ToolButton label="Piracy" active={selectedTool === 'PIRACY'} onClick={() => setSelectedTool('PIRACY')} icon="🏴‍☠️" variant="piracy" />
            <ToolButton label="Political" active={selectedTool === 'POLITICAL'} onClick={() => setSelectedTool('POLITICAL')} icon="🏛️" variant="political" />
          </div>
        </section>

        {/* Status Panel */}
        <div className="mt-auto space-y-4">
          <div className="bg-gradient-to-r from-gray-900/80 to-black/80 p-4 rounded-xl border border-white/10 backdrop-blur-sm">
            <div className="flex items-center justify-between mb-2">
              <span className="text-gray-400 text-[10px] uppercase tracking-wider">Active Tool</span>
              <span className="text-cyan-400 font-bold text-sm animate-pulse">{selectedTool}</span>
            </div>
            {selectedEntity ? (
              <div className="text-xs text-gray-300 space-y-2">
                <div className="text-green-400 font-bold">{selectedEntity.name}</div>
                <div className="font-mono text-gray-400">{formatCoord(selectedEntity.position.lat, selectedEntity.position.lng)}</div>
                {selectedEntity.radiusNm > 0 && <div className="text-gray-400">Radius: {selectedEntity.radiusNm} nm</div>}
                <p className="text-gray-400">Click the globe to move it.</p>
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={deleteSelected} className="px-3 py-1 rounded bg-red-600/80 hover:bg-red-600 text-white font-bold">
                    Remove
                  </button>
                  <button type="button" onClick={() => setSelectedEntityId(null)} className="px-3 py-1 rounded bg-gray-700 hover:bg-gray-600">
                    Deselect
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-gray-300">
                {selectedTool === 'SELECT' ? 'Click a marker on the globe to select it.' : 'Click on the globe to deploy.'}
              </p>
            )}
          </div>

          {/* Entity Counter */}
          <div className="bg-gradient-to-r from-black/60 to-gray-900/60 p-3 rounded-lg border border-white/5">
            <div className="flex items-center justify-between">
              <span className="text-gray-400 text-[10px] uppercase tracking-wider">Active Entities</span>
              <span className="text-3xl font-bold bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">
                {entities.length}
              </span>
            </div>
            {entities.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearEntities();
                  setSelectedEntityId(null);
                  setAiAnalysis(null);
                }}
                className="mt-2 w-full py-1.5 text-xs rounded border border-white/10 text-gray-400 hover:text-white hover:border-white/20"
              >
                Clear map
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* CENTER GLOBE - Enhanced with HUD Elements */}
      <section className={`flex-1 h-[60vh] lg:h-full relative ${selectedTool !== 'SELECT' ? 'cursor-crosshair' : 'cursor-default'}`}>
        <TacticalGlobe
          scenarioMarkers={visualEntities}
          onGlobeClick={handleGlobeClick}
          onMarkerSelect={handleEntitySelect}
          showFleet={false}
        />

        {/* HUD Overlay */}
        <div className="absolute top-4 left-4 right-4 pointer-events-none">
          <div className="flex items-center justify-between">
            <div className="bg-black/60 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                <span className="text-sm text-gray-300">System Status: <span className="text-green-400 font-bold">OPERATIONAL</span></span>
              </div>
            </div>

            <div className="bg-black/60 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 shadow-2xl">
              <div className="text-sm">
                <span className="text-gray-400">Risk: </span>
                <span className={`${risk.color} font-bold`}>{risk.label}</span>
                <span className="text-gray-500 font-mono"> ({globalRiskScore})</span>
              </div>
            </div>
          </div>
        </div>

        <div className="absolute bottom-4 left-4 bg-black/60 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 shadow-2xl text-xs text-gray-400">
          {selectedTool === 'SELECT'
            ? 'Click a marker to select it, then click the globe to move it'
            : `Click the globe to deploy a ${DEFAULT_NAMES[selectedTool].toLowerCase()}`}
        </div>
      </section>

      {/* RIGHT PANEL - Enhanced Intelligence Display */}
      <aside className="w-full lg:w-96 bg-gradient-to-b from-gray-900/95 to-black/95 border-t lg:border-t-0 lg:border-l border-white/10 py-5 px-6 flex flex-col shadow-2xl backdrop-blur-sm z-20 lg:overflow-y-auto custom-scrollbar">
        <div className="space-y-1 mb-6">
          <div className="flex items-center gap-2">
            <div className="w-2 h-6 bg-gradient-to-b from-purple-500 to-pink-500 rounded-full" />
            <h2 className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-400 font-bold tracking-widest text-sm uppercase">
              Intelligence Console
            </h2>
          </div>
          <p className="text-gray-400 text-[10px] tracking-widest font-medium">REAL-TIME THREAT MONITOR</p>
        </div>

        {/* Threat Feed */}
        <div className="mb-6 flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs text-gray-400 uppercase tracking-wider font-bold">Active Threats</h3>
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${interactions.length > 0 ? 'bg-red-500 animate-pulse' : 'bg-green-500'}`} />
              <span className="text-xs text-gray-400">{interactions.length} alerts</span>
            </div>
          </div>

          <div className="bg-gradient-to-b from-black/40 to-gray-900/40 p-4 rounded-xl border border-white/5 h-48 overflow-y-auto space-y-2 custom-scrollbar">
            {interactions.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-gray-500">
                <div className="w-8 h-8 border-2 border-gray-600 rounded-full flex items-center justify-center mb-2">
                  <div className="w-4 h-4 border-2 border-gray-600 rounded-full" />
                </div>
                <p className="text-xs tracking-widest">NO CONFLICTS</p>
                <p className="text-[10px] mt-1">Place a ship inside a storm, piracy or sanction zone</p>
              </div>
            ) : (
              interactions.map(i => (
                <div
                  key={i.id}
                  className="p-3 rounded-lg bg-gradient-to-r from-red-900/20 to-transparent border-l-4 border-red-500 backdrop-blur-sm animate-fade-in"
                >
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                    <strong className="text-red-400 text-xs uppercase tracking-wider">{i.type}</strong>
                    <span className="text-gray-500 text-[10px] ml-auto">{new Date(i.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <p className="text-gray-300 text-xs">{i.description}</p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* AI Analysis Button */}
        <button
          onClick={triggerAI}
          disabled={isAnalyzing}
          className={`group relative w-full py-4 rounded-xl text-sm font-bold tracking-wider transition-all duration-300 overflow-hidden mb-6 flex-shrink-0 ${isAnalyzing
              ? 'bg-gradient-to-r from-gray-800 to-gray-900 cursor-not-allowed'
              : 'bg-gradient-to-r from-cyan-600/20 to-blue-600/20 hover:from-cyan-600/30 hover:to-blue-600/30 active:scale-[0.98]'
            }`}
        >
          <div className="absolute inset-0 bg-gradient-to-r from-cyan-500/10 to-blue-500/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
          <div className="relative flex items-center justify-center gap-3">
            {isAnalyzing ? (
              <>
                <div className="w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                <span className="text-cyan-300">ANALYZING SITUATION…</span>
              </>
            ) : (
              <>
                <div className="w-5 h-5 bg-gradient-to-r from-cyan-400 to-blue-400 rounded-sm rotate-45" />
                <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">
                  GENERATE AI SITREP
                </span>
              </>
            )}
          </div>
        </button>

        {/* AI Analysis Output - FIXED */}
        {aiAnalysis && (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-3 flex-shrink-0">
              <h3 className="text-xs text-gray-400 uppercase tracking-wider font-bold">AI Analysis Report</h3>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-cyan-500 rounded-full animate-pulse" />
                <span className="text-xs text-cyan-400">LIVE</span>
              </div>
            </div>

            <div className="flex-1 bg-gradient-to-b from-black/40 to-gray-900/40 p-5 rounded-xl border border-white/5 overflow-y-auto min-h-0 custom-scrollbar">
              <div className="prose prose-invert prose-sm max-w-none space-y-3">
                <ReactMarkdown
                  components={{
                    h2: ({ children }) => (
                      <h2 className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 to-blue-300 uppercase tracking-wider text-sm border-b border-white/10 pb-2 mb-3">
                        {children}
                      </h2>
                    ),
                    h3: ({ children }) => (
                      <h3 className="text-white uppercase text-xs mt-4 mb-2 tracking-wider">
                        {children}
                      </h3>
                    ),
                    strong: ({ children }) => (
                      <strong className="bg-gradient-to-r from-cyan-900/30 to-blue-900/30 px-2 py-0.5 rounded">
                        {children}
                      </strong>
                    ),
                    p: ({ children }) => (
                      <p className="text-gray-300 text-sm leading-relaxed">
                        {children}
                      </p>
                    ),
                    ul: ({ children }) => (
                      <ul className="space-y-2 pl-4 border-l border-white/10">
                        {children}
                      </ul>
                    ),
                    li: ({ children }) => (
                      <li className="text-gray-300 text-sm flex items-start gap-2">
                        <div className="w-1.5 h-1.5 bg-cyan-500 rounded-full mt-2 flex-shrink-0" />
                        {children}
                      </li>
                    ),
                  }}
                >
                  {aiAnalysis}
                </ReactMarkdown>
              </div>
            </div>
          </div>
        )}
      </aside>

    </div>
  );
}

export default function SituationRoomPage() {
  return (
    <NexusProvider>
      <SituationRoomContent />
    </NexusProvider>
  );
}

interface ToolButtonProps {
  label: string;
  active: boolean;
  onClick: () => void;
  icon: string;
  description?: string;
  variant?: 'ship' | 'storm' | 'piracy' | 'political' | 'default';
}

function ToolButton({ label, active, onClick, icon, description, variant = 'default' }: ToolButtonProps) {
  const variantStyles = {
    ship: 'from-blue-500/20 to-cyan-500/20 border-blue-500/30',
    storm: 'from-purple-500/20 to-indigo-500/20 border-purple-500/30',
    piracy: 'from-red-500/20 to-orange-500/20 border-red-500/30',
    political: 'from-yellow-500/20 to-amber-500/20 border-yellow-500/30',
    default: 'from-gray-800 to-gray-900 border-gray-700'
  };

  return (
    <button
      onClick={onClick}
      className={`group relative w-full p-3 rounded-xl border transition-all duration-300 text-left overflow-hidden ${active
          ? `bg-gradient-to-r ${variantStyles[variant]} scale-[1.02] shadow-lg shadow-current/10`
          : 'bg-gradient-to-r from-gray-800/50 to-gray-900/50 border-white/5 hover:border-white/10 hover:scale-[1.01]'
        }`}
    >
      {active && (
        <div className="absolute inset-0 bg-gradient-to-r from-current/5 to-transparent animate-pulse" />
      )}

      <div className="relative flex items-center gap-3">
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-xl backdrop-blur-sm ${active
            ? 'bg-white/10'
            : 'bg-black/30'
          }`}>
          {icon}
        </div>
        <div className="flex-1">
          <div className="flex items-center justify-between">
            <span className={`font-bold text-sm ${active ? 'text-white' : 'text-gray-300'
              }`}>
              {label}
            </span>
            {active && (
              <div className="w-2 h-2 bg-gradient-to-r from-cyan-500 to-blue-500 rounded-full animate-pulse" />
            )}
          </div>
          {description && (
            <p className="text-gray-400 text-[10px] mt-1 leading-tight">{description}</p>
          )}
        </div>
      </div>
    </button>
  );
}