export interface AuthenticatedUser {
  id: number;
  sessionId: string;
  username: string;
  name: string;
}

export interface RequestWithContext {
  requestId?: string;
  user?: AuthenticatedUser;
  cookies?: Record<string, string | undefined>;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  method: string;
  originalUrl?: string;
  url?: string;
  get?(name: string): string | undefined;
  header?(name: string): string | undefined;
}
