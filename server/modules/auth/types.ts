export type Role = 'admin' | 'staff' | 'passenger';

export interface SafeUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
}
