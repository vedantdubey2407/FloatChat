export type EntityType = 'SHIP' | 'ROUTE' | 'STORM' | 'PIRACY' | 'ICE' | 'BLOCKAGE' | 'POLITICAL';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface MaritimeEntity {
  id: string;
  type: EntityType;
  name: string;
  isActive: boolean;
  position: GeoPoint;
  radiusNm: number;
  severity: 'LOW' | 'MODERATE' | 'CRITICAL';
  attributes: {
    windSpeed?: number;
    cargoValue?: number;
    flagState?: string;
    sanctionedBy?: string[];
    [key: string]: unknown;
  };
}

export interface InteractionEvent {
  id: string;
  entityA: string;
  entityB: string;
  type: 'COLLISION' | 'ZONE_ENTRY' | 'SANCTION_VIOLATION' | 'NEAR_MISS';
  severityScore: number;
  description: string;
  timestamp: number;
}
