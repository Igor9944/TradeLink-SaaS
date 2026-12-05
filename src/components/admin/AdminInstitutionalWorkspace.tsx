import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Archive,
  CheckCircle2,
  Edit3,
  FileText,
  Globe,
  Inbox,
  RefreshCw,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { Badge, Button, Card, Input, Modal, SearchBar } from '../ui/DesignSystem';
import { institutionalApi } from '../../services/institutionalApi';
import { requestData } from '../../services/catalogApi';
import type {
  InstitutionalPageSlug,
  InstitutionalPageStatus,
  OfficialLocale,
  PublicContactInquiryRecord,
  PublicContactStatus,
  PublicContactSubject,
  PublicEditorialPageRecord,
  UserRoleCode,
} from '../../types';

interface AssignableStaffAccount {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRoleCode;
  isSuspended?: boolean;
}

const CONTACT_SUBJECT_OPTIONS: PublicContactSubject[] = [
  'GENERAL',
  'COMMERCIAL',
  'LOGISTICS',
  'PARTNERSHIP',
  'COMPLIANCE',
];

const CONTACT_STATUS_OPTIONS: PublicContactStatus[] = [
  'NEW',
  'IN_REVIEW',
  'RESPONDED',
  'ARCHIVED',
];

function pageStatusVariant(status: InstitutionalPageStatus): 'success' | 'warning' | 'neutral' {
  if (status === 'PUBLISHED') return 'success';
  if (status === 'DRAFT') return 'warning';
  return 'neutral';
}

function inquiryStatusVariant(status: PublicContactStatus): 'orange' | 'info' | 'success' | 'neutral' {
  if (status === 'NEW') return 'orange';
  if (status === 'IN_REVIEW') return 'info';
  if (status === 'RESPONDED') return 'success';
  return 'neutral';
}

