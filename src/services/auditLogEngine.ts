import {
  AdminAuditEvent,
  AuditLogCategory,
  AuditLogFilters,
  AuditLogRecord,
  AuditLogSeverity,
  AuditLogSummary,
} from '../types';

const AUDIT_CATEGORIES: AuditLogCategory[] = [
  'AUTHENTICATION',
  'ACCOUNT',
  'AUTHORIZATION',
  'ORGANIZATION',
  'KYC',
  'MARKETPLACE',
  'TRANSACTION',
  'DOCUMENT',
  'COMMUNICATION',
  'AI',
  'SECURITY',
  'PLATFORM',
];

const AUDIT_SEVERITIES: AuditLogSeverity[] = ['INFO', 'WARNING', 'ERROR', 'CRITICAL'];

export function parseAuditTimestamp(timestamp: string): number | undefined {
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(timestamp)
    ? `${timestamp.replace(' ', 'T')}Z`
    : timestamp;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function sanitizeAuditText(value: string): string {
  return value
    .replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b(password|passwd|secret|token|api[_-]?key|authorization)\s*[:=]\s*[^,\s;]+/gi, '$1=[REDACTED]')
    .replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30}\b/gi, '[IBAN]')
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[ACCOUNT_NUMBER]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]')
    .slice(0, 500);
}

function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return null;
  if (typeof value === 'string') return sanitizeAuditText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeAuditValue(item, depth + 1));
  if (typeof value !== 'object') return undefined;

  const safeEntries = Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !/password|secret|token|authorization|credential|document|file.?content|private.?key|api.?key/i.test(key))
    .slice(0, 50)
    .map(([key, item]) => [key, sanitizeAuditValue(item, depth + 1)]);
  return Object.fromEntries(safeEntries);
}

function sanitizeAuditObject(value: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!value) return null;
  const sanitized = sanitizeAuditValue(value);
  return sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : null;
}

export function sanitizeAuditLogForStorage(log: AuditLogRecord): AuditLogRecord {
  const targetId = log.targetType === 'CATALOG_PRODUCT' &&
    /^prod-\d{13}-[A-Za-z0-9]{5}$/.test(log.targetId)
    ? log.targetId
    : sanitizeAuditText(log.targetId || '');
  const safeLog: AuditLogRecord = {
    ...log,
    actorName: sanitizeAuditText(log.actorName || 'Unknown actor'),
    details: sanitizeAuditText(log.details || ''),
    targetId,
    ipAddress: log.ipAddress === '127.0.0.1' ? 'NOT_COLLECTED' : log.ipAddress,
    metadata: log.metadata ? sanitizeAuditObject(log.metadata) || undefined : undefined,
    beforeState: sanitizeAuditObject(log.beforeState),
    afterState: sanitizeAuditObject(log.afterState),
    userAgent: log.userAgent ? sanitizeAuditText(log.userAgent) : undefined,
  };
  return {
    ...safeLog,
    actorType:
      safeLog.actorType ||
      (safeLog.action.toUpperCase().includes('AI_') ? 'AI_AGENT' : safeLog.actorRole === 'ADMIN' ? 'ADMIN' : 'USER'),
    category: safeLog.category && AUDIT_CATEGORIES.includes(safeLog.category)
      ? safeLog.category
      : inferCategory(safeLog.action, safeLog.targetType),
    severity: inferSeverity(safeLog),
  };
}

function inferCategory(action: string, targetType: string): AuditLogCategory {
  const value = `${action} ${targetType}`.toUpperCase();
  if (/LOGIN|LOGOUT|SESSION|OTP|PASSWORD|MFA|AUTH_/.test(value)) return 'AUTHENTICATION';
  if (/ROLE|PERMISSION|RBAC|IDOR|ACCESS_DENIED|OWNERSHIP/.test(value)) return 'AUTHORIZATION';
  if (/KYC|IDENTITY|VERIFICATION/.test(value)) return 'KYC';
  if (/ORGANIZATION|COMPANY|TENANT|MEMBER|INVITATION/.test(value)) return 'ORGANIZATION';
  if (/PRODUCT|CATALOG|QUOTE|OFFER/.test(value)) return 'MARKETPLACE';
  if (/ORDER|PAYMENT|INVOICE|ACCOUNTING|DISPUTE/.test(value)) return 'TRANSACTION';
  if (/DOCUMENT|UPLOAD|DOWNLOAD|EXPORT|IMPORT/.test(value)) return 'DOCUMENT';
  if (/ROOM|MESSAGE|NOTIFICATION|SUPPORT|TICKET/.test(value)) return 'COMMUNICATION';
  if (/AI|COPILOT|GEMINI|OCR/.test(value)) return 'AI';
  if (/SECURITY|AUDIT|KMS|SECRET|BACKUP|RATE_LIMIT/.test(value)) return 'SECURITY';
  if (/USER|ACCOUNT|PROFILE/.test(value)) return 'ACCOUNT';
  return 'PLATFORM';
}

function inferSeverity(log: AuditLogRecord): AuditLogSeverity {
  if (log.severity && AUDIT_SEVERITIES.includes(log.severity)) return log.severity;
  const action = log.action.toUpperCase();
  if (/UNAUTHORIZED_ADMIN_ELEVATION|MALICIOUS|IDOR|BREACH/.test(action)) return 'CRITICAL';
  if (log.result === 'FAILURE' || /FAILED|ERROR|EXCEPTION/.test(action)) return 'ERROR';
  if (log.result === 'DENIED' || log.result === 'WARNING' || /BLOCKED|REJECTED|DENIED/.test(action)) return 'WARNING';
  return 'INFO';
}

