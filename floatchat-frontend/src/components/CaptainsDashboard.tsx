'use client';

import ReactMarkdown from 'react-markdown';
import type { RouteData } from '@/types/naval';

export type DashboardTab = 'SUMMARY' | 'RISKS' | 'WEATHER' | 'DECISION';
const TABS: DashboardTab[] = ['SUMMARY', 'RISKS', 'WEATHER', 'DECISION'];

interface CaptainsDashboardProps {
  routeData: RouteData;
  activeTab: DashboardTab;
  setActiveTab: (tab: DashboardTab) => void;
  explaining: boolean;
  onClose: () => void;
}

const RISK_BADGE = {
  DANGER: 'bg-red-600 text-white',
  SAFE: 'bg-green-600 text-black',
  CAUTION: 'bg-yellow-500 text-black',
} as const;

export default function CaptainsDashboard({ routeData, activeTab, setActiveTab, explaining, onClose }: CaptainsDashboardProps) {
  const info = routeData.basic_info;
  const decision = routeData.decision_analysis?.explain_route_decision;
  const rejected = decision?.rejected_routes?.length ? decision.rejected_routes : routeData.alternate_routes ?? [];

  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 w-[min(600px,calc(100vw-2rem))] bg-gray-900/95 backdrop-blur-xl border border-blue-500/50 rounded-xl overflow-hidden shadow-2xl animate-fade-in">
      <div className="flex justify-between items-start gap-3 p-4 border-b border-gray-700 bg-black/40">
        <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h3 className="text-lg font-bold text-blue-100 truncate">{info.primary_route_name}</h3>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black tracking-wider ${RISK_BADGE[info.risk_level] ?? RISK_BADGE.CAUTION}`}>
              {info.risk_level}
            </span>
          </div>
          <p className="text-xs text-gray-400 mt-1 truncate">
            {info.origin.name} → {info.destination.name}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close route report" className="text-gray-400 hover:text-white">
          ✕
        </button>
      </div>

      <div className="flex border-b border-gray-700" role="tablist">
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => setActiveTab(tab)}
            className={`flex-1 py-2 text-xs font-bold transition-colors ${
              activeTab === tab ? 'bg-blue-600 text-white' : 'text-gray-400 hover:bg-gray-800'
            }`}
          >
            {tab === 'DECISION' ? '⚡ DECISION' : tab}
          </button>
        ))}
      </div>

      <div className="p-4 min-h-[180px] max-h-[40vh] overflow-y-auto custom-scrollbar">
        {activeTab === 'SUMMARY' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <Metric label="Sea route" value={info.distance_nm.toLocaleString()} unit="nm" />
              <Metric label={`ETA @ ${info.speed_knots} kn`} value={String(info.estimated_time_days)} unit="days" />
              <Metric
                label="Fuel est."
                value={routeData.good_to_have?.fuel_estimation?.estimated_fuel_tons?.toLocaleString() ?? 'n/a'}
                unit="t"
                accent
              />
            </div>
            {info.great_circle_nm != null && (
              <p className="text-[11px] text-gray-500">
                Straight-line (great-circle) distance: {info.great_circle_nm.toLocaleString()} nm. Sea-route distance and
                fuel are AI/rule estimates.
              </p>
            )}
            <div className="p-3 bg-blue-900/20 border border-blue-500/20 rounded text-sm text-gray-300">
              <strong className="text-blue-400 block mb-1">Captain&apos;s Summary</strong>
              <ReactMarkdown>{routeData.captain_summary || 'No summary available.'}</ReactMarkdown>
            </div>
          </div>
        )}

        {activeTab === 'RISKS' && (
          <div className="space-y-2">
            {routeData.risk_breakdown?.length ? (
              routeData.risk_breakdown.map((risk, i) => (
                <div key={i} className="flex items-start gap-3 p-2 rounded bg-gray-800/40 border border-gray-700">
                  <div
                    className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                      risk.severity === 'HIGH' ? 'bg-red-500' : risk.severity === 'MEDIUM' ? 'bg-yellow-500' : 'bg-green-500'
                    }`}
                  />
                  <div>
                    <div className="text-xs font-bold text-gray-400 uppercase">
                      {risk.type} <span className="opacity-50">({risk.severity})</span>
                    </div>
                    <div className="text-sm text-gray-200">{risk.description}</div>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-center py-6 text-gray-500">No specific risks identified.</p>
            )}
          </div>
        )}

        {activeTab === 'WEATHER' &&
          (routeData.weather_summary ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-gray-800 rounded border border-gray-600">
                  <div className="text-xs text-gray-400">Wave height (live)</div>
                  <div className="text-lg font-bold text-blue-300">{routeData.weather_summary.avg_wave_height_m} m</div>
                </div>
                <div className="p-3 bg-gray-800 rounded border border-gray-600">
                  <div className="text-xs text-gray-400">Wind speed (live)</div>
                  <div className="text-lg font-bold text-blue-300">{routeData.weather_summary.avg_wind_speed_knots} kn</div>
                </div>
              </div>
              {routeData.weather_summary.weather_notes && (
                <div className="p-3 bg-gray-800/50 rounded border border-gray-700 text-sm">
                  <strong className="block text-gray-400 text-xs uppercase mb-1">Weather notes</strong>
                  <p className="text-gray-300">{routeData.weather_summary.weather_notes}</p>
                </div>
              )}
              <p className="text-[11px] text-gray-500">
                Sampled at origin, midpoint and destination. Source: {routeData.weather_summary.data_source ?? 'Open-Meteo'}.
              </p>
            </div>
          ) : (
            <p className="text-center py-6 text-gray-500">No weather data.</p>
          ))}

        {activeTab === 'DECISION' && (
          <div className="space-y-4">
            {explaining ? (
              <div className="text-center py-6 text-yellow-200 animate-pulse">⚡ Analysing strategic alternatives…</div>
            ) : decision ? (
              <>
                <div className="p-3 bg-green-900/20 border border-green-500/30 rounded">
                  <div className="text-[10px] text-green-400 uppercase font-bold mb-1">Why this route?</div>
                  <div className="text-sm text-gray-200">{decision.chosen_route_reason}</div>
                </div>
                <div className="p-3 bg-yellow-900/20 border border-yellow-500/30 rounded">
                  <div className="text-[10px] text-yellow-400 uppercase font-bold mb-1">Strategic trade-off</div>
                  <div className="text-sm text-gray-200">{decision.trade_off_summary}</div>
                </div>
              </>
            ) : null}
            {!explaining && rejected.length > 0 && (
              <div>
                <div className="text-[10px] text-gray-400 uppercase font-bold mb-2">Rejected alternatives</div>
                <ul className="space-y-2">
                  {rejected.map((r, i) => (
                    <li key={i} className="p-2 rounded bg-gray-800/40 border border-gray-700 text-sm">
                      <span className="font-bold text-gray-200">{r.route_name}</span>
                      <span className="text-gray-400">: {r.rejection_reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!explaining && !decision && rejected.length === 0 && (
              <div className="text-center py-6 text-gray-500">No alternative routes were considered.</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value, unit, accent = false }: { label: string; value: string; unit: string; accent?: boolean }) {
  return (
    <div className="bg-gray-800/50 p-2 rounded text-center border border-gray-700">
      <div className="text-[10px] text-gray-500 uppercase">{label}</div>
      <div className={`text-xl font-mono ${accent ? 'text-blue-400' : 'text-white'}`}>
        {value} <span className="text-xs">{unit}</span>
      </div>
    </div>
  );
}
