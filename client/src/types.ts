export type Role = 'admin' | 'staff' | 'passenger';

export const ROLES: Role[] = ['admin', 'staff', 'passenger'];

/** Row shape returned by /api/auth/users (admin only). */
export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  isActive: boolean;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  isActive?: boolean;
}

export type TransportMode = 'bus' | 'metro' | 'tram' | 'ferry';
export type FeedbackStatus = 'open' | 'acknowledged' | 'resolved';
export type FeedbackCategory = 'punctuality' | 'cleanliness' | 'safety' | 'staff' | 'information' | 'comfort';

export const MODES: TransportMode[] = ['bus', 'metro', 'tram', 'ferry'];
export const STATUSES: FeedbackStatus[] = ['open', 'acknowledged', 'resolved'];
export const CATEGORIES: FeedbackCategory[] = [
  'punctuality',
  'cleanliness',
  'safety',
  'staff',
  'information',
  'comfort'
];
export const RATINGS = [1, 2, 3, 4, 5];

/** Mirror of the server rule: rate from departure until 14 days after. */
export const FEEDBACK_WINDOW_DAYS = 14;

export const MODE_LABELS: Record<TransportMode, string> = {
  bus: 'Bus',
  metro: 'Metro',
  tram: 'Tram',
  ferry: 'Ferry'
};

export const STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: 'Open',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved'
};

export const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  punctuality: 'Punctuality',
  cleanliness: 'Cleanliness',
  safety: 'Safety',
  staff: 'Staff conduct',
  information: 'Information',
  comfort: 'Comfort'
};

/** Mirror of the server-side lifecycle (the server still validates every move). */
export const ALLOWED_TRANSITIONS: Record<FeedbackStatus, FeedbackStatus[]> = {
  open: ['acknowledged', 'resolved'],
  acknowledged: ['open', 'resolved'],
  resolved: ['acknowledged']
};

export interface Route {
  id: string;
  code: string;
  name: string;
  mode: TransportMode;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  trip_count: number;
  departed_trip_count: number;
  avg_rating: number;
  feedback_count: number;
}

export interface Trip {
  id: string;
  route_id: string;
  departs_at: string;
  created_at: string;
  route_code: string;
  route_name: string;
  route_mode: TransportMode;
  feedback_count: number;
  avg_rating: number;
  /** The caller's own rating on this trip, if any (server-computed). */
  my_rating: number | null;
}

export interface Feedback {
  id: string;
  trip_id: string;
  passenger_id: string;
  rating: number;
  category: FeedbackCategory;
  comment: string;
  status: FeedbackStatus;
  response: string;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
  departs_at: string;
  route_id: string;
  route_code: string;
  route_name: string;
  route_mode: TransportMode;
  passenger_name: string;
  responder_name: string | null;
}

export interface FeedbackEvent {
  id: string;
  feedback_id: string;
  actor_id: string | null;
  type: 'created' | 'status_changed' | 'responded';
  from_value: string | null;
  to_value: string | null;
  created_at: string;
  actor_name: string | null;
}

export interface RecentItem {
  id: string;
  rating: number;
  category: FeedbackCategory;
  status: FeedbackStatus;
  comment: string;
  created_at: string;
  route_code: string;
  route_name: string;
  departs_at: string;
  passenger_name: string;
}

export interface RoutePerformance {
  id: string;
  code: string;
  name: string;
  mode: TransportMode;
  feedback_count: number;
  avg_rating: number;
  open_count: number;
}

export interface Dashboard {
  scope: 'all' | 'mine';
  counts: {
    total: number;
    open: number;
    acknowledged: number;
    resolved: number;
  };
  avg_rating: number | null;
  rating: Record<string, number>;
  category: Record<string, number>;
  recent: RecentItem[];
  /** Staff only — average rating per line with at least one entry. */
  routePerformance?: RoutePerformance[];
}
