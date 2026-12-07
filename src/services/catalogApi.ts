import { buildAuthHeaders, getAuthToken } from './authTokenStorage';
import type {
  AuditLogRecord,
  ProductCategoryRecord,
  ProductItem,
  StockMovementRecord,
} from '../types';
import type {
  BulkImportResult,
  CatalogFilterCriteria,
  CatalogSearchResult,
} from './catalogEngine';

type ApiEnvelope = {
  data?: unknown;
  error?: { code?: string; message?: string };
  message?: string;
};

export interface CatalogProductSubmission {
  product: ProductItem;
  missingFields: string[];
}

export class CatalogApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'CatalogApiError';
  }
}

export async function requestData<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = buildAuthHeaders(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !getAuthToken()) {
    const csrf = await requestData<{ csrfToken: string }>('/api/v1/auth/csrf-token');
    headers.set('X-CSRF-Token', csrf.csrfToken);
  }

  const response = await fetch(path, {
    ...init,
    method,
    headers,
    credentials: 'include',
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new CatalogApiError('Le serveur a retourné une réponse illisible.', response.status);
  }
  if (!payload || typeof payload !== 'object') {
    throw new CatalogApiError('Le serveur a retourné une réponse invalide.', response.status);
  }
  const envelope = payload as ApiEnvelope;
  if (!response.ok) {
    throw new CatalogApiError(
      envelope.error?.message || envelope.message || `Échec de la requête (${response.status}).`,
      response.status,
      envelope.error?.code
    );
  }
  if (!('data' in envelope)) {
    throw new CatalogApiError('La réponse du serveur ne contient pas de données.', response.status);
  }
  return envelope.data as T;
}

function queryString(criteria: CatalogFilterCriteria): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value === undefined || value === null || value === '') continue;
    if (typeof value === 'object') {
      if (key === 'attributes') {
        for (const [attributeKey, attributeValue] of Object.entries(value as Record<string, string>)) {
          query.set(`attribute.${attributeKey}`, attributeValue);
        }
      }
      continue;
    }
    query.set(key, String(value));
  }
  return query.toString();
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}

