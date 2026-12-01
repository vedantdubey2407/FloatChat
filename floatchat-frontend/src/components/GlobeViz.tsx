'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Globe, { type GlobeMethods } from 'react-globe.gl';
import * as THREE from 'three';
import ReactMarkdown from 'react-markdown';

import ChatConsole from './ChatConsole';
import CaptainsDashboard, { type DashboardTab } from './CaptainsDashboard';
import { apiGet, apiPost, errorMessage } from '@/lib/api';
import { GLOBE_TEXTURES, formatCoord, greatCirclePoint, type LatLng } from '@/lib/geo';
import { loadWaterMask } from '@/lib/landMask';
import type {
  CameraState,
  FlyToCommand,
  LayerType,
  Mission,
  OceanDataRow,
  OceanPoint,
  RouteData,
  RouteDecision,
} from '@/types/naval';

const LAYERS: { id: LayerType; icon: string; active: string; legend: string }[] = [
  { id: 'TEMP', icon: '🌡️', active: 'bg-red-600 border-red-400', legend: 'Sea-surface temp: blue < 20°C · amber 20–29°C · red > 29°C' },
  { id: 'PSU', icon: '🧂', active: 'bg-orange-500 border-orange-400', legend: 'Salinity: white ≤ 35 PSU · orange > 35 PSU (simulated)' },
  { id: 'DOXY', icon: '🧬', active: 'bg-emerald-500 border-emerald-400', legend: 'Oxygen: grey ≤ 200 · green > 200 µmol/kg (simulated)' },
  { id: 'WAVES', icon: '🌊', active: 'bg-blue-500 border-blue-400', legend: 'Wave height: dark < 1 m · blue 1–2 m · white > 2 m' },
];

interface Ring {
  lat: number;
  lng: number;
  color: string;
}

type PlannerStatus = { kind: 'idle' } | { kind: 'calculating' } | { kind: 'error'; message: string };

function pointColor(p: OceanPoint, layer: LayerType): string {
  switch (layer) {
    case 'WAVES':
      return p.wave_height > 2 ? '#ffffff' : p.wave_height > 1 ? '#60a5fa' : '#1e3a8a';
    case 'TEMP':
      return p.temp > 29 ? '#ef4444' : p.temp > 20 ? '#fbbf24' : '#60a5fa';
    case 'PSU':
      return p.psu == null ? '#475569' : p.psu > 35 ? '#f97316' : '#f1f5f9';
    case 'DOXY':
      return p.doxy == null ? '#475569' : p.doxy > 200 ? '#10b981' : '#6b7280';
  }
}

function buildShip(): THREE.Object3D {
  const group = new THREE.Group();
  const hullGeometry = new THREE.ConeGeometry(0.5, 1.5, 8);
  hullGeometry.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(hullGeometry, new THREE.MeshLambertMaterial({ color: '#fbbf24' })));
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
  cabin.position.set(0, 0, -0.4);
  group.add(cabin);
  return group;
}

