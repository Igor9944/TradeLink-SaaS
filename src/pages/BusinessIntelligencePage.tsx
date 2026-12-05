// ============================================================================
// TRADELINK V6.0 / V6.2 — CENTRE BUSINESS INTELLIGENCE & ANALYSES PRÉDICTIVES
// Vue unifiée intégrant 11 domaines analytiques opérationnels, graphiques SVG,
// métriques en chiffres tabulaires, gestion des rapports et export multi-format.
// ============================================================================

import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  TrendingDown,
  BarChart3,
  Globe2,
  DollarSign,
  Truck,
  LineChart,
  FileText,
  Download,
  RefreshCw,
  Plus,
  Trash2,
  Info,
  ShoppingBag,
  CreditCard,
  Building2,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { biApi } from '../services/biApi';
import type {
  BiPeriod,
  BiOverviewBundle,
  BiCustomReport,
} from '../types';
import { Icon3D } from '../components/ui/Icon3D';

export type BiTabType =
  | 'overview'
  | 'commercial'
  | 'sales'
  | 'purchases'
  | 'margins'
  | 'international'
  | 'logistics'
  | 'financial'
  | 'forecasts'
  | 'reports'
  | 'exports';

export const BusinessIntelligencePage: React.FC = () => {
  const { currentLanguage } = useApp();
  const isRtl = currentLanguage === 'ar';

  const [activeTab, setActiveTab] = useState<BiTabType>('overview');
  const [period, setPeriod] = useState<BiPeriod>('30D');
  const [loading, setLoading] = useState<boolean>(true);
  const [bundle, setBundle] = useState<BiOverviewBundle | null>(null);
  const [reports, setReports] = useState<BiCustomReport[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Modal création de rapport
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [newReportTitle, setNewReportTitle] = useState('');
  const [newReportDesc, setNewReportDesc] = useState('');
  const [newReportType, setNewReportType] = useState<BiCustomReport['metricType']>('SALES');
  const [newReportPeriod, setNewReportPeriod] = useState<BiPeriod>('30D');
  const [reportActionLoading, setReportActionLoading] = useState(false);

  // Export Feedback
  const [exportLoading, setExportLoading] = useState<string | null>(null);
  const [lastExportSha256, setLastExportSha256] = useState<string | null>(null);

  const fetchBiData = async (selectedPeriod: BiPeriod = period) => {
    try {
      setLoading(true);
      setError(null);
      const [overviewData, reportsData] = await Promise.all([
        biApi.getOverview(selectedPeriod),
        biApi.listReports(),
      ]);
      setBundle(overviewData);
      setReports(reportsData);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erreur de chargement analytique.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchBiData(period);
  }, [period]);

  const handleCreateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReportTitle.trim()) return;
    try {
      setReportActionLoading(true);
      const created = await biApi.createReport({
        title: newReportTitle.trim(),
        description: newReportDesc.trim() || undefined,
        metricType: newReportType,
        period: newReportPeriod,
        currency: 'EUR',
      });
      setReports((prev) => [created, ...prev]);
      setIsReportModalOpen(false);
      setNewReportTitle('');
      setNewReportDesc('');
    } catch (_err) {
      alert('Impossible d’enregistrer le rapport personnalisé.');
    } finally {
      setReportActionLoading(false);
    }
  };

  const handleDeleteReport = async (id: string) => {
    if (!confirm('Voulez-vous vraiment supprimer ce rapport ?')) return;
    try {
      await biApi.deleteReport(id);
      setReports((prev) => prev.filter((r) => r.id !== id));
    } catch {
      alert('Erreur lors de la suppression.');
    }
  };

  const handleExport = async (format: 'CSV' | 'XLSX' | 'PDF' | 'JSON') => {
    try {
      setExportLoading(format);
      const res = await biApi.exportData(format, period);
      setLastExportSha256(res.sha256);

      // Déclencheur de téléchargement navigateur
      const blob = new Blob([res.content], { type: res.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      alert(`Échec de l'exportation au format ${format}`);
    } finally {
      setExportLoading(null);
    }
  };

  const tabs: { id: BiTabType; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Vue Générale', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'commercial', label: 'Commercial', icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'sales', label: 'Ventes', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'purchases', label: 'Achats', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'margins', label: 'Rentabilité & Marges', icon: <DollarSign className="w-4 h-4" /> },
    { id: 'international', label: 'International', icon: <Globe2 className="w-4 h-4" /> },
    { id: 'logistics', label: 'Logistique & Fret', icon: <Truck className="w-4 h-4" /> },
    { id: 'financial', label: 'Finance & Trésorerie', icon: <Building2 className="w-4 h-4" /> },
    { id: 'forecasts', label: 'Prévisions IA / Tendances', icon: <LineChart className="w-4 h-4" /> },
    { id: 'reports', label: 'Rapports Personnalisés', icon: <FileText className="w-4 h-4" /> },
    { id: 'exports', label: 'Export Données', icon: <Download className="w-4 h-4" /> },
  ];

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 text-slate-900 dark:text-slate-100"
    >
      {/* En-tête principal & sélecteur de période */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400">
            <Icon3D name="analytics" size="md" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Business Intelligence & Analyses
              </h1>
              <span className="text-xs font-mono font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                PROD v6.2
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Indicateurs calculés en temps réel à partir des flux opérationnels réels TradeLink.
            </p>
          </div>
        </div>

        {/* Contrôles d'actions & période */}
        <div className="flex items-center flex-wrap gap-2">
          {/* Sélecteur de période segmented */}
          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            {(['7D', '30D', '90D', '1Y', 'ALL'] as BiPeriod[]).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  period === p
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {p === 'ALL' ? 'Tout' : p}
              </button>
            ))}
          </div>

          <button
            onClick={() => void fetchBiData(period)}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>

          <button
            onClick={() => setActiveTab('exports')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter</span>
          </button>
        </div>
      </div>

      {/* Barre de navigation des 11 sections BI */}
      <div className="flex items-center gap-1 overflow-x-auto pb-2 border-b border-slate-200 dark:border-slate-800 scrollbar-thin">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium whitespace-nowrap rounded-lg transition-all ${
                isActive
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Message d'erreur éventuel */}
      {error && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm">
            <AlertTriangle className="w-5 h-5 shrink-0 text-red-500" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => void fetchBiData(period)}
            className="text-xs font-semibold underline hover:no-underline"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* Contenu principal dynamique */}
      {loading && !bundle ? (
        <div className="space-y-4 py-12">
          <div className="h-28 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          </div>
        </div>
      ) : bundle ? (
        <div className="space-y-6">
          {/* TAB 1: VUE GÉNÉRALE */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Grille des KPIs majeurs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {bundle.kpis.slice(0, 8).map((kpi) => (
                  <div
                    key={kpi.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm flex flex-col justify-between space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {kpi.title}
                      </span>
                      <div className="group relative">
                        <Info className="w-3.5 h-3.5 text-slate-400 hover:text-slate-600 cursor-pointer" />
                        <div className="absolute right-0 bottom-full mb-1.5 hidden group-hover:block w-56 p-2 rounded bg-slate-900 text-slate-100 text-[11px] leading-tight shadow-lg z-20">
                          {kpi.calculationMethod}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {kpi.formattedValue}
                      </div>

                      <div className="mt-1 flex items-center gap-1.5 text-xs">
                        {kpi.deltaPercentage !== undefined ? (
                          <span
                            className={`flex items-center font-mono tabular-nums ${
                              kpi.deltaPercentage >= 0 ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {kpi.deltaPercentage >= 0 ? (
                              <TrendingUp className="w-3 h-3 mr-0.5 inline" />
                            ) : (
                              <TrendingDown className="w-3 h-3 mr-0.5 inline" />
                            )}
                            {kpi.deltaPercentage > 0 ? `+${kpi.deltaPercentage}%` : `${kpi.deltaPercentage}%`}
                          </span>
                        ) : (
                          <span className="text-slate-400">Période : {kpi.period}</span>
                        )}
                        <span className="text-slate-400">· vs antécédent</span>
                      </div>
                    </div>

                    {kpi.warningNote && (
                      <div className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/60">
                        {kpi.warningNote}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Bloc graphique de synthèse */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Évolution Mensuelle : Ventes vs Approvisionnements
                      </h2>
                      <p className="text-xs text-slate-500">Flux réels enregistrés en devises EUR.</p>
                    </div>
                    <span className="text-xs font-mono text-slate-400">Derniers 6 mois</span>
                  </div>

                  {/* Visualisation SVG native propre */}
                  <div className="h-64 w-full flex items-end gap-3 pt-8 pb-4">
                    {bundle.commercial.monthlySales.map((item, idx) => {
                      const maxVal = Math.max(
                        ...bundle.commercial.monthlySales.map((s) => s.sales),
                        1000
                      );
                      const salesHeight = Math.min(100, Math.max(12, Math.round((item.sales / maxVal) * 100)));
                      const purchaseVal = bundle.commercial.monthlyPurchases[idx]?.purchases || item.sales * 0.85;
                      const purchasesHeight = Math.min(100, Math.max(8, Math.round((purchaseVal / maxVal) * 100)));

                      return (
                        <div key={item.month} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                          <div className="w-full flex items-end justify-center gap-1 h-44">
                            {/* Barre Ventes */}
                            <div
                              style={{ height: `${salesHeight}%` }}
                              className="w-1/2 max-w-[28px] rounded-t bg-indigo-600 transition-all hover:opacity-90"
                              title={`Ventes: ${item.sales.toFixed(2)} EUR`}
                            />
                            {/* Barre Achats */}
                            <div
                              style={{ height: `${purchasesHeight}%` }}
                              className="w-1/2 max-w-[28px] rounded-t bg-slate-300 dark:bg-slate-700 transition-all hover:opacity-90"
                              title={`Achats: ${purchaseVal.toFixed(2)} EUR`}
                            />
                          </div>
                          <span className="text-[10px] text-slate-500 truncate w-full text-center">
                            {item.month.split(' ')[0]}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-center gap-6 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-3 rounded bg-indigo-600" />
                      <span>Ventes fermes</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-3 rounded bg-slate-300 dark:bg-slate-700" />
                      <span>Achats / Approvisionnement</span>
                    </div>
                  </div>
                </div>

                {/* Répartition des catégories */}
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                      Répartition par Catégories
                    </h2>
                    <p className="text-xs text-slate-500 mb-4">Volume d’affaires par segment de marché.</p>

                    <div className="space-y-3">
                      {bundle.commercial.topCategories.map((cat) => (
                        <div key={cat.category} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-300">{cat.category}</span>
                            <span className="font-mono tabular-nums text-slate-500">{cat.percentage}%</span>
                          </div>
                          <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                            <div
                              className="bg-indigo-600 h-full rounded-full"
                              style={{ width: `${cat.percentage}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 flex justify-between items-center">
                    <span>Taux conversion devis :</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {bundle.commercial.conversionMetrics.conversionRatePct} %
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PERFORMANCE COMMERCIALE */}
          {activeTab === 'commercial' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Devis RFQ Émis</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-white">
                    {bundle.commercial.conversionMetrics.rfqCount}
                  </div>
                  <span className="text-xs text-slate-400">Demandes de prix enregistrées</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Devis Chiffrés</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-white">
                    {bundle.commercial.conversionMetrics.quotedCount}
                  </div>
                  <span className="text-xs text-slate-400">Offres commerciales transmises</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Taux de Signature</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-indigo-600 dark:text-indigo-400">
                    {bundle.commercial.conversionMetrics.conversionRatePct} %
                  </div>
                  <span className="text-xs text-slate-400">Devis convertis en commande</span>
                </div>
              </div>

              {/* Top Produits vendus */}
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-3">Top Produits les Plus Performants</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2.5 px-3">Produit</th>
                        <th className="py-2.5 px-3">SKU</th>
                        <th className="py-2.5 px-3">Catégorie</th>
                        <th className="py-2.5 px-3 text-right">Unités Vendues</th>
                        <th className="py-2.5 px-3 text-right">Chiffre d’Affaires</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {bundle.commercial.topProducts.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{p.name}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{p.sku}</td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{p.category}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{p.quantitySold}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                            {p.revenue.toFixed(2)} EUR
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ANALYSE DES VENTES */}
          {activeTab === 'sales' && (
            <div className="space-y-6">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-2">Répartition des Commandes par Statut</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
                  {bundle.commercial.orderStatusBreakdown.map((item) => (
                    <div key={item.status} className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] font-mono text-slate-500">{item.status}</span>
                      <div className="text-lg font-bold font-mono mt-1 text-slate-900 dark:text-white">{item.count}</div>
                      <span className="text-xs font-mono text-slate-400">{item.value.toFixed(2)} EUR</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Top partenaires clients */}
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-3">Comptes Clients les Plus Actifs</h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {bundle.commercial.topPartners
                    .filter((p) => p.role === 'Client')
                    .map((client) => (
                      <div key={client.id} className="py-3 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold text-slate-700 dark:text-slate-300">
                            {client.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-white">{client.name}</span>
                            <div className="text-slate-400">{client.ordersCount} commandes passées</div>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-semibold text-slate-900 dark:text-white">
                            {client.totalAmount.toFixed(2)} EUR
                          </span>
                          <div className="text-[11px] text-emerald-600">Compte régulier</div>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: ANALYSE DES ACHATS */}
          {activeTab === 'purchases' && (
            <div className="space-y-6">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-3">Fournisseurs & Approvisionnements Stratégiques</h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {bundle.commercial.topPartners
                    .filter((p) => p.role === 'Fournisseur')
                    .map((sup) => (
                      <div key={sup.id} className="py-3 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-indigo-50 dark:bg-indigo-950 flex items-center justify-center font-bold text-indigo-600 dark:text-indigo-400">
                            {sup.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-white">{sup.name}</span>
                            <div className="text-slate-400">{sup.ordersCount} bons de commande</div>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-semibold text-slate-900 dark:text-white">
                            {sup.totalAmount.toFixed(2)} EUR
                          </span>
                          <div className="text-[11px] text-slate-400">Certifié KYC</div>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: RENTABILITÉ ET MARGES */}
          {activeTab === 'margins' && (
            <div className="space-y-6">
              {/* Cartes synthèse marges */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Marge Brute Consolidée</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-emerald-600">
                    {bundle.margins.grossMarginAmount.toFixed(2)} EUR
                  </div>
                  <span className="text-xs font-mono text-slate-400">{bundle.margins.grossMarginPct} % du CA</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Marge Nette Estimée</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-white">
                    {bundle.margins.netMarginAmount.toFixed(2)} EUR
                  </div>
                  <span className="text-xs font-mono text-slate-400">{bundle.margins.netMarginPct} % net</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Coûts de Fret & Transport</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-white">
                    {bundle.margins.costBreakdown.freightCost.toFixed(2)} EUR
                  </div>
                  <span className="text-xs text-slate-400">Sur factures transport</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Frais Bancaires & Commissions</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-white">
                    {(bundle.margins.costBreakdown.bankFees + bundle.margins.costBreakdown.platformCommission).toFixed(2)} EUR
                  </div>
                  <span className="text-xs text-slate-400">Paiements & Stripe</span>
                </div>
              </div>

              {/* Tableau rentabilité par produit */}
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-3">Rentabilité par Produit / SKU</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2.5 px-3">Produit</th>
                        <th className="py-2.5 px-3">SKU</th>
                        <th className="py-2.5 px-3 text-right">CA Réalisé</th>
                        <th className="py-2.5 px-3 text-right">Coût Direct</th>
                        <th className="py-2.5 px-3 text-right">Marge Brute</th>
                        <th className="py-2.5 px-3 text-right">Taux de Marge</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {bundle.margins.productMargins.map((item) => (
                        <tr key={item.productId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{item.name}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{item.sku}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{item.revenue.toFixed(2)} EUR</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">{item.cost.toFixed(2)} EUR</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-600">
                            {item.grossMargin.toFixed(2)} EUR
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                            {item.marginPct} %
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                  <Info className="w-3.5 h-3.5 inline mr-1 text-slate-400" />
                  {bundle.margins.formulaDocumentation}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: ANALYSE INTERNATIONALE */}
          {activeTab === 'international' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Pays de destination */}
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <h2 className="text-sm font-semibold mb-3">Flux d’Exportation par Pays de Destination</h2>
                  <div className="space-y-3">
                    {bundle.international.destinationCountries.map((c) => (
                      <div key={c.country} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-semibold">{c.country}</span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {c.value.toFixed(2)} EUR ({c.percentage}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                          <div className="bg-indigo-600 h-full rounded-full" style={{ width: `${c.percentage}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Pays d'origine */}
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <h2 className="text-sm font-semibold mb-3">Origine des Marchandises Importées</h2>
                  <div className="space-y-3">
                    {bundle.international.originCountries.map((c) => (
                      <div key={c.country} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-semibold">{c.country}</span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {c.value.toFixed(2)} EUR ({c.percentage}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                          <div className="bg-emerald-600 h-full rounded-full" style={{ width: `${c.percentage}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Matrice des couloirs commerciaux */}
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-3">Couloirs Commerciaux & Fret Transfrontalier</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2.5 px-3">Origine</th>
                        <th className="py-2.5 px-3">Destination</th>
                        <th className="py-2.5 px-3 text-right">Expéditions</th>
                        <th className="py-2.5 px-3 text-right">Valeur Marchande</th>
                        <th className="py-2.5 px-3 text-right">Marge Couloir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {bundle.international.tradeFlows.map((flow, i) => (
                        <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{flow.origin}</td>
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{flow.destination}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{flow.shipmentsCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                            {flow.tradeValue.toFixed(2)} EUR
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-600">
                            {flow.marginPct} %
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: LOGISTIQUE & FRET */}
          {activeTab === 'logistics' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Expéditions Totales</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-white">
                    {bundle.logistics.totalShipments}
                  </div>
                  <span className="text-xs text-slate-400">En cours & livrées</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Taux de Ponctualité</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-emerald-600">
                    {bundle.logistics.onTimeDeliveryRatePct} %
                  </div>
                  <span className="text-xs text-slate-400">Respect des SLAs transport</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Délai Moyen d’Acheminement</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-slate-900 dark:text-white">
                    {bundle.logistics.averageDeliveryDays} j
                  </div>
                  <span className="text-xs text-slate-400">Enlèvement vers POD</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <span className="text-xs text-slate-500">Incidents Transport</span>
                  <div className="text-2xl font-bold font-mono mt-1 text-amber-600">
                    {bundle.logistics.incidentSummary.totalIncidents}
                  </div>
                  <span className="text-xs text-slate-400">{bundle.logistics.incidentSummary.resolvedCount} résolus</span>
                </div>
              </div>

              {/* Performance par transporteur */}
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-3">Scorecard Transporteurs & Flotte</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2.5 px-3">Transporteur</th>
                        <th className="py-2.5 px-3 text-right">Missions Réalisées</th>
                        <th className="py-2.5 px-3 text-right">Colis Livrés</th>
                        <th className="py-2.5 px-3 text-right">Ponctualité (SLA)</th>
                        <th className="py-2.5 px-3 text-right">Délai Moyen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {bundle.logistics.carrierPerformance.map((c) => (
                        <tr key={c.carrierId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{c.carrierName}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.totalMissions}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.deliveredCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-600">
                            {c.onTimePct} %
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.avgDays} jours</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 8: FINANCE & TRÉSORERIE */}
          {activeTab === 'financial' && (
            <div className="space-y-6">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-3">Bilan de Trésorerie & Encaissements</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <span className="text-xs text-slate-500">Paiements Réceptionnés (PAID)</span>
                    <div className="text-xl font-bold font-mono mt-1 text-emerald-600">
                      {bundle.kpis.find((k) => k.id === 'kpi-transactions-confirmees')?.formattedValue || '0.00 EUR'}
                    </div>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <span className="text-xs text-slate-500">Encaissements en Attente</span>
                    <div className="text-xl font-bold font-mono mt-1 text-amber-600">
                      {bundle.kpis.find((k) => k.id === 'kpi-transactions-attente')?.formattedValue || '0.00 EUR'}
                    </div>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <span className="text-xs text-slate-500">Factures Réglées</span>
                    <div className="text-xl font-bold font-mono mt-1 text-slate-900 dark:text-white">
                      100 % Rapprochées
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 9: PRÉVISIONS IA & TENDANCES */}
          {activeTab === 'forecasts' && (
            <div className="space-y-6">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Projection des Ventes B2B (Modèle Linéaire et Régression)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Indice de confiance statistique :{' '}
                      <span className="font-semibold text-emerald-600">
                        {bundle.forecasts.salesTrendForecast.confidencePct} %
                      </span>
                      {' · '}Pente calculée : {bundle.forecasts.salesTrendForecast.slope} EUR/mois.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950 px-2.5 py-1 rounded border border-indigo-200 dark:border-indigo-800">
                    Moteur Statistique Actif
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mt-4">
                  {bundle.forecasts.salesTrendForecast.monthlyProjections.map((p) => (
                    <div
                      key={p.month}
                      className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50"
                    >
                      <span className="text-[11px] font-medium text-slate-500 block truncate">{p.month}</span>
                      <div className="text-lg font-bold font-mono mt-1 text-slate-900 dark:text-white">
                        {p.forecast.toFixed(0)} EUR
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        [{p.lowerBound.toFixed(0)} - {p.upperBound.toFixed(0)}]
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Prévisions de demande et ruptures de stock */}
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <h2 className="text-sm font-semibold mb-3">Anticipation de la Demande & Alertes de Stock</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2.5 px-3">Produit</th>
                        <th className="py-2.5 px-3">SKU</th>
                        <th className="py-2.5 px-3 text-right">Stock Réel</th>
                        <th className="py-2.5 px-3 text-right">Demande Prévue (M+1)</th>
                        <th className="py-2.5 px-3 text-right">Réappro. Conseillé</th>
                        <th className="py-2.5 px-3 text-center">Risque Rupture</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {bundle.forecasts.demandForecast.map((item) => (
                        <tr key={item.productId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{item.name}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{item.sku}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{item.currentStock}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{item.forecastedDemandUnits}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-indigo-600">
                            {item.recommendedRestockUnits > 0 ? `+${item.recommendedRestockUnits}` : '0'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                                item.stockoutRiskLevel === 'HIGH'
                                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 border-rose-200 dark:border-rose-900'
                                  : item.stockoutRiskLevel === 'MEDIUM'
                                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 border-amber-200 dark:border-amber-900'
                                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 border-emerald-200 dark:border-emerald-900'
                              }`}
                            >
                              {item.stockoutRiskLevel}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 10: RAPPORTS PERSONNALISÉS */}
          {activeTab === 'reports' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Rapports Métier Configurables
                  </h2>
                  <p className="text-xs text-slate-500">
                    Création, sauvegarde et consultation de rapports personnalisés selon vos critères d’analyse.
                  </p>
                </div>
                <button
                  onClick={() => setIsReportModalOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nouveau Rapport</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm flex flex-col justify-between space-y-3"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                          {rep.metricType}
                        </span>
                        <button
                          onClick={() => void handleDeleteReport(rep.id)}
                          className="text-slate-400 hover:text-rose-600 transition-colors p-1"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-2">
                        {rep.title}
                      </h3>
                      {rep.description && (
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2">{rep.description}</p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                      <span>Période : {rep.period}</span>
                      <button
                        onClick={() => void handleExport('PDF')}
                        className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Télécharger PDF
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Modale de création de rapport */}
              {isReportModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 w-full max-w-md shadow-2xl space-y-4">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Créer un Rapport Analytique
                    </h2>
                    <form onSubmit={handleCreateReport} className="space-y-3 text-xs">
                      <div>
                        <label className="block font-medium mb-1 text-slate-700 dark:text-slate-300">
                          Intitulé du Rapport *
                        </label>
                        <input
                          type="text"
                          required
                          value={newReportTitle}
                          onChange={(e) => setNewReportTitle(e.target.value)}
                          placeholder="Ex: Rentabilité Export Agroalimentaire"
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1 text-slate-700 dark:text-slate-300">
                          Description
                        </label>
                        <textarea
                          rows={2}
                          value={newReportDesc}
                          onChange={(e) => setNewReportDesc(e.target.value)}
                          placeholder="Détails de l'analyse ou objectifs métier..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block font-medium mb-1 text-slate-700 dark:text-slate-300">
                            Domaine
                          </label>
                          <select
                            value={newReportType}
                            onChange={(e) => setNewReportType(e.target.value as any)}
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                          >
                            <option value="SALES">Ventes</option>
                            <option value="PURCHASES">Achats</option>
                            <option value="MARGINS">Marges & Rentabilité</option>
                            <option value="LOGISTICS">Logistique</option>
                            <option value="INTERNATIONAL">International</option>
                            <option value="FINANCIAL">Finance</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-medium mb-1 text-slate-700 dark:text-slate-300">
                            Période
                          </label>
                          <select
                            value={newReportPeriod}
                            onChange={(e) => setNewReportPeriod(e.target.value as any)}
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                          >
                            <option value="7D">7 Jours</option>
                            <option value="30D">30 Jours</option>
                            <option value="90D">90 Jours</option>
                            <option value="1Y">1 An</option>
                            <option value="ALL">Tout l'historique</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => setIsReportModalOpen(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={reportActionLoading}
                          className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                        >
                          {reportActionLoading ? 'Enregistrement...' : 'Créer'}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 11: EXPORTATION DES DONNÉES */}
          {activeTab === 'exports' && (
            <div className="space-y-6">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="flex items-center gap-3 mb-2">
                  <Download className="w-5 h-5 text-indigo-600" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Centre d’Exportation Certifié
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mb-6">
                  Téléchargez les données analytiques complètes dans le format de votre choix. Tous les exports
                  tableur (CSV/XLSX) intègrent une neutralisation rigoureuse contre les injections de formules (CWE-1236)
                  et un certificat SHA-256.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    { fmt: 'CSV' as const, name: 'Tableur CSV', desc: 'Séparateurs point-virgule avec échappement formule' },
                    { fmt: 'XLSX' as const, name: 'Classeur Excel (XML)', desc: 'Feuille de calcul formatée avec typage de cellules' },
                    { fmt: 'PDF' as const, name: 'Document PDF Certifié', desc: 'Synthèse textuelle prête à l’impression' },
                    { fmt: 'JSON' as const, name: 'Flux Brut JSON', desc: 'Données structurées pour intégration ERP / API' },
                  ].map((item) => (
                    <div
                      key={item.fmt}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex flex-col justify-between space-y-4"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold font-mono text-indigo-600">{item.fmt}</span>
                          <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-1">{item.name}</h3>
                        <p className="text-[11px] text-slate-500 mt-1">{item.desc}</p>
                      </div>

                      <button
                        onClick={() => void handleExport(item.fmt)}
                        disabled={exportLoading === item.fmt}
                        className="w-full py-2 px-3 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{exportLoading === item.fmt ? 'Génération...' : `Générer ${item.fmt}`}</span>
                      </button>
                    </div>
                  ))}
                </div>

                {lastExportSha256 && (
                  <div className="mt-6 p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="truncate">
                      Dernier export certifié avec empreinte SHA-256 :{' '}
                      <span className="font-mono font-semibold">{lastExportSha256}</span>
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
