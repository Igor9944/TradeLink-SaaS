import { requestData } from './catalogApi';
import type {
  InstitutionalPageSlug,
  InstitutionalPageStatus,
  InstitutionalSectionRecord,
  LocalizedText,
  OfficialLocale,
  PublicContactInquiryRecord,
  PublicContactStatus,
  PublicContactSubject,
  PublicEditorialPageRecord,
} from '../types';

export interface PublicContactSubmitPayload {
  fullName: string;
  companyName: string;
  registrationNumber: string;
  email: string;
  phone: string;
  locale: OfficialLocale;
  subject: PublicContactSubject;
  message: string;
}

export interface PublicContactSubmitResult {
  inquiry: PublicContactInquiryRecord;
  referenceCode: string;
  replayed: boolean;
}

export interface EditorialPageUpdatePayload {
  title: LocalizedText;
  subtitle: LocalizedText;
  badge: LocalizedText;
  seoTitle: LocalizedText;
  seoDescription: LocalizedText;
  sections: InstitutionalSectionRecord[];
  primaryCtaLabel?: LocalizedText | null;
  primaryCtaHref?: string | null;
  secondaryCtaLabel?: LocalizedText | null;
  secondaryCtaHref?: string | null;
}

export interface AdminInquiriesQuery {
  status?: PublicContactStatus;
  subject?: PublicContactSubject;
  assignedToUserId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface AdminInquiriesPageResult {
  items: PublicContactInquiryRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminInquiryUpdatePayload {
  status?: PublicContactStatus;
  assignedToUserId?: string | null;
  claimSelf?: boolean;
  resolutionNote?: string | null;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    qs.set(key, String(value));
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : '';
}

export function generateContactIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `cnt-${crypto.randomUUID()}`;
  }
  return `cnt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const institutionalApi = {
  listPublicPages(search?: string): Promise<{ pages: PublicEditorialPageRecord[]; total: number }> {
    return requestData(`/api/v1/public/institutional/pages${buildQuery({ search })}`);
  },

  async getPublicPage(slug: InstitutionalPageSlug): Promise<PublicEditorialPageRecord> {
    const res = await requestData<{ page: PublicEditorialPageRecord }>(
      `/api/v1/public/institutional/pages/${encodeURIComponent(slug)}`
    );
    return res.page;
  },

  submitContactInquiry(
    payload: PublicContactSubmitPayload,
    idempotencyKey?: string
  ): Promise<PublicContactSubmitResult> {
    return requestData('/api/v1/public/contact', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  },

  adminListPages(filters?: {
    status?: InstitutionalPageStatus;
    search?: string;
  }): Promise<{ pages: PublicEditorialPageRecord[]; total: number }> {
    return requestData(
      `/api/v1/admin/institutional/pages${buildQuery({
        status: filters?.status,
        search: filters?.search,
      })}`
    );
  },

  async adminGetPage(slug: InstitutionalPageSlug): Promise<PublicEditorialPageRecord> {
    const res = await requestData<{ page: PublicEditorialPageRecord }>(
      `/api/v1/admin/institutional/pages/${encodeURIComponent(slug)}`
    );
    return res.page;
  },

  async adminUpdatePage(
    slug: InstitutionalPageSlug,
    payload: EditorialPageUpdatePayload
  ): Promise<PublicEditorialPageRecord> {
    const res = await requestData<{ page: PublicEditorialPageRecord }>(
      `/api/v1/admin/institutional/pages/${encodeURIComponent(slug)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    return res.page;
  },

  async adminTransitionPageStatus(
    slug: InstitutionalPageSlug,
    action: 'publish' | 'archive' | 'draft'
  ): Promise<PublicEditorialPageRecord> {
    const res = await requestData<{ page: PublicEditorialPageRecord }>(
      `/api/v1/admin/institutional/pages/${encodeURIComponent(slug)}/${action}`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
    return res.page;
  },

  adminListInquiries(filters: AdminInquiriesQuery = {}): Promise<AdminInquiriesPageResult> {
    return requestData(
      `/api/v1/admin/institutional/inquiries${buildQuery({
        status: filters.status,
        subject: filters.subject,
        assignedToUserId: filters.assignedToUserId,
        search: filters.search,
        page: filters.page,
        limit: filters.limit,
      })}`
    );
  },

  async adminUpdateInquiry(
    id: string,
    payload: AdminInquiryUpdatePayload
  ): Promise<PublicContactInquiryRecord> {
    const res = await requestData<{ inquiry: PublicContactInquiryRecord }>(
      `/api/v1/admin/institutional/inquiries/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
    return res.inquiry;
  },
};