export const catalogApi = {
  listProducts(criteria: CatalogFilterCriteria = {}): Promise<CatalogSearchResult> {
    const query = queryString({ page: 1, limit: 20, ...criteria });
    return requestData(`/api/v1/catalog/products?${query}`);
  },

  listCategories(includeInactive = false): Promise<ProductCategoryRecord[]> {
    return requestData(`/api/v1/catalog/categories${includeInactive ? '?includeInactive=true' : ''}`);
  },

  getProduct(id: string): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}`);
  },

  getProductHistory(id: string): Promise<AuditLogRecord[]> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/history`);
  },

  getCategoryHistory(id: string): Promise<AuditLogRecord[]> {
    return requestData(`/api/v1/catalog/categories/${encodeURIComponent(id)}/history`);
  },

  renewProduct(id: string, expiresAt?: string): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/renew`, {
      method: 'PUT',
      body: jsonBody(expiresAt ? { expiresAt } : {}),
    });
  },

  createProduct(payload: Partial<ProductItem>): Promise<ProductItem> {
    return requestData('/api/v1/catalog/products', { method: 'POST', body: jsonBody(payload) });
  },

  updateProduct(id: string, payload: Partial<ProductItem>): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: jsonBody(payload),
    });
  },

  quickUpdateProduct(id: string, payload: { stockAvailable?: number; unitPrice?: string }): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/quick-update`, {
      method: 'PUT',
      body: jsonBody(payload),
    });
  },

  submitProduct(id: string): Promise<CatalogProductSubmission> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/submit`, { method: 'POST' });
  },

  moderateProduct(id: string, action: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES', reason?: string): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/moderate`, {
      method: 'PUT',
      body: jsonBody({ action, reason }),
    });
  },

  suspendProduct(id: string, reason: string): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/suspend`, {
      method: 'PUT',
      body: jsonBody({ reason }),
    });
  },

  archiveProduct(id: string): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/archive`, { method: 'PUT' });
  },

  restoreProduct(id: string): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/restore`, { method: 'PUT' });
  },

  reactivateProduct(id: string): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/reactivate`, { method: 'PUT' });
  },

  reportProduct(id: string, reason: string): Promise<ProductItem> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}/report`, {
      method: 'POST',
      body: jsonBody({ reason }),
    });
  },

  deleteProduct(id: string): Promise<{ success: boolean; message: string }> {
    return requestData(`/api/v1/catalog/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  createCategory(payload: Partial<ProductCategoryRecord>): Promise<ProductCategoryRecord> {
    return requestData('/api/v1/catalog/categories', { method: 'POST', body: jsonBody(payload) });
  },

  updateCategory(id: string, payload: Partial<ProductCategoryRecord>): Promise<ProductCategoryRecord> {
    return requestData(`/api/v1/catalog/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: jsonBody(payload),
    });
  },

  archiveCategory(id: string): Promise<ProductCategoryRecord> {
    return requestData(`/api/v1/catalog/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  restoreCategory(id: string): Promise<ProductCategoryRecord> {
    return requestData(`/api/v1/catalog/categories/${encodeURIComponent(id)}/restore`, { method: 'PUT' });
  },

  importProducts(items: Partial<ProductItem>[]): Promise<BulkImportResult> {
    return requestData('/api/v1/catalog/products/bulk-import', {
      method: 'POST',
      body: jsonBody({ items }),
    });
  },

  toggleFavorite(id: string): Promise<{ isFavorite: boolean; totalFavorites: number }> {
    return requestData(`/api/v1/catalog/favorites/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
      body: jsonBody({}),
    });
  },

  listFavorites(): Promise<ProductItem[]> {
    return requestData('/api/v1/catalog/favorites');
  },
};

export const supplierStorefrontApi = {
  listPublicSuppliers(params?: {
    search?: string;
    country?: string;
    sector?: string;
    verifiedOnly?: boolean;
    page?: number;
    limit?: number;
  }): Promise<{
    suppliers: import('../types').SupplierPublicProfileSummary[];
    total: number;
    page: number;
    totalPages: number;
    countries: string[];
    sectors: string[];
  }> {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.country) query.set('country', params.country);
    if (params?.sector) query.set('sector', params.sector);
    if (params?.verifiedOnly) query.set('verifiedOnly', 'true');
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return requestData(`/api/v1/public/suppliers${qs ? `?${qs}` : ''}`);
  },

  getPublicSupplier(idOrSlug: string): Promise<{
    supplier: import('../types').SupplierPublicProfileSummary;
    offers: ProductItem[];
  }> {
    return requestData(`/api/v1/public/suppliers/${encodeURIComponent(idOrSlug)}`);
  },

  getOwnStorefront(): Promise<import('../types').SupplierStorefrontRecord> {
    return requestData('/api/v1/supplier/storefront');
  },

  updateOwnStorefront(
    payload: Partial<import('../types').SupplierStorefrontRecord>
  ): Promise<import('../types').SupplierStorefrontRecord> {
    return requestData('/api/v1/supplier/storefront', {
      method: 'PUT',
      body: jsonBody(payload),
    });
  },

  getDashboardSummary(): Promise<import('../types').SupplierDashboardSummary> {
    return requestData('/api/v1/supplier/dashboard-summary');
  },
};

export const globalSearchApi = {
  autocomplete(q: string, limit = 8): Promise<import('../types').AutocompleteSuggestion[]> {
    const query = new URLSearchParams({ q, limit: String(limit) });
    return requestData(`/api/v1/search/autocomplete?${query.toString()}`);
  },

  search(params: {
    q: string;
    domain?: string;
    page?: number;
    limit?: number;
  }): Promise<import('../types').GlobalSearchResponse> {
    const query = new URLSearchParams({ q: params.q });
    if (params.domain) query.set('domain', params.domain);
    if (params.page) query.set('page', String(params.page));
    if (params.limit) query.set('limit', String(params.limit));
    return requestData(`/api/v1/search?${query.toString()}`);
  },
};

export const stockApi = {
  listMovements(): Promise<StockMovementRecord[]> {
    return requestData('/api/v1/stocks/movements');
  },

  recordInbound(payload: {
    productId: string;
    quantity: number;
    reason: string;
    referenceDocument?: string;
    batchNumber?: string;
  }): Promise<StockMovementRecord> {
    return requestData('/api/v1/stocks/inbound', { method: 'POST', body: jsonBody(payload) });
  },

  adjust(payload: {
    productId: string;
    deltaAvailable?: number;
    newStockAvailable?: number;
    reason: string;
    movementType?: StockMovementRecord['movementType'];
    referenceDocument?: string;
    batchNumber?: string;
  }): Promise<StockMovementRecord> {
    return requestData('/api/v1/stocks/adjust', { method: 'POST', body: jsonBody(payload) });
  },
};
