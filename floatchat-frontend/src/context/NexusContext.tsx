'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { InteractionEvent, MaritimeEntity } from '@/types/nexus';
import { runSimulationTick } from '@/utils/nexusPhysics';

interface NexusSnapshot {
  entities: MaritimeEntity[];
  active_interactions: InteractionEvent[];
  global_risk_score: number;
}

interface NexusContextType {
  entities: MaritimeEntity[];
  interactions: InteractionEvent[];
  globalRiskScore: number;
  addEntity: (entity: MaritimeEntity) => void;
  updateEntityPosition: (id: string, lat: number, lng: number) => void;
  removeEntity: (id: string) => void;
  clearEntities: () => void;
  /** Payload for POST /analyze-situation */
  snapshot: NexusSnapshot;
}

const NexusContext = createContext<NexusContextType | undefined>(undefined);

export function NexusProvider({ children }: { children: React.ReactNode }) {
  const [entities, setEntities] = useState<MaritimeEntity[]>([]);

  // Entities are static between edits, so conflicts only need recomputing when they change
  const interactions = useMemo(() => runSimulationTick(entities), [entities]);
  const globalRiskScore = useMemo(() => interactions.reduce((acc, i) => acc + i.severityScore, 0), [interactions]);

  const addEntity = useCallback((entity: MaritimeEntity) => setEntities((prev) => [...prev, entity]), []);
  const updateEntityPosition = useCallback((id: string, lat: number, lng: number) => {
    setEntities((prev) => prev.map((e) => (e.id === id ? { ...e, position: { lat, lng } } : e)));
  }, []);
  const removeEntity = useCallback((id: string) => setEntities((prev) => prev.filter((e) => e.id !== id)), []);
  const clearEntities = useCallback(() => setEntities([]), []);

  const value = useMemo<NexusContextType>(
    () => ({
      entities,
      interactions,
      globalRiskScore,
      addEntity,
      updateEntityPosition,
      removeEntity,
      clearEntities,
      snapshot: { entities, active_interactions: interactions, global_risk_score: globalRiskScore },
    }),
    [entities, interactions, globalRiskScore, addEntity, updateEntityPosition, removeEntity, clearEntities],
  );

  return <NexusContext.Provider value={value}>{children}</NexusContext.Provider>;
}

export const useNexus = () => {
  const context = useContext(NexusContext);
  if (!context) throw new Error('useNexus must be used within a NexusProvider');
  return context;
};
