'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Globe, { type GlobeMethods } from 'react-globe.gl';
import { GLOBE_TEXTURES, formatCoord } from '@/lib/geo';

export interface SpeciesMarker {
  lat: number;
  lng: number;
  label?: string;
  color?: string;
  type?: string;
  details?: {
    date?: string;
    dataset?: string;
    institution?: string;
    year?: number | null;
  };
}

interface SpeciesGlobeProps {
  markers: SpeciesMarker[];
  /** Called when the user clicks a sighting (used to choose the habitat-analysis location) */
  onSelect?: (marker: SpeciesMarker) => void;
}

function centroid(markers: SpeciesMarker[]) {
  // Average on the unit sphere so points either side of the antimeridian don't cancel out
  let x = 0, y = 0, z = 0;
  for (const m of markers) {
    const φ = (m.lat * Math.PI) / 180, λ = (m.lng * Math.PI) / 180;
    x += Math.cos(φ) * Math.cos(λ);
    y += Math.cos(φ) * Math.sin(λ);
    z += Math.sin(φ);
  }
  return {
    lat: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI,
    lng: (Math.atan2(y, x) * 180) / Math.PI,
  };
}

export default function SpeciesGlobe({ markers, onSelect }: SpeciesGlobeProps) {
  const globeEl = useRef<GlobeMethods | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [selected, setSelected] = useState<SpeciesMarker | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width: Math.round(width), height: Math.round(height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const center = useMemo(() => (markers.length ? centroid(markers) : null), [markers]);

  // Rotation controls
  useEffect(() => {
    const controls = ready ? globeEl.current?.controls() : undefined;
    if (!controls) return;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 0.5;
  }, [autoRotate, ready]);

  // Re-centre when the data changes
  useEffect(() => {
    if (ready && center) globeEl.current?.pointOfView({ ...center, altitude: 2.0 }, 1500);
  }, [center, ready]);

  const handleClick = useCallback(
    (d: object) => {
      const marker = d as SpeciesMarker;
      setSelected(marker);
      setAutoRotate(false);
      onSelect?.(marker);
      globeEl.current?.pointOfView({ lat: marker.lat, lng: marker.lng, altitude: 1.5 }, 1000);
    },
    [onSelect],
  );

  return (
    <div ref={containerRef} className="w-full h-full relative">
      <div className="absolute top-14 left-4 z-10 text-[10px] text-slate-400 font-mono pointer-events-none">
        {markers.length} SIGHTINGS{autoRotate ? ' · ROTATING' : ''}
      </div>

      {size.width > 0 && (
        <Globe
          ref={globeEl}
          width={size.width}
          height={size.height}
          backgroundColor="rgba(0,0,0,0)"
          globeImageUrl={GLOBE_TEXTURES.earth}
          bumpImageUrl={GLOBE_TEXTURES.bump}
          atmosphereColor="#3b82f6"
          atmosphereAltitude={0.15}
          pointsData={markers}
          pointColor={(d: object) => (d as SpeciesMarker).color ?? '#00ffcc'}
          pointRadius={0.45}
          pointAltitude={0.01}
          pointResolution={8}
          pointsMerge={false}
          pointLabel={(d: object) => {
            const m = d as SpeciesMarker;
            return `${formatCoord(m.lat, m.lng)}${m.details?.date ? ` · ${m.details.date.slice(0, 10)}` : ''}`;
          }}
          onPointClick={handleClick}
          onGlobeReady={() => setReady(true)}
        />
      )}

      <div className="absolute top-14 right-4 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setAutoRotate((r) => !r)}
          className="p-2 rounded-lg bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-white"
          aria-label={autoRotate ? 'Pause rotation' : 'Resume rotation'}
        >
          {autoRotate ? '⏸️' : '▶️'}
        </button>
        <button
          type="button"
          onClick={() => center && globeEl.current?.pointOfView({ ...center, altitude: 2.5 }, 1000)}
          className="p-2 rounded-lg bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-white"
          aria-label="Centre view"
        >
          🔄
        </button>
      </div>

      {selected && (
        <div className="absolute top-28 left-4 z-20 w-60 bg-slate-900/90 backdrop-blur border border-teal-500/30 rounded-xl p-3 shadow-2xl animate-fade-in">
          <div className="flex justify-between items-start mb-2">
            <h3 className="text-sm font-bold text-teal-300">Sighting</h3>
            <button type="button" onClick={() => setSelected(null)} className="text-slate-500 hover:text-white" aria-label="Close">
              ✕
            </button>
          </div>
          <dl className="space-y-1 text-xs text-slate-300">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Position</dt>
              <dd className="font-mono">{formatCoord(selected.lat, selected.lng)}</dd>
            </div>
            {selected.details?.date && (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Date</dt>
                <dd>{selected.details.date.slice(0, 10)}</dd>
              </div>
            )}
            {selected.details?.dataset && (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Dataset</dt>
                <dd className="text-teal-400 truncate" title={selected.details.dataset}>
                  {selected.details.dataset}
                </dd>
              </div>
            )}
          </dl>
          {onSelect && <p className="mt-2 text-[10px] text-slate-500">Habitat analysis will use this location.</p>}
        </div>
      )}
    </div>
  );
}
