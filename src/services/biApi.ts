// ============================================================================
// TRADELINK V6.0 / V6.2 — CLIENT API POUR LE CENTRE BUSINESS INTELLIGENCE
// Connecteur frontend standardisé pour l'accès aux indicateurs, analyses et exports
// ============================================================================

import type {
  BiPeriod,
  BiOverviewBundle,
  BiCommercialAnalysis,
  BiInternationalAnalysis,
  BiMarginAnalysis,
  BiLogisticsPerformance,
  BiPredictiveForecast,
  BiCustomReport,
} from '../types';
import { requestData } from './catalogApi';

export interface BiExportResult {
  fileName: string;
  content: string;
  mimeType: string;
  sha256: string;
}

export const biApi = {
  getOverview(period: BiPeriod = '30D'): Promise<BiOverviewBundle> {
    return requestData<BiOverviewBundle>(`/api/v1/analytics/bi/overview?period=${encodeURIComponent(period)}`);
  },

  getCommercial(): Promise<BiCommercialAnalysis> {
    return requestData<BiCommercialAnalysis>('/api/v1/analytics/bi/commercial');
  },

  getInternational(): Promise<BiInternationalAnalysis> {
    return requestData<BiInternationalAnalysis>('/api/v1/analytics/bi/international');
  },

  getMargins(): Promise<BiMarginAnalysis> {
    return requestData<BiMarginAnalysis>('/api/v1/analytics/bi/margins');
  },

  getLogistics(): Promise<BiLogisticsPerformance> {
    return requestData<BiLogisticsPerformance>('/api/v1/analytics/bi/logistics');
  },

  getForecasts(): Promise<BiPredictiveForecast> {
    return requestData<BiPredictiveForecast>('/api/v1/analytics/bi/forecasts');
  },

  listReports(): Promise<BiCustomReport[]> {
    return requestData<BiCustomReport[]>('/api/v1/analytics/bi/reports');
  },

  createReport(report: Omit<BiCustomReport, 'id' | 'createdAt' | 'updatedAt' | 'createdByUserId'>): Promise<BiCustomReport> {
    return requestData<BiCustomReport>('/api/v1/analytics/bi/reports', {
      method: 'POST',
      body: JSON.stringify(report),
    });
  },

  updateReport(id: string, updates: Partial<BiCustomReport>): Promise<BiCustomReport> {
    return requestData<BiCustomReport>(`/api/v1/analytics/bi/reports/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  deleteReport(id: string): Promise<{ success: boolean }> {
    return requestData<{ success: boolean }>(`/api/v1/analytics/bi/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  exportData(format: 'CSV' | 'XLSX' | 'JSON' | 'PDF', period: BiPeriod = '30D'): Promise<BiExportResult> {
    return requestData<BiExportResult>(`/api/v1/analytics/bi/export?format=${format}&period=${encodeURIComponent(period)}`);
  },
};
