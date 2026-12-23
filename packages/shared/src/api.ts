export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface ServiceHealth {
  status: 'ok' | 'degraded' | 'disconnected';
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  services: {
    database: {
      status: 'connected' | 'connecting' | 'disconnected';
      driver: 'mongodb';
    };
    redis: {
      status: 'configured' | 'disconnected';
    };
    bridge: {
      status: 'pending_phase_2' | 'connected' | 'disconnected';
    };
  };
}
