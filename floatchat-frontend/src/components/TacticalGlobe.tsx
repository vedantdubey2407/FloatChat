'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Globe, { type GlobeMethods } from 'react-globe.gl';
import { GLOBE_TEXTURES, nmToDegrees } from '@/lib/geo';
import type { ActiveStorm, AffectedShip, ImpactAnalysis, Scenario, TacticalMarker } from '@/types/tactical';

export interface TacticalGlobeProps {
  activeScenario?: Scenario | null;
  activeStorms?: ActiveStorm[];
  onUpdateAnalysis?: (data: ImpactAnalysis) => void;
  focusedStormId?: string | null;
  onStormSelect?: (id: string) => void;
  /** HTML markers (War Room scenario markers or Situation Room entities) */
  scenarioMarkers?: TacticalMarker[];
  onMarkerSelect?: (id: string) => void;
  onGlobeClick?: (coords: { lat: number; lng: number }) => void;
  /** Show the simulated commercial fleet used for impact analysis */
  showFleet?: boolean;
}

interface FleetShip {
  id: number;
  lat: number;
  lng: number;
  name: string;
  type: 'CARGO' | 'TANKER';
  cargoValue: number;
}

interface RingDatum {
  lat: number;
  lng: number;
  maxRadius: number;
  color: string;
  isFocused?: boolean;
}

interface LabelDatum {
  lat: number;
  lng: number;
  text: string;
  size: number;
  color: string;
  stormId: string;
}