export default function GlobeViz() {
  const globeEl = useRef<GlobeMethods | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  /* ---------------- data layer ---------------- */
  const [floats, setFloats] = useState<OceanPoint[]>([]);
  const [dataError, setDataError] = useState<string | null>(null);
  const [layer, setLayer] = useState<LayerType>('TEMP');

  /* ---------------- sentinel ---------------- */
  const [selectedPoint, setSelectedPoint] = useState<OceanPoint | null>(null);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  /* ---------------- route planner ---------------- */
  const [plannerMode, setPlannerMode] = useState(false);
  const [routePoints, setRoutePoints] = useState<LatLng[]>([]);
  const [routeData, setRouteData] = useState<RouteData | null>(null);
  const [plannerStatus, setPlannerStatus] = useState<PlannerStatus>({ kind: 'idle' });
  const [activeTab, setActiveTab] = useState<DashboardTab>('SUMMARY');
  const [explaining, setExplaining] = useState(false);
  const [mission, setMission] = useState<Mission | null>(null);
  const [shipPosition, setShipPosition] = useState<LatLng | null>(null);

  /* ---------------- sizing ---------------- */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.round(width), height: Math.round(height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /* ---------------- load ocean data ---------------- */
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([apiGet<{ data: OceanDataRow[] }>('/ocean-data', { signal: controller.signal }), loadWaterMask()])
      .then(([{ data }, isWater]) =>
        setFloats(
          data
            // Live stations are real ocean points; drop simulated floats that landed on a continent
            .filter((f) => f.SOURCE === 'live' || isWater(f.LATITUDE, f.LONGITUDE))
            .map((f) => ({
              lat: f.LATITUDE,
              lng: f.LONGITUDE,
              temp: f.TEMP,
              psu: f.PSU,
              doxy: f.DOXY,
              wave_height: f.WAVE_HEIGHT ?? 0,
              source: f.SOURCE,
            })),
        ),
      )
      .catch((err) => {
        if (!controller.signal.aborted) setDataError(errorMessage(err));
      });
    return () => controller.abort();
  }, []);

  const liveCount = useMemo(() => floats.filter((f) => f.source === 'live').length, [floats]);

  /* ---------------- ship animation along the great circle ---------------- */
  useEffect(() => {
    if (routePoints.length !== 2 || !routeData) return;
    const [start, end] = routePoints;
    let t = 0;
    const timer = setInterval(() => {
      t = (t + 0.004) % 1;
      setShipPosition(greatCirclePoint(start, end, t));
    }, 60);
    return () => {
      clearInterval(timer);
      setShipPosition(null);
    };
  }, [routePoints, routeData]);

  /* ---------------- scene setup ---------------- */
  const handleGlobeReady = useCallback(() => {
    const globe = globeEl.current;
    if (!globe) return;
    const scene = globe.scene();
    scene.add(new THREE.AmbientLight(0x444444));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(1, 1, 1);
    scene.add(sun);
    globe.pointOfView({ lat: 15, lng: 70, altitude: 2.2 }, 0);
  }, []);

  const getCamera = useCallback((): CameraState => {
    const pov = globeEl.current?.pointOfView();
    return pov ? { lat: pov.lat, lng: pov.lng, zoom: pov.altitude } : { lat: 0, lng: 0, zoom: 2.2 };
  }, []);

  const handleCommand = useCallback((cmd: FlyToCommand) => {
    globeEl.current?.pointOfView({ lat: cmd.lat, lng: cmd.lng, altitude: cmd.zoom || 1.5 }, 2500);
  }, []);

  /* ---------------- sentinel ---------------- */
  const runSentinel = async () => {
    if (!selectedPoint) return;
    setAnalyzing(true);
    try {
      const { alert } = await apiPost<{ alert: string }>('/sentinel', {
        context: JSON.stringify({
          temperature_c: selectedPoint.temp,
          salinity_psu: selectedPoint.psu,
          oxygen_umol_kg: selectedPoint.doxy,
          wave_height_m: selectedPoint.wave_height,
          position: formatCoord(selectedPoint.lat, selectedPoint.lng),
          data_source: selectedPoint.source,
        }),
      });
      setAnalysis(alert);
    } catch (err) {
      setAnalysis(`⚠️ ${errorMessage(err)}`);
    } finally {
      setAnalyzing(false);
    }
  };

  /* ---------------- route planning ---------------- */
  const resetRoute = useCallback(() => {
    setRoutePoints([]);
    setRouteData(null);
    setPlannerStatus({ kind: 'idle' });
    setExplaining(false);
  }, []);

  const togglePlanner = useCallback(() => {
    setPlannerMode((on) => !on);
    setSelectedPoint(null);
    resetRoute();
  }, [resetRoute]);

  const planRoute = async (start: LatLng, end: LatLng) => {
    setPlannerStatus({ kind: 'calculating' });
    setActiveTab('SUMMARY');
    try {
      const data = await apiPost<RouteData>('/plan-route', {
        start_lat: start.lat,
        start_lng: start.lng,
        end_lat: end.lat,
        end_lng: end.lng,
      });
      setRouteData(data);
      setPlannerStatus({ kind: 'idle' });
      setMission({
        origin: { ...start, name: data.basic_info.origin.name },
        destination: { ...end, name: data.basic_info.destination.name },
        summary: data.captain_summary,
      });

      if (data.alternate_routes?.length) {
        setExplaining(true);
        apiPost<RouteDecision>('/explain-decision', {
          chosen_route: data.basic_info,
          alternate_routes: data.alternate_routes,
          vessel_speed: data.basic_info.speed_knots,
        })
          .then((decision) => setRouteData((prev) => (prev ? { ...prev, decision_analysis: decision } : prev)))
          .catch(() => undefined)
          .finally(() => setExplaining(false));
      }
    } catch (err) {
      setPlannerStatus({ kind: 'error', message: errorMessage(err) });
    }
  };

  const handleMapClick = (coords: LatLng) => {
    if (!plannerMode || plannerStatus.kind === 'calculating') return;
    if (routePoints.length >= 2) {
      // Third click starts a new route
      setRouteData(null);
      setRoutePoints([coords]);
      setPlannerStatus({ kind: 'idle' });
      return;
    }
    const next = [...routePoints, coords];
    setRoutePoints(next);
    if (next.length === 2) planRoute(next[0], next[1]);
  };

  /* ---------------- visual layers ---------------- */
  const rings: Ring[] = useMemo(() => {
    if (layer === 'TEMP') return floats.filter((p) => p.temp > 29.5).map((p) => ({ lat: p.lat, lng: p.lng, color: '255,0,0' }));
    if (layer === 'WAVES')
      return floats.filter((p) => p.wave_height > 2.5).map((p) => ({ lat: p.lat, lng: p.lng, color: '200,200,255' }));
    return [];
  }, [floats, layer]);

  const routeMarkers = routePoints.map((p, i) => ({ ...p, label: i === 0 ? 'Origin' : 'Destination' }));
  const activeLayer = LAYERS.find((l) => l.id === layer)!;

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-[100dvh] bg-black overflow-hidden ${plannerMode ? 'cursor-crosshair' : ''}`}
    >
      {size.width > 0 && (
        <Globe
          ref={globeEl}
          width={size.width}
          height={size.height}
          globeImageUrl={GLOBE_TEXTURES.earth}
          bumpImageUrl={GLOBE_TEXTURES.bump}
          backgroundImageUrl={GLOBE_TEXTURES.sky}
          atmosphereColor="#3a228a"
          onGlobeReady={handleGlobeReady}
          pointsData={floats}
          pointColor={(d: object) => pointColor(d as OceanPoint, layer)}
          pointAltitude={(d: object) => (layer === 'WAVES' ? Math.max(0.02, (d as OceanPoint).wave_height * 0.08) : 0.02)}
          pointRadius={(d: object) => ((d as OceanPoint).source === 'live' ? 0.7 : 0.4)}
          pointLabel={(d: object) => {
            const p = d as OceanPoint;
            return `${p.source === 'live' ? 'LIVE' : 'SIMULATED'} · ${p.temp}°C · ${p.wave_height} m waves`;
          }}
          onPointClick={(d: object) => {
            const p = d as OceanPoint;
            if (plannerMode) handleMapClick({ lat: p.lat, lng: p.lng });
            else {
              setSelectedPoint(p);
              setAnalysis(null);
            }
          }}
          onGlobeClick={(coords) => handleMapClick(coords)}
          ringsData={rings}
          ringColor={(d: object) => (t: number) => `rgba(${(d as Ring).color},${1 - t})`}
          ringMaxRadius={4}
          ringPropagationSpeed={2}
          ringRepeatPeriod={900}
          labelsData={routeMarkers}
          labelText="label"
          labelColor={() => '#fde68a'}
          labelSize={1.2}
          labelDotRadius={0.5}
          arcsData={
            routePoints.length === 2
              ? [{ startLat: routePoints[0].lat, startLng: routePoints[0].lng, endLat: routePoints[1].lat, endLng: routePoints[1].lng }]
              : []
          }
          arcColor={() => '#22c55e'}
          arcDashLength={0.4}
          arcDashGap={0.2}
          arcDashAnimateTime={1500}
          arcStroke={0.6}
          objectsData={shipPosition ? [shipPosition] : []}
          objectAltitude={0.02}
          objectThreeObject={buildShip}
        />
      )}

      <ChatConsole
        onCommand={handleCommand}
        getCamera={getCamera}
        mission={mission}
        plannerMode={plannerMode}
        onTogglePlanner={togglePlanner}
      />

      {/* Layer switcher + legend */}
      <div className="absolute bottom-4 left-4 right-4 sm:right-auto z-30 flex flex-col gap-2">
        <span className="text-gray-400 text-[10px] tracking-widest uppercase font-bold">Data layers</span>
        <div className="flex flex-wrap bg-gray-900/90 backdrop-blur-md rounded-lg p-1 border border-white/20 shadow-2xl w-fit">
          {LAYERS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setLayer(l.id)}
              aria-pressed={layer === l.id}
              className={`px-3 py-2 rounded text-xs font-bold border transition-colors ${
                layer === l.id ? `${l.active} text-white` : 'border-transparent text-gray-400 hover:text-white'
              }`}
            >
              <span aria-hidden>{l.icon}</span> {l.id}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-gray-400 bg-black/60 rounded px-2 py-1 w-fit max-w-full">
          {activeLayer.legend}
          <br />
          {dataError
            ? `⚠️ ${dataError}`
            : floats.length
              ? `${liveCount} live Open-Meteo stations (large dots) + ${floats.length - liveCount} simulated floats`
              : 'Loading ocean data…'}
        </p>
      </div>

      {/* Planner hint */}
      {plannerMode && !routeData && plannerStatus.kind === 'idle' && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 px-4 py-2 bg-yellow-500/90 text-black text-xs font-bold rounded-full shadow-lg">
          {routePoints.length === 0 ? 'Click the globe to set the ORIGIN' : 'Now click the DESTINATION'}
        </div>
      )}

      {/* Sentinel panel */}
      {selectedPoint && !plannerMode && (
        <div className="absolute top-20 left-4 z-20 p-5 bg-black/85 backdrop-blur-md border border-blue-500/50 rounded-2xl text-white shadow-2xl w-[min(22rem,calc(100vw-2rem))] animate-fade-in">
          <div className="flex justify-between items-start mb-3">
            <div>
              <h3 className="text-lg font-bold text-blue-400">Ocean Observation</h3>
              <p className="text-[11px] text-gray-400 font-mono">{formatCoord(selectedPoint.lat, selectedPoint.lng)}</p>
            </div>
            <button type="button" onClick={() => setSelectedPoint(null)} className="text-gray-400 hover:text-white" aria-label="Close">
              ✕
            </button>
          </div>
          <span
            className={`inline-block mb-3 text-[10px] font-bold px-2 py-0.5 rounded ${
              selectedPoint.source === 'live' ? 'bg-emerald-600/30 text-emerald-300' : 'bg-slate-600/40 text-slate-300'
            }`}
          >
            {selectedPoint.source === 'live' ? 'LIVE · OPEN-METEO' : 'SIMULATED FLOAT'}
          </span>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <Stat label="Temperature" value={`${selectedPoint.temp}°C`} />
            <Stat label="Waves" value={`${selectedPoint.wave_height} m`} />
            <Stat label="Salinity" value={selectedPoint.psu != null ? `${selectedPoint.psu} PSU` : 'n/a'} />
            <Stat label="Oxygen" value={selectedPoint.doxy != null ? `${selectedPoint.doxy} µmol/kg` : 'n/a'} />
          </dl>
          {analysis && (
            <div className="mt-3 p-3 bg-blue-900/30 rounded text-xs prose prose-invert prose-xs max-w-none">
              <ReactMarkdown>{analysis}</ReactMarkdown>
            </div>
          )}
          <button
            type="button"
            onClick={runSentinel}
            disabled={analyzing}
            className="w-full mt-4 py-2 bg-blue-600 rounded font-bold hover:bg-blue-500 disabled:opacity-60"
          >
            {analyzing ? 'Scanning…' : 'Run Sentinel AI scan'}
          </button>
        </div>
      )}

      {plannerStatus.kind === 'calculating' && (
        <div className="absolute bottom-28 left-1/2 -translate-x-1/2 z-30 px-6 py-4 bg-black/85 rounded-xl text-yellow-200 animate-pulse border border-yellow-500 text-sm font-bold whitespace-nowrap">
          📍 CALCULATING ROUTE & LIVE SEA STATE…
        </div>
      )}

      {plannerStatus.kind === 'error' && (
        <div className="absolute bottom-28 left-1/2 -translate-x-1/2 z-30 px-5 py-3 bg-red-950/90 rounded-xl text-red-200 border border-red-500 text-sm w-[min(28rem,calc(100vw-2rem))]">
          <p className="font-bold mb-1">Route planning failed</p>
          <p className="text-xs">{plannerStatus.message}</p>
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              className="px-3 py-1 bg-red-600 rounded text-xs font-bold"
              onClick={() => routePoints.length === 2 && planRoute(routePoints[0], routePoints[1])}
            >
              Retry
            </button>
            <button type="button" className="px-3 py-1 bg-gray-700 rounded text-xs" onClick={resetRoute}>
              Pick new points
            </button>
          </div>
        </div>
      )}

      {routeData && (
        <CaptainsDashboard
          routeData={routeData}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          explaining={explaining}
          onClose={resetRoute}
        />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white/5 rounded-lg p-2">
      <dt className="text-[10px] text-gray-400 uppercase">{label}</dt>
      <dd className="font-bold">{value}</dd>
    </div>
  );
}