export function toAdminAuditEvent(log: AuditLogRecord): AdminAuditEvent {
  const safeLog = sanitizeAuditLogForStorage(log);
  const details = safeLog.details;
  const actorType =
    safeLog.actorType ||
    (safeLog.action.toUpperCase().includes('AI_') ? 'AI_AGENT' : safeLog.actorRole === 'ADMIN' ? 'ADMIN' : 'USER');
  const category =
    safeLog.category && AUDIT_CATEGORIES.includes(safeLog.category)
      ? safeLog.category
      : inferCategory(safeLog.action, safeLog.targetType);

  return {
    ...safeLog,
    actorType,
    category,
    severity: inferSeverity(safeLog),
    description: details,
    details,
    requestId: safeLog.correlationId,
  };
}

function matches(log: AdminAuditEvent, filters: AuditLogFilters): boolean {
  if (filters.actorId && log.actorId !== filters.actorId) return false;
  if (filters.organizationId && log.organizationId !== filters.organizationId) return false;
  if (filters.actorRole && log.actorRole !== filters.actorRole) return false;
  if (filters.category && log.category !== filters.category) return false;
  if (filters.severity && log.severity !== filters.severity) return false;
  if (filters.result && log.result !== filters.result) return false;
  if (filters.action && !log.action.toLowerCase().includes(filters.action.toLowerCase())) return false;
  if (filters.targetType && log.targetType.toLowerCase() !== filters.targetType.toLowerCase()) return false;

  const occurredAt = parseAuditTimestamp(log.timestamp);
  const from = filters.from ? Date.parse(filters.from) : undefined;
  const to = filters.to ? Date.parse(filters.to) : undefined;
  if (from !== undefined && (!occurredAt || occurredAt < from)) return false;
  if (to !== undefined && (!occurredAt || occurredAt > to)) return false;

  if (filters.search) {
    const term = filters.search.toLowerCase();
    const searchable = [log.actorId, log.actorName, log.action, log.targetType, log.targetId, log.details, log.correlationId]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!searchable.includes(term)) return false;
  }
  return true;
}

export function filterAuditEvents(
  records: AuditLogRecord[],
  filters: AuditLogFilters,
  paginate = true
): { events: AdminAuditEvent[]; total: number; page: number; limit: number; totalPages: number } {
  const page = Math.max(1, Math.floor(filters.page || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(filters.limit || 25)));
  const matching = records
    .map(toAdminAuditEvent)
    .filter((record) => matches(record, filters))
    .sort((a, b) => (parseAuditTimestamp(b.timestamp) || 0) - (parseAuditTimestamp(a.timestamp) || 0));
  const total = matching.length;
  const totalPages = Math.ceil(total / limit);

  return {
    events: paginate ? matching.slice((page - 1) * limit, page * limit) : matching,
    total,
    page,
    limit,
    totalPages,
  };
}

export function summarizeAuditEvents(records: AuditLogRecord[], now = Date.now()): AuditLogSummary {
  const events = records.map(toAdminAuditEvent);
  const cutoff = now - 24 * 60 * 60 * 1000;
  const recent = events.filter((event) => {
    const timestamp = parseAuditTimestamp(event.timestamp);
    return timestamp !== undefined && timestamp >= cutoff && timestamp <= now;
  });
  const hourCounts = new Map<string, number>();
  for (let offset = 23; offset >= 0; offset -= 1) {
    const hour = new Date(now - offset * 60 * 60 * 1000).toISOString().slice(0, 13);
    hourCounts.set(hour, 0);
  }
  for (const event of recent) {
    const timestamp = parseAuditTimestamp(event.timestamp);
    if (timestamp === undefined) continue;
    const hour = new Date(timestamp).toISOString().slice(0, 13);
    if (hourCounts.has(hour)) hourCounts.set(hour, (hourCounts.get(hour) || 0) + 1);
  }

  const byCategory: AuditLogSummary['byCategory'] = {};
  const bySeverity: AuditLogSummary['bySeverity'] = {};
  for (const event of recent) {
    byCategory[event.category] = (byCategory[event.category] || 0) + 1;
    bySeverity[event.severity] = (bySeverity[event.severity] || 0) + 1;
  }

  return {
    total: events.length,
    last24Hours: recent.length,
    successfulLogins: recent.filter((event) => /LOGIN|SIGN_IN/.test(event.action.toUpperCase()) && event.result === 'SUCCESS').length,
    failedLogins: recent.filter((event) => /LOGIN|SIGN_IN/.test(event.action.toUpperCase()) && event.result !== 'SUCCESS').length,
    denied: recent.filter((event) => event.result === 'DENIED').length,
    critical: recent.filter((event) => event.severity === 'CRITICAL').length,
    adminActions: recent.filter((event) => event.actorType === 'ADMIN').length,
    uniqueActors: new Set(recent.map((event) => event.actorId || event.actorName).filter(Boolean)).size,
    activityByHour: Array.from(hourCounts, ([hour, count]) => ({ hour, count })),
    byCategory,
    bySeverity,
    generatedAt: new Date(now).toISOString(),
  };
}
