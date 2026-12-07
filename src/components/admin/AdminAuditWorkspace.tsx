import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Download, Hash, Search, ShieldAlert } from 'lucide-react';
import { Badge, Button, Card, DataTable } from '../ui/DesignSystem';
import { buildAuthHeaders } from '../../services/authTokenStorage';
import type {
  AdminAuditEvent,
  AuditLogCategory,
  AuditLogFilters,
  AuditLogSummary,
  SecurityAlertRecord,
} from '../../types';

interface AuditLogPage {
  events: AdminAuditEvent[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface AuditExport {
  fileName: string;
  content: string;
  mimeType: string;
  rowsCount: number;
}

interface AuditIntegrityResult {
  isChainIntact: boolean;
  totalEntriesVerified: number;
  chainLength: number;
  verificationMode: 'RECOMPUTED_VIEW';
}

const CATEGORIES: AuditLogCategory[] = [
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

async function requestData<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: buildAuthHeaders({
      Accept: 'application/json',
      ...(init?.headers || {}),
    }),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Le serveur a retourné une réponse illisible.');
  }
  if (!payload || typeof payload !== 'object') {
    throw new Error('Le serveur a retourné une réponse invalide.');
  }
  const envelope = payload as { data?: unknown; error?: { message?: string }; message?: string };
  if (!response.ok) {
    throw new Error(envelope.error?.message || envelope.message || `Échec de la requête (${response.status}).`);
  }
  if (!('data' in envelope)) throw new Error('La réponse du serveur ne contient pas de données.');
  return envelope.data as T;
}

function useAuditEvents(compact: boolean) {
  const [events, setEvents] = useState<AdminAuditEvent[]>([]);
  const [pagination, setPagination] = useState<AuditLogPage['pagination']>({
    page: 1,
    limit: compact ? 5 : 25,
    total: 0,
    totalPages: 0,
  });
  const [summary, setSummary] = useState<AuditLogSummary | null>(null);
  const [alerts, setAlerts] = useState<SecurityAlertRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [filters, setFilters] = useState<AuditLogFilters>({
    page: 1,
    limit: compact ? 5 : 25,
  });

  const queryString = useMemo(() => {
    const query = new URLSearchParams({
      page: String(filters.page),
      limit: String(filters.limit),
    });
    for (const key of ['search', 'actorId', 'organizationId', 'actorRole', 'category', 'severity', 'result', 'action', 'targetType', 'from', 'to'] as const) {
      const value = filters[key];
      if (value) query.set(key, String(value));
    }
    return query.toString();
  }, [filters]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const load = async () => {
      try {
        const [page, summaryResult, alertResult] = await Promise.all([
          requestData<AuditLogPage>(`/api/v1/admin/audit/logs?${queryString}`),
          compact ? Promise.resolve(null) : requestData<AuditLogSummary>('/api/v1/admin/audit/summary'),
          compact
            ? Promise.resolve(null)
            : requestData<{ alerts: SecurityAlertRecord[] }>('/api/v1/admin/security/alerts'),
        ]);
        if (!active) return;
        setEvents(page.events);
        setPagination(page.pagination);
        if (summaryResult) setSummary(summaryResult);
        if (alertResult) setAlerts(alertResult.alerts);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Impossible de charger le journal d’audit.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [compact, queryString, refreshVersion]);

  const updateFilter = <K extends keyof AuditLogFilters>(key: K, value: AuditLogFilters[K]) => {
    setFilters((current) => ({ ...current, [key]: value, page: 1 }));
  };

  return {
    events,
    pagination,
    summary,
    alerts,
    loading,
    error,
    filters,
    updateFilter,
    setPage: (page: number) => setFilters((current) => ({ ...current, page })),
    refresh: () => setRefreshVersion((version) => version + 1),
  };
}

export const AdminAuditActivity: React.FC = () => {
  const { events, loading, error } = useAuditEvents(true);
  if (loading) return <p className="text-sm text-slate-500">Chargement des événements vérifiés par le serveur…</p>;
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (events.length === 0) return <p className="text-sm text-slate-500">Aucun événement d’audit disponible.</p>;

  return (
    <div className="space-y-2.5">
      {events.map((event) => (
        <div key={event.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <Badge variant={event.result === 'SUCCESS' ? 'success' : event.severity === 'CRITICAL' ? 'danger' : 'warning'}>
              {event.result}
            </Badge>
            <div>
              <p className="font-bold text-slate-900 dark:text-white">{event.action} · {event.targetType} ({event.targetId})</p>
              <p className="text-[11px] text-slate-500">{event.actorName} · {event.actorRole} · {event.timestamp}</p>
            </div>
          </div>
          <Badge variant="info">{event.category}</Badge>
        </div>
      ))}
    </div>
  );
};

export const AdminSecurityAlertSummary: React.FC = () => {
  const [alerts, setAlerts] = useState<SecurityAlertRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void requestData<{ alerts: SecurityAlertRecord[] }>('/api/v1/admin/security/alerts')
      .then((result) => {
        if (active) setAlerts(result.alerts.filter((alert) => alert.status === 'OPEN' || alert.status === 'INVESTIGATING'));
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Impossible de charger les alertes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <p className="text-sm text-slate-500">Chargement des alertes du serveur…</p>;
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (alerts.length === 0) return <p className="text-sm text-slate-500">Aucune alerte ouverte ou en investigation.</p>;

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-slate-500">{alerts.length} alerte(s) ouverte(s) ou en investigation</p>
      {alerts.slice(0, 4).map((alert) => (
        <div key={alert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-teal-800 dark:bg-[#071E22]">
          <div className="flex items-center gap-2">
            <Badge variant={alert.severity === 'CRITICAL' ? 'danger' : alert.severity === 'HIGH' ? 'orange' : 'warning'}>
              {alert.severity}
            </Badge>
            <span className="font-semibold">{alert.type}</span>
          </div>
          <span className="text-slate-500">{alert.timestamp}</span>
        </div>
      ))}
    </div>
  );
};

export const AdminAuditWorkspace: React.FC = () => {
  const {
    events,
    pagination,
    summary,
    alerts,
    loading,
    error,
    filters,
    updateFilter,
    setPage,
    refresh,
  } = useAuditEvents(false);
  const [selectedEvent, setSelectedEvent] = useState<AdminAuditEvent | null>(null);
  const [integrity, setIntegrity] = useState<AuditIntegrityResult | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const verifyIntegrity = async () => {
    setActionLoading(true);
    setActionError('');
    try {
      const result = await requestData<AuditIntegrityResult>('/api/v1/admin/security/audit/verify-chain');
      setIntegrity(result);
    } catch (verifyError) {
      setActionError(verifyError instanceof Error ? verifyError.message : 'Échec de la vérification.');
    } finally {
      setActionLoading(false);
    }
  };

  const exportEvents = async () => {
    setActionLoading(true);
    setActionError('');
    try {
      const query = new URLSearchParams();
      query.set('format', 'CSV');
      for (const key of ['search', 'actorId', 'organizationId', 'actorRole', 'category', 'severity', 'result', 'action', 'targetType', 'from', 'to'] as const) {
        const value = filters[key];
        if (value) query.set(key, String(value));
      }
      const exported = await requestData<AuditExport>(`/api/v1/admin/audit/export?${query.toString()}`);
      const url = URL.createObjectURL(new Blob([exported.content], { type: exported.mimeType }));
      const link = document.createElement('a');
      link.href = url;
      link.download = exported.fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (exportError) {
      setActionError(exportError instanceof Error ? exportError.message : 'Échec de l’export.');
    } finally {
      setActionLoading(false);
    }
  };

  const viewEvent = async (event: AdminAuditEvent) => {
    setActionLoading(true);
    setActionError('');
    try {
      const detail = await requestData<AdminAuditEvent>(`/api/v1/admin/audit/logs/${encodeURIComponent(event.id)}`);
      setSelectedEvent(detail);
    } catch (detailError) {
      setActionError(detailError instanceof Error ? detailError.message : 'Impossible de charger le détail.');
    } finally {
      setActionLoading(false);
    }
  };

  const resolveAlert = async (alertId: string) => {
    setActionLoading(true);
    setActionError('');
    try {
      const csrf = await requestData<{ csrfToken: string }>('/api/v1/auth/csrf-token');
      await requestData(`/api/v1/admin/security/alerts/${encodeURIComponent(alertId)}/resolve`, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrf.csrfToken },
      });
      refresh();
    } catch (resolveError) {
      setActionError(resolveError instanceof Error ? resolveError.message : 'Impossible de mettre à jour l’alerte.');
    } finally {
      setActionLoading(false);
    }
  };

  const columns = [
    {
      key: 'time',
      header: 'Horodatage & corrélation',
      isRowHeader: true,
      render: (event: AdminAuditEvent) => (
        <div>
          <p className="font-mono text-xs">{event.timestamp}</p>
          <p className="font-mono text-[10px] text-slate-400">{event.requestId}</p>
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Acteur',
      render: (event: AdminAuditEvent) => (
        <div>
          <p className="font-bold">{event.actorName}</p>
          <p className="text-xs text-slate-500">{event.actorId || 'ID non enregistré'} · {event.actorType}</p>
        </div>
      ),
    },
    {
      key: 'event',
      header: 'Événement & cible',
      render: (event: AdminAuditEvent) => (
        <div>
          <p className="font-mono text-xs font-bold">{event.action}</p>
          <p className="text-xs text-slate-500">{event.category} · {event.targetType} ({event.targetId})</p>
        </div>
      ),
    },
    {
      key: 'severity',
      header: 'Sévérité / résultat',
      render: (event: AdminAuditEvent) => (
        <div className="space-y-1">
          <Badge variant={event.severity === 'CRITICAL' ? 'danger' : event.severity === 'ERROR' ? 'orange' : event.severity === 'WARNING' ? 'warning' : 'info'}>
            {event.severity}
          </Badge>
          <p className="text-xs">{event.result}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Détails',
      render: (event: AdminAuditEvent) => (
        <Button size="sm" variant="secondary" disabled={actionLoading} onClick={() => void viewEvent(event)}>
          Ouvrir
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card
        title="Journal d’audit"
        subtitle="Événements fournis par l’API du serveur. Aucun événement de démonstration ou résultat client n’est utilisé."
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="teal" disabled={actionLoading} onClick={() => void verifyIntegrity()}>
              <Hash className="w-4 h-4" /> Vérifier la cohérence
            </Button>
            <Button size="sm" variant="secondary" disabled={actionLoading} onClick={() => void exportEvents()}>
              <Download className="w-4 h-4" /> Exporter CSV filtré
            </Button>
          </div>
        }
      >
        {summary && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 mb-5">
            {[
              ['Événements enregistrés', summary.total],
              ['Dernières 24 h', summary.last24Hours],
              ['Connexions réussies · 24 h', summary.successfulLogins],
              ['Connexions échouées · 24 h', summary.failedLogins],
              ['Événements critiques · 24 h', summary.critical],
              ['Actions Admin · 24 h', summary.adminActions],
            ].map(([label, count]) => (
              <div key={label} className="rounded-xl border border-slate-200 dark:border-teal-800 p-4">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 text-2xl font-bold font-mono">{count}</p>
              </div>
            ))}
          </div>
        )}

        {summary && (
          <div className="mb-5 rounded-xl border border-slate-200 p-4 dark:border-teal-800">
            <p className="mb-3 text-xs font-semibold text-slate-500">Activité horaire sur 24 h (événements du serveur)</p>
            <div className="flex h-20 items-end gap-1" role="img" aria-label="Nombre d’événements par heure sur les dernières 24 heures">
              {summary.activityByHour.map(({ hour, count }) => {
                const maxCount = Math.max(1, ...summary.activityByHour.map((item) => item.count));
                return (
                  <div key={hour} className="flex h-full flex-1 items-end" title={`${hour}: ${count}`}>
                    <span
                      className="w-full rounded-t bg-teal-500/80"
                      style={{ height: `${count === 0 ? 2 : Math.max(8, (count / maxCount) * 100)}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-slate-400">
              <span>{summary.activityByHour[0]?.hour.slice(11, 13) || '—'} h</span>
              <span>{summary.activityByHour[12]?.hour.slice(11, 13) || '—'} h</span>
              <span>{summary.activityByHour[23]?.hour.slice(11, 13) || '—'} h</span>
            </div>
          </div>
        )}

        {integrity && (
          <div className={`mb-4 p-4 rounded-xl border ${integrity.isChainIntact ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-red-500/10 border-red-500/30'}`}>
            <p className="font-semibold flex items-center gap-2">
              {integrity.isChainIntact ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              {integrity.isChainIntact ? 'Cohérence recalculée sans rupture' : 'Rupture détectée dans la chaîne recalculée'}
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              {integrity.totalEntriesVerified} entrée(s) vérifiée(s). Ce contrôle recalcule la chaîne sur le snapshot courant; les empreintes ne sont pas persistées, il ne constitue donc pas une preuve d’immutabilité historique.
            </p>
          </div>
        )}

        {actionError && <p role="alert" className="mb-3 text-sm text-red-600">{actionError}</p>}
        {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}

        <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative">
            <span className="sr-only">Rechercher</span>
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
            <input
              value={filters.search || ''}
              onChange={(event) => updateFilter('search', event.target.value || undefined)}
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:bg-[#071E22] dark:border-teal-800"
              placeholder="Acteur, action, cible, corrélation"
            />
          </label>
          <input
            aria-label="Identifiant acteur"
            value={filters.actorId || ''}
            onChange={(event) => updateFilter('actorId', event.target.value || undefined)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-[#071E22] dark:border-teal-800"
            placeholder="ID acteur"
          />
          <select
            aria-label="Rôle acteur"
            value={filters.actorRole || ''}
            onChange={(event) => updateFilter('actorRole', (event.target.value || undefined) as AuditLogFilters['actorRole'])}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-[#071E22] dark:border-teal-800"
          >
            <option value="">Tous les rôles</option>
            {['ADMIN', 'CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'VISITEUR'].map((role) => (
              <option key={role} value={role}>{role}</option>
            ))}
          </select>
          <input
            aria-label="Organisation"
            value={filters.organizationId || ''}
            onChange={(event) => updateFilter('organizationId', event.target.value || undefined)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-[#071E22] dark:border-teal-800"
            placeholder="ID organisation"
          />
          <input
            aria-label="Action"
            value={filters.action || ''}
            onChange={(event) => updateFilter('action', event.target.value || undefined)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-[#071E22] dark:border-teal-800"
            placeholder="Action"
          />
          <input
            aria-label="Type de cible"
            value={filters.targetType || ''}
            onChange={(event) => updateFilter('targetType', event.target.value || undefined)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-[#071E22] dark:border-teal-800"
            placeholder="Type de cible"
          />
          <select
            aria-label="Catégorie"
            value={filters.category || ''}
            onChange={(event) => updateFilter('category', (event.target.value || undefined) as AuditLogCategory | undefined)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-[#071E22] dark:border-teal-800"
          >
            <option value="">Toutes les catégories</option>
            {CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
          <select
            aria-label="Sévérité"
            value={filters.severity || ''}
            onChange={(event) => updateFilter('severity', (event.target.value || undefined) as AuditLogFilters['severity'])}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-[#071E22] dark:border-teal-800"
          >
            <option value="">Toutes les sévérités</option>
            {['INFO', 'WARNING', 'ERROR', 'CRITICAL'].map((severity) => <option key={severity} value={severity}>{severity}</option>)}
          </select>
          <select
            aria-label="Résultat"
            value={filters.result || ''}
            onChange={(event) => updateFilter('result', (event.target.value || undefined) as AuditLogFilters['result'])}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-[#071E22] dark:border-teal-800"
          >
            <option value="">Tous les résultats</option>
            {['SUCCESS', 'DENIED', 'WARNING', 'FAILURE', 'PARTIAL'].map((result) => <option key={result} value={result}>{result}</option>)}
          </select>
          <label className="text-xs text-slate-500">
            Depuis
            <input
              type="date"
              aria-label="Depuis"
              value={filters.from?.slice(0, 10) || ''}
              onChange={(event) => updateFilter('from', event.target.value ? `${event.target.value}T00:00:00.000Z` : undefined)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:bg-[#071E22] dark:border-teal-800 dark:text-white"
            />
          </label>
          <label className="text-xs text-slate-500">
            Jusqu’au
            <input
              type="date"
              aria-label="Jusqu’au"
              value={filters.to?.slice(0, 10) || ''}
              onChange={(event) => updateFilter('to', event.target.value ? `${event.target.value}T23:59:59.999Z` : undefined)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:bg-[#071E22] dark:border-teal-800 dark:text-white"
            />
          </label>
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Chargement des événements…</p>
        ) : (
          <>
            <DataTable caption="Événements d’audit fournis par le serveur" keyExtractor={(event) => event.id} data={events} columns={columns} />
            <div className="mt-4 flex items-center justify-between gap-3 text-sm">
              <p className="text-slate-500">{pagination.total} événement(s) · page {pagination.page} / {Math.max(pagination.totalPages, 1)}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={pagination.page <= 1 || loading} onClick={() => setPage(pagination.page - 1)}>
                  <ChevronLeft className="w-4 h-4" /> Précédent
                </Button>
                <Button size="sm" variant="secondary" disabled={pagination.page >= pagination.totalPages || loading} onClick={() => setPage(pagination.page + 1)}>
                  Suivant <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </>
        )}
        <p className="mt-4 text-xs text-slate-500">
          Les données proviennent du dépôt serveur courant; cette vue ne certifie pas leur écriture durable dans PostgreSQL.
          Aucune durée de rétention dédiée n’est configurée par ce module, et aucun journal n’est purgé ici.
        </p>
      </Card>

      <Card title="Alertes de sécurité" subtitle="Alertes dérivées des tentatives et événements réellement présents dans le dépôt serveur.">
        {alerts.length === 0 ? (
          <p className="text-sm text-slate-500">Aucune alerte active détectée à partir des événements disponibles.</p>
        ) : (
          <div className="space-y-3">
            {alerts.map((alert) => (
              <div key={alert.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 p-4 dark:border-teal-800">
                <div className="flex gap-3">
                  <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-500" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{alert.type}</strong>
                      <Badge variant={alert.severity === 'CRITICAL' ? 'danger' : alert.severity === 'HIGH' ? 'orange' : 'warning'}>{alert.severity}</Badge>
                      <Badge variant={alert.status === 'RESOLVED' ? 'success' : 'warning'}>{alert.status}</Badge>
                    </div>
                    <p className="mt-1 text-sm">{alert.details}</p>
                    <p className="mt-1 text-xs text-slate-500">{alert.timestamp} · IP {alert.actorIp}</p>
                    {alert.remediationAction && <p className="mt-1 text-xs text-slate-500">Suite suggérée : {alert.remediationAction}</p>}
                  </div>
                </div>
                {alert.status !== 'RESOLVED' && (
                  <Button size="sm" variant="secondary" disabled={actionLoading} onClick={() => void resolveAlert(alert.id)}>
                    Marquer résolue
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {selectedEvent && (
        <Card title="Détail de l’événement" action={<Button size="sm" variant="secondary" onClick={() => setSelectedEvent(null)}>Fermer</Button>}>
          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            <p><strong>ID :</strong> {selectedEvent.id}</p>
            <p><strong>Acteur :</strong> {selectedEvent.actorName} ({selectedEvent.actorRole})</p>
            <p><strong>Action :</strong> {selectedEvent.action}</p>
            <p><strong>Cible :</strong> {selectedEvent.targetType} / {selectedEvent.targetId}</p>
            <p><strong>Résultat :</strong> {selectedEvent.result} · {selectedEvent.severity}</p>
            <p><strong>IP :</strong> {selectedEvent.ipAddress || 'Non collectée'}</p>
            <p><strong>Organisation :</strong> {selectedEvent.organizationId || 'Non enregistrée'}</p>
            <p><strong>Corrélation :</strong> {selectedEvent.requestId}</p>
          </div>
          <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm dark:bg-[#082225]">
            <strong>Description :</strong>
            <p className="mt-1 whitespace-pre-wrap break-words">{selectedEvent.description || 'Aucun détail fourni.'}</p>
          </div>
          <p className="mt-3 text-xs text-slate-500">Avant/après et user-agent ne sont pas collectés par les événements existants; aucune valeur n’est inventée.</p>
        </Card>
      )}
    </div>
  );
};
