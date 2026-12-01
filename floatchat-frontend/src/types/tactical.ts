/** Shared shapes for the War Room / Situation Room tactical globe. */

export interface Scenario {
  id: 'hurricane' | 'pirates' | 'suez' | 'arctic';
  name: string;
  icon: string;
  lat: number;
  lng: number;
  /** Radius of the affected area, in degrees of arc */
  radius: number;
}

export interface TrackPoint {
  time: string;
  lat: number;
  lng: number;
  wind: number;
  status: string;
}

export interface ActiveStorm {
  id: string;
  name: string;
  year: number;
  lat: number;
  lng: number;
  wind: number;
  category: string;
  /** Threat radius, in degrees of arc */
  radius: number;
  color: string;
  fullTrack: TrackPoint[];
}

export type MarkerType =
  | 'PIRACY'
  | 'BLOCKAGE'
  | 'SHIP_QUEUE'
  | 'ICE_EDGE'
  | 'SHIP'
  | 'STORM'
  | 'POLITICAL'
  | 'ROUTE'
  | 'ICE';

/** Anything drawn as an HTML marker on the tactical globe. */
export interface TacticalMarker {
  id: string;
  type: MarkerType;
  lat?: number;
  lng?: number;
  position?: { lat: number; lng: number };
  label?: string;
  name?: string;
  severity?: string;
  radiusNm?: number;
  isSelected?: boolean;
}

export interface AffectedShip {
  id: number;
  name: string;
  lat: number;
  lng: number;
  cargoValue: number;
  threatStorm: string;
  stormCategory: string;
  stormWind: number;
  distance: number;
}

export interface ImpactAnalysis {
  count: number;
  severity: 'LOW' | 'MODERATE' | 'CRITICAL';
  sitrep: string;
  affectedShips?: AffectedShip[];
  majorHurricaneThreat?: boolean;
  threateningStorms?: string[];
  totalCargoValue?: number;
}