/** Small deterministic PRNG so the simulated fleet is identical on every visit. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeFleet(count = 60): FleetShip[] {
  const rand = mulberry32(2024);
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    lat: rand() * 120 - 60,
    lng: rand() * 360 - 180,
    name: `Vessel-${100 + i}`,
    type: rand() > 0.5 ? 'CARGO' : 'TANKER',
    cargoValue: Math.floor(rand() * 50) + 10, // $10-60M
  }));
}

const FLEET = makeFleet();

const MARKER_ICONS: Record<string, { icon: string; size: number; className?: string }> = {
  PIRACY: { icon: '☠️', size: 24, className: 'animate-pulse' },
  BLOCKAGE: { icon: '🛑', size: 30, className: 'animate-bounce' },
  SHIP_QUEUE: { icon: '🚢', size: 16 },
  ICE_EDGE: { icon: '❄️', size: 14 },
  SHIP: { icon: '🚢', size: 20 },
  STORM: { icon: '🌪️', size: 24 },
  POLITICAL: { icon: '🏛️', size: 22 },
};

const ZONE_COLORS: Record<string, string> = {
  STORM: 'rgba(168,85,247,0.9)',
  PIRACY: 'rgba(239,68,68,0.9)',
  POLITICAL: 'rgba(234,179,8,0.9)',
  BLOCKAGE: 'rgba(249,115,22,0.9)',
};

const markerLat = (m: TacticalMarker) => m.position?.lat ?? m.lat ?? 0;
const markerLng = (m: TacticalMarker) => m.position?.lng ?? m.lng ?? 0;

export default function TacticalGlobe({
  activeScenario = null,
  activeStorms = [],
  onUpdateAnalysis,
  focusedStormId,
  onStormSelect,
  scenarioMarkers = [],
  onMarkerSelect,
  onGlobeClick,
  showFleet = true,
}: TacticalGlobeProps) {
  const globeEl = useRef<GlobeMethods | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastCameraTarget = useRef<{ lat: number; lng: number; id?: string } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  // Keep the latest selection callback for DOM markers created by the globe
  const onMarkerSelectRef = useRef(onMarkerSelect);
  useEffect(() => {
    onMarkerSelectRef.current = onMarkerSelect;
  }, [onMarkerSelect]);

  /* 1. Size to container */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /* 2. Camera director */
  useEffect(() => {
    const globe = globeEl.current;
    if (!globe) return;

    if (activeScenario) {
      if (lastCameraTarget.current?.id !== activeScenario.id) {
        globe.pointOfView({ lat: activeScenario.lat, lng: activeScenario.lng, altitude: 1.8 }, 1200);
        lastCameraTarget.current = { lat: activeScenario.lat, lng: activeScenario.lng, id: activeScenario.id };
      }
      return;
    }
    if (!activeStorms.length) return;

    const target =
      (focusedStormId && activeStorms.find((s) => s.id === focusedStormId)) ||
      [...activeStorms].sort((a, b) => b.wind - a.wind)[0];
    const prev = lastCameraTarget.current;
    const movedEnough =
      !prev || prev.id !== target.id || Math.abs(prev.lat - target.lat) > 0.5 || Math.abs(prev.lng - target.lng) > 0.5;
    if (movedEnough) {
      globe.pointOfView({ lat: target.lat, lng: target.lng, altitude: focusedStormId ? 1.2 : 1.6 }, 800);
      lastCameraTarget.current = { lat: target.lat, lng: target.lng, id: target.id };
    }
  }, [activeScenario, activeStorms, focusedStormId]);

  /* 3. Impact engine: which simulated ships are inside a threat radius */
  const { visualFleet, escapeRoutes, threatAnalysis } = useMemo(() => {
    const affectedShips: AffectedShip[] = [];
    const routes: { startLat: number; startLng: number; endLat: number; endLng: number }[] = [];
    const threateningStorms = new Set<string>();
    let affected = 0;
    let majorHurricaneThreat = false;
    let totalCargoValue = 0;

    const fleet = showFleet ? FLEET : [];
    const processed = [];
    for (const ship of fleet) {
      let source: { lat: number; lng: number; radius: number } | null = null;

      if (activeScenario && Math.hypot(ship.lat - activeScenario.lat, ship.lng - activeScenario.lng) < activeScenario.radius) {
        source = activeScenario;
      }
      if (!source) {
        for (const storm of activeStorms) {
          const d = Math.hypot(ship.lat - storm.lat, ship.lng - storm.lng);
          if (d < storm.radius) {
            source = storm;
            if (storm.wind >= 96) {
              majorHurricaneThreat = true;
              threateningStorms.add(storm.name);
            }
            affectedShips.push({
              ...ship,
              threatStorm: storm.name,
              stormCategory: storm.category,
              stormWind: storm.wind,
              distance: Math.round(d * 100) / 100,
            });
            totalCargoValue += ship.cargoValue;
            break;
          }
        }
      }

      if (source) {
        affected++;
        const angle = Math.atan2(ship.lng - source.lng, ship.lat - source.lat);
        const safeDist = source.radius * 1.5;
        routes.push({
          startLat: ship.lat,
          startLng: ship.lng,
          endLat: source.lat + Math.cos(angle) * safeDist,
          endLng: source.lng + Math.sin(angle) * safeDist,
        });
      }
      processed.push({
        ...ship,
        color: source ? '#ef4444' : '#ffffff',
        size: source ? 1.0 : 0.3,
        label: source ? `⚠️ REROUTING: ${ship.name}` : `${ship.name} (simulated ${ship.type.toLowerCase()})`,
      });
    }

    let severity: ImpactAnalysis['severity'] = 'LOW';
    if (affected > 5 || (affected > 0 && majorHurricaneThreat)) severity = 'CRITICAL';
    else if (affected > 0) severity = 'MODERATE';

    let sitrep: string;
    if (severity === 'CRITICAL') {
      sitrep = majorHurricaneThreat
        ? `CRITICAL DISRUPTION: ${affected} vessels in a major hurricane zone (${[...threateningStorms].join(', ')}). Fleet-wide diversion advised.`
        : `MAJOR DISRUPTION: ${affected} vessels at high risk. Coordinate fleet diversions.`;
    } else if (severity === 'MODERATE') {
      sitrep = `MODERATE DISRUPTION: ${affected} vessel${affected > 1 ? 's' : ''} requiring course correction.`;
    } else if (activeStorms.length) {
      sitrep = `ROUTINE MONITORING: ${activeStorms.length} active storm${activeStorms.length > 1 ? 's' : ''} tracked. All vessels clear.`;
    } else if (activeScenario) {
      sitrep = `SCENARIO ACTIVE: ${activeScenario.name}. No vessels inside the threat radius.`;
    } else {
      sitrep = 'ALL CLEAR: No active threats detected. Fleet operations normal.';
    }

    return {
      visualFleet: processed,
      escapeRoutes: routes,
      threatAnalysis: {
        count: affected,
        severity,
        sitrep,
        affectedShips,
        majorHurricaneThreat,
        threateningStorms: [...threateningStorms],
        totalCargoValue: Math.round(totalCargoValue),
      } satisfies ImpactAnalysis,
    };
  }, [activeScenario, activeStorms, showFleet]);

  const lastReported = useRef<string | null>(null);
  useEffect(() => {
    if (!onUpdateAnalysis) return;
    const key = `${threatAnalysis.count}|${threatAnalysis.severity}|${threatAnalysis.sitrep}`;
    if (key !== lastReported.current) {
      lastReported.current = key;
      onUpdateAnalysis(threatAnalysis);
    }
  }, [threatAnalysis, onUpdateAnalysis]);

  /* 4. Visual layers */
  const rings = useMemo<RingDatum[]>(() => {
    const out: RingDatum[] = [];
    if (activeScenario) out.push({ lat: activeScenario.lat, lng: activeScenario.lng, maxRadius: activeScenario.radius, color: '#ef4444' });
    for (const storm of activeStorms) {
      out.push({ lat: storm.lat, lng: storm.lng, maxRadius: storm.radius, color: storm.color, isFocused: focusedStormId === storm.id });
    }
    for (const m of scenarioMarkers) {
      if (m.radiusNm && ZONE_COLORS[m.type]) {
        out.push({ lat: markerLat(m), lng: markerLng(m), maxRadius: nmToDegrees(m.radiusNm), color: ZONE_COLORS[m.type], isFocused: m.isSelected });
      }
    }
    return out;
  }, [activeScenario, activeStorms, focusedStormId, scenarioMarkers]);

  const labels = useMemo<LabelDatum[]>(
    () =>
      activeStorms.map((storm) => ({
        lat: storm.lat,
        lng: storm.lng,
        text: `${storm.name} (${storm.wind}kt)`,
        size: focusedStormId === storm.id ? 2.2 : 1.5,
        color: focusedStormId && storm.id !== focusedStormId ? 'rgba(255,255,255,0.35)' : 'white',
        stormId: storm.id,
      })),
    [activeStorms, focusedStormId],
  );

  const stormPaths = useMemo(
    () =>
      activeStorms.map((storm) => ({
        coords: storm.fullTrack,
        color: focusedStormId === storm.id ? 'rgba(255,0,0,0.7)' : 'rgba(255,255,255,0.15)',
      })),
    [activeStorms, focusedStormId],
  );

  const buildMarker = (d: object): HTMLElement => {
    const m = d as TacticalMarker;
    const style = MARKER_ICONS[m.type] ?? { icon: '📍', size: 18 };
    // The globe positions the outer element via its transform, so style the inner span
    const el = document.createElement('div');
    const icon = document.createElement('span');
    icon.textContent = style.icon;
    icon.style.display = 'inline-block';
    icon.style.fontSize = `${style.size}px`;
    if (style.className) icon.className = style.className;
    if (m.isSelected) {
      icon.style.filter = 'drop-shadow(0 0 8px #3b82f6) drop-shadow(0 0 4px #3b82f6)';
      icon.style.transform = 'scale(1.3)';
    }
    el.appendChild(icon);
    el.title = m.label || m.name || '';
    el.style.pointerEvents = 'auto';
    el.style.cursor = 'pointer';
    el.onclick = (e) => {
      e.stopPropagation();
      onMarkerSelectRef.current?.(m.id);
    };
    return el;
  };

  const highThreat = Boolean(activeScenario || activeStorms.length);

  return (
    <div ref={containerRef} className="w-full h-full">
      {size.width > 0 && (
        <Globe
          ref={globeEl}
          width={size.width}
          height={size.height}
          globeImageUrl={GLOBE_TEXTURES.earth}
          bumpImageUrl={GLOBE_TEXTURES.bump}
          backgroundColor="rgba(0,0,0,0)"
          atmosphereColor={highThreat ? '#ef4444' : '#3a228a'}
          atmosphereAltitude={highThreat ? 0.25 : 0.12}
          pointsData={visualFleet}
          pointColor="color"
          pointRadius="size"
          pointAltitude={0.01}
          pointLabel="label"
          ringsData={rings}
          ringColor={(d: object) => ((d as RingDatum).isFocused ? '#ffffff' : (d as RingDatum).color)}
          ringMaxRadius="maxRadius"
          ringPropagationSpeed={2}
          ringRepeatPeriod={1000}
          labelsData={labels}
          labelText="text"
          labelSize="size"
          labelColor="color"
          onLabelClick={(d: object) => onStormSelect?.((d as LabelDatum).stormId)}
          arcsData={escapeRoutes}
          arcColor={() => '#fbbf24'}
          arcDashLength={0.4}
          arcDashGap={0.2}
          arcDashAnimateTime={1000}
          arcAltitude={0.1}
          pathsData={stormPaths}
          pathPoints="coords"
          pathPointLat="lat"
          pathPointLng="lng"
          pathColor="color"
          pathDashLength={0.05}
          pathDashGap={0.02}
          htmlElementsData={scenarioMarkers}
          htmlLat={(d: object) => markerLat(d as TacticalMarker)}
          htmlLng={(d: object) => markerLng(d as TacticalMarker)}
          htmlElement={buildMarker}
          onGlobeClick={(coords) => onGlobeClick?.(coords)}
        />
      )}
    </div>
  );
}
