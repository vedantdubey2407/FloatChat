export interface OceanPoint {
  lat: number;
  lng: number;
  temp: number;
  psu: number | null;
  doxy: number | null;
  wave_height: number;
  source: 'live' | 'simulated';
}

/** Raw row returned by GET /ocean-data */
export interface OceanDataRow {
  LATITUDE: number;
  LONGITUDE: number;
  TEMP: number;
  PSU: number | null;
  DOXY: number | null;
  WAVE_HEIGHT: number;
  WIND_WAVE: number;
  SOURCE: 'live' | 'simulated';
}

export type LayerType = 'TEMP' | 'PSU' | 'DOXY' | 'WAVES';

export type RiskLevel = 'SAFE' | 'CAUTION' | 'DANGER';

export interface RouteDecision {
  explain_route_decision: {
    chosen_route_reason: string;
    rejected_routes: Array<{ route_name: string; rejection_reason: string }>;
    trade_off_summary: string;
  };
}

export interface RouteData {
  basic_info: {
    origin: { name: string; coordinates: string };
    destination: { name: string; coordinates: string };
    primary_route_name: string;
    distance_nm: number;
    great_circle_nm?: number;
    estimated_time_days: number;
    speed_knots: number;
    risk_level: RiskLevel;
  };
  risk_breakdown?: Array<{
    type: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH';
    description: string;
  }>;
  weather_summary?: {
    avg_wave_height_m: string;
    avg_wind_speed_knots: string;
    weather_notes: string;
    data_source?: string;
  };
  good_to_have?: {
    fuel_estimation?: { estimated_fuel_tons: number };
  };
  alternate_routes?: Array<{ route_name: string; rejection_reason: string }>;
  captain_summary: string;
  decision_analysis?: RouteDecision;
}

export interface MissionPlace {
  lat: number;
  lng: number;
  name: string;
}

/** Active route, sent with every chat message so the AI knows the context. */
export interface Mission {
  origin: MissionPlace;
  destination: MissionPlace;
  summary: string;
}

export interface CameraState {
  lat: number;
  lng: number;
  zoom: number;
}

export interface FlyToCommand {
  type: 'fly_to';
  lat: number;
  lng: number;
  zoom: number;
}

export interface ChatMessage {
  role: 'user' | 'ai';
  text: string;
}

export interface ChatResponse {
  reply: string;
  command: FlyToCommand | null;
}