export const AdminInstitutionalWorkspace: React.FC<{
  mode?: 'admin' | 'support';
}> = ({ mode = 'admin' }) => {
  const { locale, currentUser, notifyToast } = useApp();
  const { t } = useTranslation();
  const officialLocale: OfficialLocale = locale === 'en' || locale === 'ar' ? locale : 'fr';

  const isAdminMode = mode === 'admin';
  const [activeTab, setActiveTab] = useState<'pages' | 'inquiries'>(isAdminMode ? 'pages' : 'inquiries');

  // Pages state
  const [pages, setPages] = useState<PublicEditorialPageRecord[]>([]);
  const [pagesLoading, setPagesLoading] = useState<boolean>(isAdminMode);
  const [pagesError, setPagesError] = useState<string>('');
  const [pageSearch, setPageSearch] = useState<string>('');
  const [pageStatusFilter, setPageStatusFilter] = useState<'ALL' | InstitutionalPageStatus>('ALL');
  const [statusBusySlug, setStatusBusySlug] = useState<string | null>(null);

  // Page editor modal state
  const [editingPage, setEditingPage] = useState<PublicEditorialPageRecord | null>(null);
  const [editLocale, setEditLocale] = useState<OfficialLocale>('fr');
  const [savingPage, setSavingPage] = useState<boolean>(false);

  // Inquiries state
  const [inquiries, setInquiries] = useState<PublicContactInquiryRecord[]>([]);
  const [inquiriesTotal, setInquiriesTotal] = useState<number>(0);
  const [inquiriesPage, setInquiriesPage] = useState<number>(1);
  const [inquiriesTotalPages, setInquiriesTotalPages] = useState<number>(1);
  const [inquiriesLoading, setInquiriesLoading] = useState<boolean>(false);
  const [inquiriesError, setInquiriesError] = useState<string>('');
  const [inquirySearch, setInquirySearch] = useState<string>('');
  const [inquiryStatusFilter, setInquiryStatusFilter] = useState<'ALL' | PublicContactStatus>('ALL');
  const [inquirySubjectFilter, setInquirySubjectFilter] = useState<'ALL' | PublicContactSubject>('ALL');
  const [staffAccounts, setStaffAccounts] = useState<AssignableStaffAccount[]>([]);

  // Inquiry detail modal state
  const [selectedInquiry, setSelectedInquiry] = useState<PublicContactInquiryRecord | null>(null);
  const [inquiryNextStatus, setInquiryNextStatus] = useState<PublicContactStatus>('IN_REVIEW');
  const [inquiryNextAssignee, setInquiryNextAssignee] = useState<string>('');
  const [inquiryResolutionNote, setInquiryResolutionNote] = useState<string>('');
  const [savingInquiry, setSavingInquiry] = useState<boolean>(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const loadPages = useCallback(async () => {
    if (!isAdminMode) return;
    setPagesLoading(true);
    setPagesError('');
    try {
      const res = await institutionalApi.adminListPages({
        status: pageStatusFilter === 'ALL' ? undefined : pageStatusFilter,
        search: pageSearch.trim() || undefined,
      });
      setPages(res.pages);
    } catch (cause: unknown) {
      setPagesError(cause instanceof Error ? cause.message : t('public_site.states.error_body'));
    } finally {
      setPagesLoading(false);
    }
  }, [isAdminMode, pageSearch, pageStatusFilter, t]);

  const loadInquiries = useCallback(async () => {
    setInquiriesLoading(true);
    setInquiriesError('');
    try {
      const res = await institutionalApi.adminListInquiries({
        search: inquirySearch.trim() || undefined,
        status: inquiryStatusFilter === 'ALL' ? undefined : inquiryStatusFilter,
        subject: inquirySubjectFilter === 'ALL' ? undefined : inquirySubjectFilter,
        page: inquiriesPage,
        limit: 10,
      });
      setInquiries(res.items);
      setInquiriesTotal(res.total);
      setInquiriesTotalPages(Math.max(1, res.totalPages));
    } catch (cause: unknown) {
      setInquiriesError(cause instanceof Error ? cause.message : t('public_site.states.error_body'));
    } finally {
      setInquiriesLoading(false);
    }
  }, [inquirySearch, inquiryStatusFilter, inquirySubjectFilter, inquiriesPage, t]);

  useEffect(() => {
    if (activeTab === 'pages' && isAdminMode) {
      void loadPages();
    }
  }, [activeTab, isAdminMode, loadPages]);

  useEffect(() => {
    if (activeTab === 'inquiries') {
      void loadInquiries();
    }
  }, [activeTab, loadInquiries]);

  useEffect(() => {
    if (!isAdminMode) return;
    let cancelled = false;
    requestData<AssignableStaffAccount[]>('/api/v1/users')
      .then((accounts) => {
        if (cancelled) return;
        setStaffAccounts(
          accounts.filter((a) => (a.role === 'ADMIN' || a.role === 'SUPPORT') && !a.isSuspended)
        );
      })
      .catch(() => {
        if (!cancelled) setStaffAccounts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdminMode]);

  const handleTransitionPage = async (slug: InstitutionalPageSlug, action: 'publish' | 'archive' | 'draft') => {
    setStatusBusySlug(slug);
    try {
      const updated = await institutionalApi.adminTransitionPageStatus(slug, action);
      setPages((prev) => prev.map((p) => (p.slug === slug ? updated : p)));
      notifyToast(
        t('admin_institutional.pages.status_toast', {
          status: t(`admin_institutional.statuses.${updated.status}`),
        }),
        'success'
      );
    } catch (cause: unknown) {
      notifyToast(cause instanceof Error ? cause.message : t('public_site.states.error_body'), 'error');
    } finally {
      setStatusBusySlug(null);
    }
  };

  const handleSaveEditedPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPage) return;
    setSavingPage(true);
    try {
      const saved = await institutionalApi.adminUpdatePage(editingPage.slug, {
        badge: editingPage.badge,
        title: editingPage.title,
        subtitle: editingPage.subtitle,
        seoTitle: editingPage.seoTitle,
        seoDescription: editingPage.seoDescription,
        sections: editingPage.sections,
        primaryCtaLabel: editingPage.primaryCtaLabel,
        primaryCtaHref: editingPage.primaryCtaHref,
        secondaryCtaLabel: editingPage.secondaryCtaLabel,
        secondaryCtaHref: editingPage.secondaryCtaHref,
      });
      setPages((prev) => prev.map((p) => (p.slug === saved.slug ? saved : p)));
      notifyToast(t('admin_institutional.pages.saved_toast', { version: saved.version }), 'success');
      setEditingPage(null);
    } catch (cause: unknown) {
      notifyToast(cause instanceof Error ? cause.message : t('public_site.states.error_body'), 'error');
    } finally {
      setSavingPage(false);
    }
  };

  const openInquiryModal = (inq: PublicContactInquiryRecord) => {
    setSelectedInquiry(inq);
    setInquiryNextStatus(inq.status);
    setInquiryNextAssignee(inq.assignedToUserId || '');
    setInquiryResolutionNote(inq.resolutionNote || '');
  };

  const handleClaimInquirySelf = async (inq: PublicContactInquiryRecord) => {
    setClaimingId(inq.id);
    try {
      const updated = await institutionalApi.adminUpdateInquiry(inq.id, {
        claimSelf: true,
        status: inq.status === 'NEW' ? 'IN_REVIEW' : inq.status,
      });
      setInquiries((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      notifyToast(
        t('admin_institutional.inquiries.updated_toast', { reference: updated.referenceCode }),
        'success'
      );
    } catch (cause: unknown) {
      notifyToast(cause instanceof Error ? cause.message : t('public_site.states.error_body'), 'error');
    } finally {
      setClaimingId(null);
    }
  };

  const handleSaveInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInquiry) return;
    if (inquiryNextStatus === 'RESPONDED' && inquiryResolutionNote.trim().length < 5) {
      notifyToast(t('admin_institutional.inquiries.resolution_placeholder'), 'warning');
      return;
    }
    setSavingInquiry(true);
    try {
      const payload: {
        status: PublicContactStatus;
        assignedToUserId?: string | null;
        resolutionNote?: string | null;
      } = {
        status: inquiryNextStatus,
        resolutionNote: inquiryResolutionNote.trim() || null,
      };
      if (isAdminMode) {
        payload.assignedToUserId = inquiryNextAssignee || null;
      }
      const updated = await institutionalApi.adminUpdateInquiry(selectedInquiry.id, payload);
      setInquiries((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      notifyToast(
        t('admin_institutional.inquiries.updated_toast', { reference: updated.referenceCode }),
        'success'
      );
      setSelectedInquiry(null);
    } catch (cause: unknown) {
      notifyToast(cause instanceof Error ? cause.message : t('public_site.states.error_body'), 'error');
    } finally {
      setSavingInquiry(false);
    }
  };

  const updateLocalizedPageField = (
    field: 'badge' | 'title' | 'subtitle' | 'seoTitle' | 'seoDescription',
    value: string
  ) => {
    setEditingPage((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [field]: {
          ...prev[field],
          [editLocale]: value,
        },
      };
    });
  };

  const updateSectionLocalizedField = (
    sectionId: string,
    field: 'heading' | 'body',
    value: string
  ) => {
    setEditingPage((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        sections: prev.sections.map((sec) =>
          sec.id === sectionId
            ? {
                ...sec,
                [field]: {
                  ...sec[field],
                  [editLocale]: value,
                },
              }
            : sec
        ),
      };
    });
  };

  const formatAssignee = (assignedToUserId?: string | null): string => {
    if (!assignedToUserId) return t('admin_institutional.inquiries.unassigned');
    if (assignedToUserId === currentUser.id) return t('admin_institutional.inquiries.assigned_to_me');
    const staff = staffAccounts.find((s) => s.userId === assignedToUserId);
    return staff ? `${staff.firstName} ${staff.lastName}` : assignedToUserId;
  };

  return (
    <div className="space-y-6">
      <Card
        title={t('admin_institutional.title')}
        subtitle={t('admin_institutional.subtitle')}
        action={
          <div className="flex flex-wrap gap-2">
            {isAdminMode && (
              <Button
                size="sm"
                variant={activeTab === 'pages' ? 'primary' : 'secondary'}
                onClick={() => setActiveTab('pages')}
              >
                <Globe className="w-4 h-4" />
                {t('admin_institutional.subtabs.pages')}
              </Button>
            )}
            <Button
              size="sm"
              variant={activeTab === 'inquiries' ? 'primary' : 'secondary'}
              onClick={() => setActiveTab('inquiries')}
            >
              <Inbox className="w-4 h-4" />
              {t('admin_institutional.subtabs.inquiries')}
            </Button>
          </div>
        }
      >
        {/* ONGLET 1 : PAGES INSTITUTIONNELLES (ADMIN UNIQUEMENT) */}
        {activeTab === 'pages' && isAdminMode && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="w-full sm:w-80">
                <SearchBar
                  value={pageSearch}
                  onChange={setPageSearch}
                  placeholder={t('admin_institutional.pages.search_placeholder')}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={pageStatusFilter}
                  onChange={(e) => setPageStatusFilter(e.target.value as 'ALL' | InstitutionalPageStatus)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-bold"
                >
                  <option value="ALL">{t('admin_institutional.pages.all_statuses')}</option>
                  <option value="PUBLISHED">{t('admin_institutional.statuses.PUBLISHED')}</option>
                  <option value="DRAFT">{t('admin_institutional.statuses.DRAFT')}</option>
                  <option value="ARCHIVED">{t('admin_institutional.statuses.ARCHIVED')}</option>
                </select>
                <Button size="sm" variant="secondary" onClick={() => void loadPages()} disabled={pagesLoading}>
                  <RefreshCw className={`w-4 h-4 ${pagesLoading ? 'animate-spin' : ''}`} />
                </Button>
              </div>
            </div>

            {pagesError && (
              <div role="alert" className="p-3 rounded-xl border border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
                {pagesError}
              </div>
            )}

            {pagesLoading ? (
              <div role="status" className="py-10 text-center text-slate-500">
                {t('public_site.states.loading')}
              </div>
            ) : pages.length === 0 ? (
              <div className="py-10 text-center text-slate-500">{t('admin_institutional.pages.empty')}</div>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 dark:border-teal-800">
                  <table className="w-full text-start border-collapse">
                    <thead className="bg-slate-50 dark:bg-[#071E22] text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="p-3 text-start">{t('admin_institutional.pages.slug')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.pages.title_col')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.pages.status')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.pages.version')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.pages.updated_at')}</th>
                        <th className="p-3 text-end">{t('admin_institutional.pages.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-teal-900/60">
                      {pages.map((p) => {
                        const busy = statusBusySlug === p.slug;
                        const homeProtected = p.slug === 'home';
                        return (
                          <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-teal-900/20">
                            <td className="p-3 font-mono font-bold text-[#E85D22]" dir="ltr">
                              /{p.slug === 'home' ? '' : p.slug}
                            </td>
                            <td className="p-3 font-semibold text-slate-900 dark:text-white">
                              {p.title[officialLocale] || p.title.fr}
                            </td>
                            <td className="p-3">
                              <Badge variant={pageStatusVariant(p.status)}>
                                {t(`admin_institutional.statuses.${p.status}`)}
                              </Badge>
                            </td>
                            <td className="p-3 font-mono" dir="ltr">
                              v{p.version}
                            </td>
                            <td className="p-3 text-slate-500 font-mono" dir="ltr">
                              {p.updatedAt.slice(0, 16).replace('T', ' ')}
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setEditLocale(officialLocale);
                                    setEditingPage(JSON.parse(JSON.stringify(p)));
                                  }}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  {t('admin_institutional.pages.edit')}
                                </Button>
                                {p.status !== 'PUBLISHED' && (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    disabled={busy}
                                    onClick={() => void handleTransitionPage(p.slug, 'publish')}
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                    {t('admin_institutional.pages.publish')}
                                  </Button>
                                )}
                                {p.status !== 'DRAFT' && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => void handleTransitionPage(p.slug, 'draft')}
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    {t('admin_institutional.pages.set_draft')}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="danger"
                                  disabled={busy || homeProtected || p.status === 'ARCHIVED'}
                                  title={homeProtected ? t('admin_institutional.pages.home_protected') : undefined}
                                  onClick={() => void handleTransitionPage(p.slug, 'archive')}
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                  {t('admin_institutional.pages.archive')}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="md:hidden space-y-3">
                  {pages.map((p) => {
                    const busy = statusBusySlug === p.slug;
                    const homeProtected = p.slug === 'home';
                    return (
                      <div
                        key={p.id}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#E85D22]" dir="ltr">
                            /{p.slug === 'home' ? '' : p.slug}
                          </span>
                          <Badge variant={pageStatusVariant(p.status)}>
                            {t(`admin_institutional.statuses.${p.status}`)}
                          </Badge>
                        </div>
                        <p className="font-bold text-sm text-slate-900 dark:text-white">
                          {p.title[officialLocale] || p.title.fr}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setEditLocale(officialLocale);
                              setEditingPage(JSON.parse(JSON.stringify(p)));
                            }}
                          >
                            {t('admin_institutional.pages.edit')}
                          </Button>
                          {p.status !== 'PUBLISHED' && (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busy}
                              onClick={() => void handleTransitionPage(p.slug, 'publish')}
                            >
                              {t('admin_institutional.pages.publish')}
                            </Button>
                          )}
                          {!homeProtected && p.status !== 'ARCHIVED' && (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busy}
                              onClick={() => void handleTransitionPage(p.slug, 'archive')}
                            >
                              {t('admin_institutional.pages.archive')}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* ONGLET 2 : DEMANDES DE CONTACT PUBLIQUES (ADMIN & SUPPORT) */}
        {activeTab === 'inquiries' && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="w-full sm:w-80">
                <SearchBar
                  value={inquirySearch}
                  onChange={(val) => {
                    setInquirySearch(val);
                    setInquiriesPage(1);
                  }}
                  placeholder={t('admin_institutional.inquiries.search_placeholder')}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={inquiryStatusFilter}
                  onChange={(e) => {
                    setInquiryStatusFilter(e.target.value as 'ALL' | PublicContactStatus);
                    setInquiriesPage(1);
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-bold"
                >
                  <option value="ALL">{t('admin_institutional.inquiries.all_statuses')}</option>
                  {CONTACT_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {t(`admin_institutional.statuses.${st}`)}
                    </option>
                  ))}
                </select>

                <select
                  value={inquirySubjectFilter}
                  onChange={(e) => {
                    setInquirySubjectFilter(e.target.value as 'ALL' | PublicContactSubject);
                    setInquiriesPage(1);
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-bold"
                >
                  <option value="ALL">{t('admin_institutional.inquiries.all_subjects')}</option>
                  {CONTACT_SUBJECT_OPTIONS.map((subj) => (
                    <option key={subj} value={subj}>
                      {t(`public_site.contact.subjects.${subj}`)}
                    </option>
                  ))}
                </select>

                <Button size="sm" variant="secondary" onClick={() => void loadInquiries()} disabled={inquiriesLoading}>
                  <RefreshCw className={`w-4 h-4 ${inquiriesLoading ? 'animate-spin' : ''}`} />
                </Button>
              </div>
            </div>

            {inquiriesError && (
              <div role="alert" className="p-3 rounded-xl border border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
                {inquiriesError}
              </div>
            )}

            {inquiriesLoading ? (
              <div role="status" className="py-10 text-center text-slate-500">
                {t('public_site.states.loading')}
              </div>
            ) : inquiries.length === 0 ? (
              <div className="py-10 text-center text-slate-500">{t('admin_institutional.inquiries.empty')}</div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 dark:border-teal-800">
                  <table className="w-full text-start border-collapse">
                    <thead className="bg-slate-50 dark:bg-[#071E22] text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="p-3 text-start">{t('admin_institutional.inquiries.reference')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.inquiries.company')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.inquiries.contact')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.inquiries.subject')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.inquiries.status')}</th>
                        <th className="p-3 text-start">{t('admin_institutional.inquiries.assignee')}</th>
                        <th className="p-3 text-end">{t('admin_institutional.pages.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-teal-900/60">
                      {inquiries.map((inq) => (
                        <tr key={inq.id} className="hover:bg-slate-50/70 dark:hover:bg-teal-900/20">
                          <td className="p-3 font-mono font-bold text-[#E85D22]" dir="ltr">
                            {inq.referenceCode}
                          </td>
                          <td className="p-3">
                            <p className="font-bold text-slate-900 dark:text-white">{inq.companyName}</p>
                            <p className="text-[11px] font-mono text-slate-400" dir="ltr">
                              {inq.registrationNumber}
                            </p>
                          </td>
                          <td className="p-3">
                            <p className="font-semibold text-slate-800 dark:text-slate-200">{inq.fullName}</p>
                            <p className="text-[11px] font-mono text-slate-400" dir="ltr">
                              {inq.email}
                            </p>
                          </td>
                          <td className="p-3">{t(`public_site.contact.subjects.${inq.subject}`)}</td>
                          <td className="p-3">
                            <Badge variant={inquiryStatusVariant(inq.status)}>
                              {t(`admin_institutional.statuses.${inq.status}`)}
                            </Badge>
                          </td>
                          <td className="p-3 text-slate-600 dark:text-slate-300">
                            {formatAssignee(inq.assignedToUserId)}
                          </td>
                          <td className="p-3">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {!inq.assignedToUserId && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={claimingId === inq.id}
                                  onClick={() => void handleClaimInquirySelf(inq)}
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  {t('admin_institutional.inquiries.claim_self')}
                                </Button>
                              )}
                              <Button size="sm" variant="primary" onClick={() => openInquiryModal(inq)}>
                                {t('admin_institutional.inquiries.manage')}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="md:hidden space-y-3">
                  {inquiries.map((inq) => (
                    <div
                      key={inq.id}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#E85D22]" dir="ltr">
                          {inq.referenceCode}
                        </span>
                        <Badge variant={inquiryStatusVariant(inq.status)}>
                          {t(`admin_institutional.statuses.${inq.status}`)}
                        </Badge>
                      </div>
                      <div>
                        <p className="font-bold text-sm text-slate-900 dark:text-white">{inq.companyName}</p>
                        <p className="text-slate-500">
                          {inq.fullName} · <span dir="ltr">{inq.email}</span>
                        </p>
                      </div>
                      <p className="text-slate-500">{t(`public_site.contact.subjects.${inq.subject}`)}</p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {!inq.assignedToUserId && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={claimingId === inq.id}
                            onClick={() => void handleClaimInquirySelf(inq)}
                          >
                            {t('admin_institutional.inquiries.claim_self')}
                          </Button>
                        )}
                        <Button size="sm" variant="primary" onClick={() => openInquiryModal(inq)}>
                          {t('admin_institutional.inquiries.manage')}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {inquiriesTotalPages > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <span className="text-slate-500">
                      {t('admin_institutional.inquiries.page_info', {
                        page: inquiriesPage,
                        totalPages: inquiriesTotalPages,
                        total: inquiriesTotal,
                      })}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={inquiriesPage <= 1}
                        onClick={() => setInquiriesPage((p) => Math.max(1, p - 1))}
                      >
                        {t('admin_institutional.inquiries.prev')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={inquiriesPage >= inquiriesTotalPages}
                        onClick={() => setInquiriesPage((p) => Math.min(inquiriesTotalPages, p + 1))}
                      >
                        {t('admin_institutional.inquiries.next')}
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Card>

      {/* MODAL ÉDITION PAGE INSTITUTIONNELLE (ADMIN) */}
      <Modal
        open={Boolean(editingPage)}
        onClose={() => setEditingPage(null)}
        title={
          editingPage
            ? t('admin_institutional.pages.editor_title', { slug: editingPage.slug })
            : ''
        }
        maxWidthClass="max-w-4xl"
      >
        {editingPage && (
          <form onSubmit={handleSaveEditedPage} className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2 pb-2 border-b border-slate-200 dark:border-teal-800">
              {(['fr', 'en', 'ar'] as const).map((loc) => (
                <Button
                  key={loc}
                  type="button"
                  size="sm"
                  variant={editLocale === loc ? 'primary' : 'secondary'}
                  onClick={() => setEditLocale(loc)}
                >
                  {t('admin_institutional.pages.locale_tab', { locale: loc.toUpperCase() })}
                </Button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 gap-3" dir={editLocale === 'ar' ? 'rtl' : 'ltr'}>
              <Input
                label={t('admin_institutional.pages.field_badge')}
                value={editingPage.badge[editLocale] || ''}
                onChange={(e) => updateLocalizedPageField('badge', e.target.value)}
                required
              />
              <Input
                label={t('admin_institutional.pages.field_seo_title')}
                value={editingPage.seoTitle[editLocale] || ''}
                onChange={(e) => updateLocalizedPageField('seoTitle', e.target.value)}
                required
              />
            </div>

            <div className="space-y-3" dir={editLocale === 'ar' ? 'rtl' : 'ltr'}>
              <Input
                label={t('admin_institutional.pages.field_title')}
                value={editingPage.title[editLocale] || ''}
                onChange={(e) => updateLocalizedPageField('title', e.target.value)}
                required
              />
              <Input
                label={t('admin_institutional.pages.field_subtitle')}
                value={editingPage.subtitle[editLocale] || ''}
                onChange={(e) => updateLocalizedPageField('subtitle', e.target.value)}
                required
              />
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {t('admin_institutional.pages.field_seo_desc')}
                </label>
                <textarea
                  rows={2}
                  value={editingPage.seoDescription[editLocale] || ''}
                  onChange={(e) => updateLocalizedPageField('seoDescription', e.target.value)}
                  required
                  className="w-full rounded-xl border px-3 py-2 bg-white dark:bg-[#0A292C] border-slate-300 dark:border-teal-800"
                />
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-teal-800" dir={editLocale === 'ar' ? 'rtl' : 'ltr'}>
              <p className="font-bold text-sm text-slate-900 dark:text-white">
                {t('admin_institutional.pages.sections_heading', { count: editingPage.sections.length })}
              </p>
              {editingPage.sections.map((sec) => (
                <div
                  key={sec.id}
                  className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="neutral">{sec.kind}</Badge>
                    <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                      #{sec.id}
                    </span>
                  </div>
                  <Input
                    label={t('admin_institutional.pages.section_heading')}
                    value={sec.heading[editLocale] || ''}
                    onChange={(e) => updateSectionLocalizedField(sec.id, 'heading', e.target.value)}
                    required
                  />
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {t('admin_institutional.pages.section_body')}
                    </label>
                    <textarea
                      rows={2}
                      value={sec.body[editLocale] || ''}
                      onChange={(e) => updateSectionLocalizedField(sec.id, 'body', e.target.value)}
                      required
                      className="w-full rounded-xl border px-3 py-2 bg-white dark:bg-[#0A292C] border-slate-300 dark:border-teal-800"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-teal-800">
              <Button type="button" variant="secondary" onClick={() => setEditingPage(null)}>
                {t('admin_institutional.pages.cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={savingPage} disabled={savingPage}>
                <CheckCircle2 className="w-4 h-4" />
                {savingPage ? t('admin_institutional.pages.saving') : t('admin_institutional.pages.save')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL TRAITEMENT DEMANDE DE CONTACT (ADMIN & SUPPORT) */}
      <Modal
        open={Boolean(selectedInquiry)}
        onClose={() => setSelectedInquiry(null)}
        title={
          selectedInquiry
            ? t('admin_institutional.inquiries.detail_title', {
                reference: selectedInquiry.referenceCode,
              })
            : ''
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedInquiry && (
          <form onSubmit={handleSaveInquiry} className="space-y-4 text-xs">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-slate-900 dark:text-white">
                  {selectedInquiry.companyName}
                </strong>
                <Badge variant={inquiryStatusVariant(selectedInquiry.status)}>
                  {t(`admin_institutional.statuses.${selectedInquiry.status}`)}
                </Badge>
              </div>
              <div className="grid sm:grid-cols-2 gap-2 text-slate-600 dark:text-slate-300">
                <p>
                  {selectedInquiry.fullName} · <span dir="ltr">{selectedInquiry.email}</span>
                </p>
                <p dir="ltr" className="font-mono">
                  {selectedInquiry.phone}
                </p>
                <p>
                  {t('admin_institutional.inquiries.legal_id')}:{' '}
                  <strong dir="ltr">{selectedInquiry.registrationNumber}</strong>
                </p>
                <p>
                  {t('admin_institutional.inquiries.locale_label')}:{' '}
                  <strong className="uppercase">{selectedInquiry.locale}</strong>
                </p>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-teal-800">
                <span className="font-bold block mb-1 text-slate-700 dark:text-slate-200">
                  {t('admin_institutional.inquiries.message_label')}
                </span>
                <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                  {selectedInquiry.message}
                </p>
              </div>
            </div>

            {selectedInquiry.status === 'ARCHIVED' && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{t('admin_institutional.statuses.ARCHIVED')}</span>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {t('admin_institutional.inquiries.new_status')}
                </label>
                <select
                  value={inquiryNextStatus}
                  onChange={(e) => setInquiryNextStatus(e.target.value as PublicContactStatus)}
                  className="w-full rounded-xl border px-3 py-2 bg-white dark:bg-[#0A292C] border-slate-300 dark:border-teal-800 font-bold"
                >
                  {CONTACT_STATUS_OPTIONS.map((st) => (
                    <option
                      key={st}
                      value={st}
                      disabled={selectedInquiry.status === 'ARCHIVED' && st === 'NEW'}
                    >
                      {t(`admin_institutional.statuses.${st}`)}
                    </option>
                  ))}
                </select>
              </div>

              {isAdminMode && (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {t('admin_institutional.inquiries.assignee_label')}
                  </label>
                  <select
                    value={inquiryNextAssignee}
                    onChange={(e) => setInquiryNextAssignee(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 bg-white dark:bg-[#0A292C] border-slate-300 dark:border-teal-800 font-semibold"
                  >
                    <option value="">{t('admin_institutional.inquiries.unassigned')}</option>
                    {staffAccounts.map((acc) => (
                      <option key={acc.userId} value={acc.userId}>
                        {acc.firstName} {acc.lastName} ({acc.role})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                {t('admin_institutional.inquiries.resolution_note')}
              </label>
              <textarea
                rows={3}
                value={inquiryResolutionNote}
                onChange={(e) => setInquiryResolutionNote(e.target.value)}
                placeholder={t('admin_institutional.inquiries.resolution_placeholder')}
                className="w-full rounded-xl border px-3 py-2 bg-white dark:bg-[#0A292C] border-slate-300 dark:border-teal-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-teal-800">
              <Button type="button" variant="secondary" onClick={() => setSelectedInquiry(null)}>
                {t('admin_institutional.pages.cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={savingInquiry} disabled={savingInquiry}>
                {t('admin_institutional.inquiries.save_inquiry')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
