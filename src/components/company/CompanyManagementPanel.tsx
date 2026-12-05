import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { UserRoleCode } from '../../types';
import type {
  CompanyB2BRecord,
  CompanyInternalRole,
  CompanyMemberRecord,
  CompanyResource,
  CompanyResourceIds,
  CompanyResourceScopes,
} from '../../services/companyAndAccountEngine';
import { companyApi } from '../../services/companyApi';
import type {
  CommercialRelationRecord,
  CommercialRecommendationRecord,
  CompanyCreationPayload,
  CompanyProfilePatch,
  InternationalOperationRecord,
  OrganizationUnitRecord,
  ManufacturingOrderRecord,
} from '../../services/companyApi';

const INTERNAL_ROLES: CompanyInternalRole[] = [
  'COMPANY_OWNER',
  'COMPANY_ADMIN',
  'COMPANY_BUYER',
  'COMPANY_SALES',
  'COMPANY_FINANCE',
  'COMPANY_LOGISTICS',
  'COMPANY_VIEWER',
];

const INTERNAL_PERMISSIONS = [
  'company:profile:edit',
  'company:members:manage',
  'company:documents:view',
  'company:documents:upload',
  'company:orders:view',
  'company:orders:create',
  'company:orders:approve',
  'company:quotes:view',
  'company:quotes:negotiate',
  'company:invoices:view',
  'company:invoices:manage',
  'company:payments:view',
  'company:payments:initiate',
  'company:logistics:view',
  'company:logistics:manage',
  'company:kyc:submit',
] as const;

const COMPANY_RESOURCES: CompanyResource[] = [
  'orders',
  'quotes',
  'invoices',
  'payments',
  'documents',
  'logistics',
];
const RESOURCE_SCOPES = [
  'ORGANIZATION',
  'OWN_RECORDS',
  'TEAM',
  'ASSIGNED_RECORDS',
  'READ_ONLY',
  'CUSTOM',
] as const;

const ORGANIZATION_SCOPES: CompanyResourceScopes = Object.fromEntries(
  COMPANY_RESOURCES.map((resource) => [resource, 'ORGANIZATION'])
) as CompanyResourceScopes;

const INITIAL_PROFILE: CompanyCreationPayload = {
  actorType: 'CLIENT',
  legalName: '',
  tradeName: '',
  legalForm: '',
  registrationNumber: '',
  taxId: '',
  countryCode: '',
  headquartersAddress: '',
  city: '',
  postalCode: '',
  contactEmail: '',
  contactPhone: '',
  website: '',
  currency: '',
};

function getActorType(role: UserRoleCode): CompanyB2BRecord['actorType'] {
  if (role === 'FOURNISSEUR') return 'FOURNISSEUR';
  if (role === 'TRANSPORTEUR') return 'TRANSPORTEUR';
  return 'CLIENT';
}

export const CompanyManagementPanel: React.FC<{
  actorId: string;
  actorRole: UserRoleCode;
}> = ({ actorId, actorRole }) => {
  const { t } = useTranslation();
  const [companies, setCompanies] = useState<CompanyB2BRecord[]>([]);
  const [company, setCompany] = useState<CompanyB2BRecord | null>(null);
  const [members, setMembers] = useState<CompanyMemberRecord[]>([]);
  const [history, setHistory] = useState<CompanyB2BRecord['history']>([]);
  const [profile, setProfile] = useState<CompanyProfilePatch>({});
  const [creation, setCreation] = useState<CompanyCreationPayload>({
    ...INITIAL_PROFILE,
    actorType: getActorType(actorRole),
  });
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CompanyInternalRole>('COMPANY_VIEWER');
  const [invitationToken, setInvitationToken] = useState('');
  const [roleEdits, setRoleEdits] = useState<Record<string, CompanyInternalRole>>({});
  const [permissionEdits, setPermissionEdits] = useState<Record<string, CompanyMemberRecord['permissions']>>({});
  const [scopeEdits, setScopeEdits] = useState<Record<string, CompanyResourceScopes>>({});
  const [resourceIdEdits, setResourceIdEdits] = useState<Record<string, CompanyResourceIds>>({});
  const [teamIdEdits, setTeamIdEdits] = useState<Record<string, string>>({});
  const [inviteScopes, setInviteScopes] = useState<CompanyResourceScopes>({ ...ORGANIZATION_SCOPES });
  const [inviteCustomIds, setInviteCustomIds] = useState<CompanyResourceIds>({});
  const [inviteTeamId, setInviteTeamId] = useState('');
  const [invitationUrl, setInvitationUrl] = useState('');
  const [creatingCompany, setCreatingCompany] = useState(false);
  const [acceptance, setAcceptance] = useState({ companyId: '', invitationId: '', token: '' });
  const [crmRelations, setCrmRelations] = useState<CommercialRelationRecord[]>([]);
  const [crmPartnerOrganizationId, setCrmPartnerOrganizationId] = useState('');
  const [crmPartnerCategory, setCrmPartnerCategory] = useState('SUPPLIER');
  const [crmStatus, setCrmStatus] = useState<CommercialRelationRecord['status']>('PROSPECT');
  const [crmNote, setCrmNote] = useState('');
  const [crmReminderTitle, setCrmReminderTitle] = useState('');
  const [crmReminderDate, setCrmReminderDate] = useState('');
  const [internationalOperations, setInternationalOperations] = useState<InternationalOperationRecord[]>([]);
  const [intlOperationType, setIntlOperationType] = useState<InternationalOperationRecord['operationType']>('IMPORT');
  const [intlOriginCountry, setIntlOriginCountry] = useState('');
  const [intlDestinationCountry, setIntlDestinationCountry] = useState('');
  const [intlIncoterm, setIntlIncoterm] = useState('');
  const [intlDepartureAddress, setIntlDepartureAddress] = useState('');
  const [intlDestinationAddress, setIntlDestinationAddress] = useState('');
  const [intlQuantity, setIntlQuantity] = useState('');
  const [intlUnit, setIntlUnit] = useState('');
  const [intlValue, setIntlValue] = useState('');
  const [intlCurrency, setIntlCurrency] = useState('EUR');
  const [intlPlannedDate, setIntlPlannedDate] = useState('');
  const [internationalDashboard, setInternationalDashboard] = useState<{
    importsInProgress: number;
    exportsInProgress: number;
    activeShipments: number;
    operationsAwaitingDocuments: number;
    customsInProgress: number;
    deliveriesCompleted: number;
    blockedOperations: number;
    cancelledOperations: number;
    totalOperations: number;
  } | null>(null);
  const [recommendations, setRecommendations] = useState<CommercialRecommendationRecord[]>([]);
  const [organizationUnits, setOrganizationUnits] = useState<OrganizationUnitRecord[]>([]);
  const [unitCode, setUnitCode] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitType, setUnitType] = useState('DEPARTMENT');
  const [manufacturingOrders, setManufacturingOrders] = useState<ManufacturingOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const location = useLocation();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
    setAcceptance({
      companyId: searchParams.get('companyId') ?? '',
      invitationId: searchParams.get('invitationId') ?? '',
      token,
    });
  }, [location.hash, searchParams]);

  const isAdmin = actorRole === 'ADMIN';
  const currentMember = useMemo(
    () => members.find((member) => member.userId === actorId && member.status === 'ACTIVE'),
    [members, actorId]
  );
  const canEditProfile =
    isAdmin || Boolean(currentMember?.permissions.includes('company:profile:edit'));
  const canManageMembers =
    isAdmin || Boolean(currentMember?.permissions.includes('company:members:manage'));
  const canTransferOwnership = currentMember?.internalRole === 'COMPANY_OWNER';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    companyApi
      .list()
      .then(async (records) => {
        if (cancelled) return;
        setCompanies(records);
        const activeCompanyId = await companyApi.activeCompanyId();
        const selectedCompanyId =
          activeCompanyId && records.some((record) => record.id === activeCompanyId)
            ? activeCompanyId
            : records[0]?.id ?? '';
        if (cancelled) return;
        if (selectedCompanyId && selectedCompanyId !== activeCompanyId) {
          await companyApi.activate(selectedCompanyId);
        }
        if (!cancelled) setSelectedCompanyId(selectedCompanyId);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : t('company_management.feedback.organization_load_failed'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [actorId, t]);

  useEffect(() => {
    setCompany(null);
    setMembers([]);
    setHistory([]);
    setProfile({});
    if (!selectedCompanyId) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([
      companyApi.get(selectedCompanyId),
      companyApi.listMembers(selectedCompanyId),
      companyApi.listHistory(selectedCompanyId),
    ])
      .then(([record, memberRecords, historyRecords]) => {
        if (cancelled) return;
        setCompany(record);
        setMembers(memberRecords);
        setHistory(historyRecords);
        setProfile({
          legalName: record.legalName,
          tradeName: record.tradeName ?? '',
          legalForm: record.legalForm,
          registrationNumber: record.registrationNumber,
          taxId: record.taxId,
          vatNumber: record.vatNumber ?? '',
          legalCapital: record.legalCapital ?? '',
          currency: record.currency,
          headquartersAddress: record.headquartersAddress,
          city: record.city,
          postalCode: record.postalCode,
          contactEmail: record.contactEmail,
          contactPhone: record.contactPhone,
          website: record.website ?? '',
        });
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : t('company_management.feedback.selected_organization_load_failed'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId, t]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    let cancelled = false;
    companyApi
      .listCommercialRelations()
      .then((result) => {
        if (!cancelled) setCrmRelations(result.relations);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'CRM indisponible.');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    let cancelled = false;
    companyApi
      .listCommercialRecommendations()
      .then((result) => {
        if (!cancelled) setRecommendations(result.recommendations);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Recommandations indisponibles.');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    let cancelled = false;
    companyApi
      .listOrganizationUnits()
      .then((result) => {
        if (!cancelled) setOrganizationUnits(result.units);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Gouvernance indisponible.');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    let cancelled = false;
    companyApi
      .listManufacturingOrders()
      .then((result) => {
        if (!cancelled) setManufacturingOrders(result.orders);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Production indisponible.');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    let cancelled = false;
    companyApi
      .listInternationalOperations()
      .then((result) => {
        if (!cancelled) setInternationalOperations(result.operations);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Commerce international indisponible.');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    let cancelled = false;
    companyApi
      .internationalDashboard()
      .then((dashboard) => {
        if (!cancelled) setInternationalDashboard(dashboard);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Tableau international indisponible.');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCompanyId]);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const created = await companyApi.create(creation);
      await companyApi.activate(created.id);
      setCompanies((previous) => [...previous, created]);
      setSelectedCompanyId(created.id);
      setCreatingCompany(false);
      setNotice(t('company_management.feedback.organization_created'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.create_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!company) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await companyApi.update(company.id, profile);
      setCompany(updated);
      setCompanies((previous) => previous.map((record) => (record.id === updated.id ? updated : record)));
      setNotice(t('company_management.feedback.profile_saved'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.profile_update_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!company) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await companyApi.inviteMember(
        company.id,
        inviteEmail,
        inviteRole,
        inviteScopes,
        inviteCustomIds,
        inviteTeamId || undefined
      );
      setInvitationToken(result.rawInvitationToken);
      setInvitationUrl(
        `${window.location.origin}/${company.actorType.toLowerCase()}/entreprise?companyId=${encodeURIComponent(company.id)}&invitationId=${encodeURIComponent(result.invitation.id)}#token=${encodeURIComponent(result.rawInvitationToken)}`
      );
      setInviteEmail('');
      const [updatedCompany, updatedMembers, updatedHistory] = await Promise.all([
        companyApi.get(company.id),
        companyApi.listMembers(company.id),
        companyApi.listHistory(company.id),
      ]);
      setCompany(updatedCompany);
      setMembers(updatedMembers);
      setHistory(updatedHistory);
      setNotice(t('company_management.feedback.invitation_created'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.invitation_create_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleAcceptInvitation = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await companyApi.acceptInvitation(
        acceptance.companyId,
        acceptance.invitationId,
        acceptance.token
      );
      await companyApi.activate(acceptance.companyId);
      const records = await companyApi.list();
      setCompanies(records);
      setSelectedCompanyId(acceptance.companyId);
      setAcceptance({ companyId: '', invitationId: '', token: '' });
      setNotice(t('company_management.feedback.invitation_accepted'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.invitation_accept_failed'));
    } finally {
      setSaving(false);
    }
  };

  const refreshCrmRelations = async () => {
    const result = await companyApi.listCommercialRelations();
    setCrmRelations(result.relations);
  };

  const handleCreateCrmRelation = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await companyApi.createCommercialRelation({
        partnerOrganizationId: crmPartnerOrganizationId,
        partnerCategory: crmPartnerCategory,
        status: crmStatus,
      });
      await refreshCrmRelations();
      setCrmPartnerOrganizationId('');
      setNotice('Relation commerciale enregistrée.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Création de relation impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInternationalOperation = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await companyApi.createInternationalOperation({
        operationType: intlOperationType,
        originCountry: intlOriginCountry,
        destinationCountry: intlDestinationCountry,
        incoterm: intlIncoterm || undefined,
        departureAddress: intlDepartureAddress || undefined,
        destinationAddress: intlDestinationAddress || undefined,
        quantity: intlQuantity ? Number(intlQuantity) : undefined,
        unit: intlUnit || undefined,
        declaredCommercialValue: intlValue ? Number(intlValue) : undefined,
        currency: intlCurrency || undefined,
        plannedDate: intlPlannedDate || undefined,
      });
      const result = await companyApi.listInternationalOperations();
      setInternationalOperations(result.operations);
      setIntlOriginCountry('');
      setIntlDestinationCountry('');
      setIntlIncoterm('');
      setIntlDepartureAddress('');
      setIntlDestinationAddress('');
      setIntlQuantity('');
      setIntlUnit('');
      setIntlValue('');
      setIntlCurrency('EUR');
      setIntlPlannedDate('');
      setNotice('Opération internationale créée.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Création internationale impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateOrganizationUnit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await companyApi.createOrganizationUnit({
        internalCode: unitCode,
        name: unitName,
        unitType,
      });
      const result = await companyApi.listOrganizationUnits();
      setOrganizationUnits(result.units);
      setUnitCode('');
      setUnitName('');
      setNotice('Entité organisationnelle créée.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Création de l’entité impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleSave = async (member: CompanyMemberRecord) => {
    if (!company) return;
    const role = roleEdits[member.memberId] ?? member.internalRole;
    setSaving(true);
    setError('');
    try {
      const updated = await companyApi.updateMember(
        company.id,
        member.memberId,
        role,
        permissionEdits[member.memberId],
        scopeEdits[member.memberId] ?? member.resourceScopes ?? ORGANIZATION_SCOPES,
        resourceIdEdits[member.memberId] ?? member.customResourceIds,
        teamIdEdits[member.memberId] ?? member.teamId
      );
      setMembers((previous) =>
        previous.map((current) => (current.memberId === member.memberId ? updated : current))
      );
      setPermissionEdits((previous) => {
        const next = { ...previous };
        delete next[member.memberId];
        return next;
      });
      setScopeEdits((previous) => {
        const next = { ...previous };
        delete next[member.memberId];
        return next;
      });
      setResourceIdEdits((previous) => {
        const next = { ...previous };
        delete next[member.memberId];
        return next;
      });
      setTeamIdEdits((previous) => {
        const next = { ...previous };
        delete next[member.memberId];
        return next;
      });
      setNotice(t('company_management.feedback.role_updated', { email: member.email }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.member_update_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveMember = async (member: CompanyMemberRecord) => {
    if (!company || !window.confirm(t('company_management.confirmations.remove_member', { email: member.email }))) return;
    setSaving(true);
    setError('');
    try {
      await companyApi.removeMember(company.id, member.memberId);
      setMembers((previous) => previous.filter((current) => current.memberId !== member.memberId));
      setNotice(t('company_management.feedback.member_removed', { email: member.email }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.member_remove_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleMemberStatus = async (member: CompanyMemberRecord) => {
    if (!company) return;
    const status = member.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    if (
      status === 'SUSPENDED' &&
      !window.confirm(t('company_management.confirmations.suspend_member', { email: member.email }))
    ) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await companyApi.setMemberStatus(company.id, member.memberId, status);
      setMembers((previous) =>
        previous.map((current) => (current.memberId === member.memberId ? updated : current))
      );
      setNotice(t(status === 'SUSPENDED'
        ? 'company_management.feedback.member_suspended'
        : 'company_management.feedback.member_reactivated', { email: member.email }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.member_status_update_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleTransferOwnership = async (member: CompanyMemberRecord) => {
    if (
      !company ||
      member.status !== 'ACTIVE' ||
      !window.confirm(t('company_management.confirmations.transfer_ownership', { email: member.email }))
    ) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await companyApi.transferOwnership(company.id, member.memberId);
      const [updatedMembers, updatedHistory] = await Promise.all([
        companyApi.listMembers(company.id),
        companyApi.listHistory(company.id),
      ]);
      setCompany(updated);
      setCompanies((previous) => previous.map((record) => (record.id === updated.id ? updated : record)));
      setMembers(updatedMembers);
      setHistory(updatedHistory);
      setNotice(t('company_management.feedback.ownership_transferred', { email: member.email }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.ownership_transfer_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleCompanySwitch = async (nextCompanyId: string) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await companyApi.activate(nextCompanyId);
      setInvitationToken('');
      setSelectedCompanyId(nextCompanyId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('company_management.feedback.organization_switch_failed'));
    } finally {
      setSaving(false);
    }
  };

  const updateCreation = (field: keyof CompanyCreationPayload, value: string) => {
    setCreation((previous) => ({ ...previous, [field]: value }));
  };
  const updateProfile = (field: keyof CompanyProfilePatch, value: string) => {
    setProfile((previous) => ({ ...previous, [field]: value }));
  };

  if (loading && companies.length === 0) {
    return <p className="rounded-xl border p-4 text-sm text-slate-500">{t('company_management.loading')}</p>;
  }

  const inputClass =
    'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-teal-800 dark:bg-[#071E22] dark:text-white';
  const labelClass = 'block space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300';

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {companies.length > 0 && !creatingCompany && (
        <label className={labelClass}>
          {t('company_management.organization_in_view')}
          <select
            className={inputClass}
            value={selectedCompanyId}
            disabled={saving}
            onChange={(event) => void handleCompanySwitch(event.target.value)}
          >
            {companies.map((record) => (
              <option key={record.id} value={record.id}>{record.tradeName || record.legalName}</option>
            ))}
          </select>
        </label>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
        <h2 className="mb-3 text-lg font-bold">Production industrielle</h2>
        {manufacturingOrders.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun ordre de fabrication.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {manufacturingOrders.map((order) => (
              <li key={order.id} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-teal-800">
                <strong>{order.reference}</strong>
                <p className="text-xs text-slate-500">{order.productSku} · {order.plannedQuantity} {order.unit} · {order.status}</p>
                <p className="text-xs">Produit: {order.conformingQuantity} conforme · {order.rejectedQuantity} rebut · {order.lostQuantity} perdu</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
        <h2 className="mb-3 text-lg font-bold">Gouvernance organisationnelle</h2>
        <form onSubmit={handleCreateOrganizationUnit} className="grid gap-3 sm:grid-cols-4">
          <label className={labelClass}>
            Code interne
            <input className={inputClass} required value={unitCode} onChange={(event) => setUnitCode(event.target.value)} />
          </label>
          <label className={labelClass}>
            Nom
            <input className={inputClass} required value={unitName} onChange={(event) => setUnitName(event.target.value)} />
          </label>
          <label className={labelClass}>
            Type
            <select className={inputClass} value={unitType} onChange={(event) => setUnitType(event.target.value)}>
              <option value="HEADQUARTERS">Siège</option>
              <option value="SUBSIDIARY">Filiale</option>
              <option value="BRANCH">Succursale</option>
              <option value="AGENCY">Agence</option>
              <option value="DEPARTMENT">Département</option>
              <option value="TEAM">Équipe</option>
            </select>
          </label>
          <button disabled={saving} className="self-end rounded-xl bg-[#0D2D4E] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            Ajouter
          </button>
        </form>
        {organizationUnits.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">Aucune entité organisationnelle configurée.</p>
        ) : (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {organizationUnits.map((unit) => (
              <li key={unit.id} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-teal-800">
                <strong>{unit.name}</strong>
                <p className="text-xs text-slate-500">{unit.internalCode} · {unit.unitType} · {unit.status}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
        <h2 className="mb-3 text-lg font-bold">Recommandations commerciales</h2>
        {recommendations.length === 0 ? (
          <p className="text-sm text-slate-500">Aucune recommandation disponible.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {recommendations.map((recommendation) => (
              <article key={recommendation.id} className="rounded-xl border border-slate-200 p-3 dark:border-teal-800">
                <div className="flex items-center justify-between">
                  <strong className="text-sm">{recommendation.targetType} · {recommendation.targetId}</strong>
                  <span className="rounded-full bg-[#E85D22]/10 px-2 py-1 text-xs font-bold text-[#E85D22]">{recommendation.score}/100</span>
                </div>
                {Array.isArray(recommendation.reasons) && recommendation.reasons.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-slate-600 dark:text-slate-300">
                    {recommendation.reasons.slice(0, 4).map((reason, index) => <li key={index}>{reason}</li>)}
                  </ul>
                )}
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    className="rounded-lg border px-3 py-1 text-xs font-semibold"
                    onClick={async () => {
                      await companyApi.updateRecommendationStatus(recommendation.id, 'SAVED');
                      const result = await companyApi.listCommercialRecommendations();
                      setRecommendations(result.recommendations);
                    }}
                  >
                    Enregistrer
                  </button>
                  <button
                    type="button"
                    className="rounded-lg border px-3 py-1 text-xs font-semibold"
                    onClick={async () => {
                      await companyApi.updateRecommendationStatus(recommendation.id, 'DISMISSED');
                      const result = await companyApi.listCommercialRecommendations();
                      setRecommendations(result.recommendations);
                    }}
                  >
                    Masquer
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
        <h2 className="mb-3 text-lg font-bold">Commerce international</h2>
        {internationalDashboard && (
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Opérations', internationalDashboard.totalOperations],
              ['Imports', internationalDashboard.importsInProgress],
              ['Exports', internationalDashboard.exportsInProgress],
              ['En transit', internationalDashboard.activeShipments],
              ['Documents attendus', internationalDashboard.operationsAwaitingDocuments],
              ['Douane', internationalDashboard.customsInProgress],
              ['Livrées', internationalDashboard.deliveriesCompleted],
              ['Bloquées', internationalDashboard.blockedOperations],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl bg-slate-50 p-3 text-center dark:bg-teal-950">
                <strong className="block text-lg">{value}</strong>
                <span className="text-xs text-slate-500">{label}</span>
              </div>
            ))}
          </div>
        )}
        <form onSubmit={handleCreateInternationalOperation} className="grid gap-3 sm:grid-cols-5">
          <label className={labelClass}>
            Type
            <select className={inputClass} value={intlOperationType} onChange={(event) => setIntlOperationType(event.target.value as InternationalOperationRecord['operationType'])}>
              <option value="IMPORT">Importation</option>
              <option value="EXPORT">Exportation</option>
              <option value="REEXPORT">Réexportation</option>
              <option value="TRANSIT">Transit</option>
              <option value="INTERNATIONAL_DELIVERY">Livraison internationale</option>
              <option value="MULTIPARTY">Multipartite</option>
            </select>
          </label>
          <label className={labelClass}>
            Pays origine
            <input className={inputClass} required value={intlOriginCountry} onChange={(event) => setIntlOriginCountry(event.target.value)} />
          </label>
          <label className={labelClass}>
            Pays destination
            <input className={inputClass} required value={intlDestinationCountry} onChange={(event) => setIntlDestinationCountry(event.target.value)} />
          </label>
          <label className={labelClass}>
            Incoterm
            <input className={inputClass} value={intlIncoterm} onChange={(event) => setIntlIncoterm(event.target.value.toUpperCase())} placeholder="DAP / FOB / CIF" />
          </label>
          <label className={labelClass}>
            Adresse départ
            <input className={inputClass} value={intlDepartureAddress} onChange={(event) => setIntlDepartureAddress(event.target.value)} />
          </label>
          <label className={labelClass}>
            Adresse destination
            <input className={inputClass} value={intlDestinationAddress} onChange={(event) => setIntlDestinationAddress(event.target.value)} />
          </label>
          <label className={labelClass}>
            Quantité
            <input className={inputClass} type="number" min="0" step="0.0001" value={intlQuantity} onChange={(event) => setIntlQuantity(event.target.value)} />
          </label>
          <label className={labelClass}>
            Unité
            <input className={inputClass} value={intlUnit} onChange={(event) => setIntlUnit(event.target.value)} placeholder="Palette / kg / unité" />
          </label>
          <label className={labelClass}>
            Valeur déclarée
            <input className={inputClass} type="number" min="0" step="0.01" value={intlValue} onChange={(event) => setIntlValue(event.target.value)} />
          </label>
          <label className={labelClass}>
            Devise
            <input className={inputClass} value={intlCurrency} onChange={(event) => setIntlCurrency(event.target.value.toUpperCase())} />
          </label>
          <label className={labelClass}>
            Date prévue
            <input className={inputClass} type="datetime-local" value={intlPlannedDate} onChange={(event) => setIntlPlannedDate(event.target.value)} />
          </label>
          <button disabled={saving} className="self-end rounded-xl bg-[#0D2D4E] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            Créer
          </button>
        </form>
        {internationalOperations.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">Aucune opération internationale.</p>
        ) : (
          <div className="mt-4 grid gap-2">
            {internationalOperations.map((operation) => (
              <article key={operation.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-teal-800">
                <div>
                  <strong>{operation.reference}</strong>
                  <p className="text-xs text-slate-500">{operation.operationType} · {operation.originCountry} → {operation.destinationCountry} · {operation.incoterm || 'Incoterm non défini'}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold dark:bg-teal-950">{operation.status}</span>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
        <h2 className="mb-3 text-lg font-bold">Relations commerciales (CRM B2B)</h2>
        <form onSubmit={handleCreateCrmRelation} className="grid gap-3 sm:grid-cols-4">
          <label className={labelClass}>
            Organisation partenaire
            <input
              className={inputClass}
              required
              value={crmPartnerOrganizationId}
              onChange={(event) => setCrmPartnerOrganizationId(event.target.value)}
              placeholder="ID organisation"
            />
          </label>
          <label className={labelClass}>
            Catégorie
            <select
              className={inputClass}
              value={crmPartnerCategory}
              onChange={(event) => setCrmPartnerCategory(event.target.value)}
            >
              <option value="SUPPLIER">Fournisseur</option>
              <option value="CLIENT">Client</option>
              <option value="DISTRIBUTOR">Distributeur</option>
              <option value="CARRIER">Transporteur</option>
              <option value="PARTNER">Prestataire / partenaire</option>
            </select>
          </label>
          <label className={labelClass}>
            Statut
            <select
              className={inputClass}
              value={crmStatus}
              onChange={(event) => setCrmStatus(event.target.value as CommercialRelationRecord['status'])}
            >
              {(['PROSPECT','CONTACTED','QUALIFIED','NEGOTIATION','ACTIVE_PARTNER','INACTIVE','ARCHIVED'] as const).map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <button disabled={saving} className="self-end rounded-xl bg-[#E85D22] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            Ajouter
          </button>
        </form>

        {crmRelations.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">Aucune relation enregistrée.</p>
        ) : (
          <div className="mt-4 grid gap-3">
            {crmRelations.map((relation) => (
              <article key={relation.id} className="rounded-xl border border-slate-200 p-3 dark:border-teal-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong>{relation.partnerOrganization?.name || relation.partnerOrganizationId}</strong>
                    <p className="text-xs text-slate-500">{relation.partnerCategory}</p>
                  </div>
                  <select
                    className={inputClass}
                    value={relation.status}
                    onChange={async (event) => {
                      try {
                        await companyApi.updateCommercialRelationStatus(
                          relation.id,
                          event.target.value as CommercialRelationRecord['status']
                        );
                        await refreshCrmRelations();
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : 'Modification du statut impossible.');
                      }
                    }}
                  >
                    {(['PROSPECT','CONTACTED','QUALIFIED','NEGOTIATION','ACTIVE_PARTNER','INACTIVE','ARCHIVED'] as const).map((status) => (
                      <option key={status} value={status}>{status}</option>
                    ))}
                  </select>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <form
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (!crmNote.trim()) return;
                      await companyApi.addCommercialRelationNote(relation.id, crmNote);
                      setCrmNote('');
                      await refreshCrmRelations();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      className={inputClass}
                      value={crmNote}
                      onChange={(event) => setCrmNote(event.target.value)}
                      placeholder="Note privée"
                    />
                    <button className="rounded-lg border px-3 text-xs font-semibold">Ajouter</button>
                  </form>
                  <form
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (!crmReminderTitle.trim() || !crmReminderDate) return;
                      await companyApi.createCommercialRelationReminder(relation.id, crmReminderTitle, crmReminderDate);
                      setCrmReminderTitle('');
                      setCrmReminderDate('');
                      await refreshCrmRelations();
                    }}
                    className="grid grid-cols-2 gap-2"
                  >
                    <input
                      className={inputClass}
                      value={crmReminderTitle}
                      onChange={(event) => setCrmReminderTitle(event.target.value)}
                      placeholder="Rappel"
                    />
                    <input
                      className={inputClass}
                      type="datetime-local"
                      value={crmReminderDate}
                      onChange={(event) => setCrmReminderDate(event.target.value)}
                    />
                    <button className="col-span-2 rounded-lg border px-3 py-2 text-xs font-semibold">Planifier</button>
                  </form>
                </div>
                {relation.notes && relation.notes.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-slate-500">
                    {relation.notes.map((note) => (
                      <li key={note.id}>• {note.content}</li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {companies.length > 0 && !creatingCompany && (
        <button
          type="button"
          onClick={() => setCreatingCompany(true)}
          className="rounded-xl border px-4 py-2 text-sm font-semibold"
        >
          {t('company_management.create_another')}
        </button>
      )}

      {(!company || creatingCompany) && (
        <form onSubmit={handleCreate} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
          <h2 className="mb-4 text-lg font-bold">{t('company_management.create_title')}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {([
              'legalName',
              'tradeName',
              'legalForm',
              'registrationNumber',
              'taxId',
              'countryCode',
              'headquartersAddress',
              'city',
              'postalCode',
              'contactEmail',
              'contactPhone',
              'website',
              'currency',
            ] as const).map((field) => (
              <label key={field} className={labelClass}>
                {field === 'currency'
                  ? `${t('company_management.fields.currency')} (${t('company_management.iso_code')})`
                  : t(`company_management.fields.${field}`)}
                <input
                  className={inputClass}
                  value={String(creation[field] ?? '')}
                  onChange={(event) => updateCreation(field, event.target.value)}
                  required={!['tradeName', 'website', 'currency'].includes(field)}
                  type={field === 'contactEmail' ? 'email' : 'text'}
                />
              </label>
            ))}
          </div>
          {actorRole === 'ADMIN' && (
            <label className={`${labelClass} mt-3`}>
              {t('company_management.organization_type')}
              <select
                className={inputClass}
                value={creation.actorType}
                onChange={(event) => setCreation((previous) => ({
                  ...previous,
                  actorType: event.target.value as CompanyB2BRecord['actorType'],
                }))}
              >
                <option value="CLIENT">{t('company_management.actor_types.CLIENT')}</option>
                <option value="FOURNISSEUR">{t('company_management.actor_types.FOURNISSEUR')}</option>
                <option value="TRANSPORTEUR">{t('company_management.actor_types.TRANSPORTEUR')}</option>
              </select>
            </label>
          )}
          <button disabled={saving} className="mt-4 rounded-xl bg-[#E85D22] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {saving ? t('company_management.saving') : t('company_management.create_organization')}
          </button>
          {companies.length > 0 && (
            <button type="button" onClick={() => setCreatingCompany(false)} className="ml-3 mt-4 rounded-xl border px-4 py-2 text-sm font-semibold">
              {t('company_management.cancel')}
            </button>
          )}
        </form>
      )}

      {company && !creatingCompany && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-white p-4 dark:border-teal-800 dark:bg-[#0B2E32]">
              <span className="text-xs text-slate-500">{t('company_management.organization_status')}</span>
              <p className="font-semibold">{t(`company_management.statuses.${company.status}`, { defaultValue: company.status })}</p>
            </div>
            <div className="rounded-xl border bg-white p-4 dark:border-teal-800 dark:bg-[#0B2E32]">
              <span className="text-xs text-slate-500">{t('company_management.verification')}</span>
              <p className="font-semibold">{t(`company_management.verification_statuses.${company.kycStatus}`, { defaultValue: company.kycStatus })}</p>
            </div>
            <div className="rounded-xl border bg-white p-4 dark:border-teal-800 dark:bg-[#0B2E32]">
              <span className="text-xs text-slate-500">{t('company_management.company_code')}</span>
              <p className="font-semibold">{company.companyCode}</p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
            <h2 className="mb-4 text-lg font-bold">{t('company_management.business_profile')}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {([
                'legalName',
                'tradeName',
                'legalForm',
                'registrationNumber',
                'taxId',
                'vatNumber',
                'legalCapital',
                'currency',
                'headquartersAddress',
                'city',
                'postalCode',
                'contactEmail',
                'contactPhone',
                'website',
              ] as const).map((field) => (
                <label key={field} className={labelClass}>
                  {t(`company_management.fields.${field}`)}
                  <input
                    className={inputClass}
                    value={String(profile[field] ?? '')}
                    onChange={(event) => updateProfile(field, event.target.value)}
                    disabled={!canEditProfile || saving}
                    type={field === 'contactEmail' ? 'email' : 'text'}
                  />
                </label>
              ))}
            </div>
            {canEditProfile && (
              <button disabled={saving} className="mt-4 rounded-xl bg-[#E85D22] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                {t('company_management.save')}
              </button>
            )}
          </form>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
            <h2 className="mb-3 text-lg font-bold">{t('company_management.members')}</h2>
            {members.length === 0 ? (
              <p className="text-sm text-slate-500">{t('company_management.no_members')}</p>
            ) : (
              <div className="space-y-2">
                {members.map((member) => (
                  <div key={member.memberId} className="flex flex-wrap items-center gap-2 rounded-xl border p-3 dark:border-teal-800">
                    <div className="min-w-[180px] flex-1">
                      <strong>{member.fullName || member.email}</strong>
                      <p className="text-xs text-slate-500">
                        {member.email} · {t(`company_management.statuses.${member.status}`, { defaultValue: member.status })} · {t('company_management.member_since', { date: member.joinedAt })}
                      </p>
                    </div>
                    {canManageMembers ? (
                      <>
                        <select
                          className={inputClass}
                          value={roleEdits[member.memberId] ?? member.internalRole}
                          disabled={saving || member.internalRole === 'COMPANY_OWNER'}
                          onChange={(event) => setRoleEdits((previous) => ({
                            ...previous,
                            [member.memberId]: event.target.value as CompanyInternalRole,
                          }))}
                        >
                          {member.internalRole === 'COMPANY_OWNER' && (
                            <option value="COMPANY_OWNER">{t('company_management.roles.COMPANY_OWNER')}</option>
                          )}
                          {INTERNAL_ROLES.filter((role) => role !== 'COMPANY_OWNER').map((role) => (
                            <option key={role} value={role}>{t(`company_management.roles.${role}`)}</option>
                          ))}
                        </select>
                        <details className="basis-full text-xs">
                          <summary className="cursor-pointer font-semibold">{t('company_management.permissions_specific')}</summary>
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            {INTERNAL_PERMISSIONS.map((permission) => (
                              <label key={permission} className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  disabled={member.internalRole === 'COMPANY_OWNER'}
                                  checked={(permissionEdits[member.memberId] ?? member.permissions).includes(permission)}
                                  onChange={(event) => {
                                    const current = permissionEdits[member.memberId] ?? member.permissions;
                                    setPermissionEdits((previous) => ({
                                      ...previous,
                                      [member.memberId]: event.target.checked
                                        ? [...current, permission]
                                        : current.filter((value) => value !== permission),
                                    }));
                                  }}
                                />
                                {t(`company_management.permission_labels.${permission.replace(/:/g, '_')}`)}
                              </label>
                            ))}
                          </div>
                        </details>
                        <details className="basis-full text-xs">
                          <summary className="cursor-pointer font-semibold">{t('company_management.resource_scopes', { defaultValue: 'Resource access scopes' })}</summary>
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            {COMPANY_RESOURCES.map((resource) => {
                              const scopes = scopeEdits[member.memberId] ?? member.resourceScopes ?? ORGANIZATION_SCOPES;
                              const customIds = resourceIdEdits[member.memberId] ?? member.customResourceIds ?? {};
                              return (
                                <div key={resource} className="grid gap-1">
                                  <label className="font-semibold">{t(`company_management.resources.${resource}`, { defaultValue: resource })}</label>
                                  <select
                                    className={inputClass}
                                    disabled={saving || member.internalRole === 'COMPANY_OWNER'}
                                    value={scopes[resource] ?? 'ORGANIZATION'}
                                    onChange={(event) => setScopeEdits((previous) => ({
                                      ...previous,
                                      [member.memberId]: {
                                        ...(previous[member.memberId] ?? member.resourceScopes ?? ORGANIZATION_SCOPES),
                                        [resource]: event.target.value as CompanyResourceScopes[CompanyResource],
                                      },
                                    }))}
                                  >
                                    {RESOURCE_SCOPES.map((scope) => (
                                      <option key={scope} value={scope}>
                                        {t(`company_management.scopes.${scope}`, { defaultValue: scope.replace(/_/g, ' ') })}
                                      </option>
                                    ))}
                                  </select>
                                  {(scopes[resource] ?? 'ORGANIZATION') === 'CUSTOM' && (
                                    <input
                                      className={inputClass}
                                      value={(customIds[resource] ?? []).join(', ')}
                                      placeholder={t('company_management.custom_resource_ids', { defaultValue: 'Resource IDs, comma-separated' })}
                                      onChange={(event) => setResourceIdEdits((previous) => ({
                                        ...previous,
                                        [member.memberId]: {
                                          ...(previous[member.memberId] ?? member.customResourceIds ?? {}),
                                          [resource]: event.target.value.split(',').map((id) => id.trim()).filter(Boolean),
                                        },
                                      }))}
                                    />
                                  )}
                                </div>
                              );
                            })}
                            <label className="grid gap-1">
                              <span className="font-semibold">{t('company_management.team_id', { defaultValue: 'Team ID' })}</span>
                              <input
                                className={inputClass}
                                value={teamIdEdits[member.memberId] ?? member.teamId ?? ''}
                                onChange={(event) => setTeamIdEdits((previous) => ({ ...previous, [member.memberId]: event.target.value }))}
                              />
                            </label>
                          </div>
                        </details>
                        <button
                          type="button"
                          disabled={saving || member.internalRole === 'COMPANY_OWNER'}
                          onClick={() => void handleRoleSave(member)}
                          className="rounded-lg border px-3 py-2 text-xs font-semibold"
                        >
                          {t('company_management.save_role')}
                        </button>
                        {canTransferOwnership && member.status === 'ACTIVE' && member.internalRole !== 'COMPANY_OWNER' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleTransferOwnership(member)}
                            className="rounded-lg border border-amber-400 px-3 py-2 text-xs font-semibold text-amber-800"
                          >
                            {t('company_management.transfer_ownership')}
                          </button>
                        )}
                        {member.userId !== company.ownerUserId && member.internalRole !== 'COMPANY_OWNER' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleMemberStatus(member)}
                            className="rounded-lg border px-3 py-2 text-xs font-semibold"
                          >
                            {t(member.status === 'ACTIVE'
                              ? 'company_management.suspend_access'
                              : 'company_management.reactivate_access')}
                          </button>
                        )}
                        {member.userId !== company.ownerUserId && member.internalRole !== 'COMPANY_OWNER' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleRemoveMember(member)}
                            className="rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700"
                          >
                            {t('company_management.remove')}
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="text-sm">{t(`company_management.roles.${member.internalRole}`)}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {canManageMembers && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
              <h2 className="mb-3 text-lg font-bold">{t('company_management.invite_member')}</h2>
              <form onSubmit={handleInvite} className="flex flex-col gap-3 sm:flex-row">
                <input
                  className={inputClass}
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder={t('company_management.professional_email_placeholder')}
                />
                <select
                  className={inputClass}
                  value={inviteRole}
                  onChange={(event) => setInviteRole(event.target.value as CompanyInternalRole)}
                >
                  {INTERNAL_ROLES.filter((role) => role !== 'COMPANY_OWNER').map((role) => (
                    <option key={role} value={role}>{t(`company_management.roles.${role}`)}</option>
                  ))}
                </select>
                <input
                  className={inputClass}
                  value={inviteTeamId}
                  onChange={(event) => setInviteTeamId(event.target.value)}
                  placeholder={t('company_management.team_id', { defaultValue: 'Team ID' })}
                />
                <button disabled={saving} className="rounded-xl bg-[#E85D22] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                  {t('company_management.create_invitation')}
                </button>
              </form>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {COMPANY_RESOURCES.map((resource) => (
                  <label key={resource} className="grid gap-1 text-xs">
                    <span className="font-semibold">{t(`company_management.resources.${resource}`, { defaultValue: resource })}</span>
                    <select
                      className={inputClass}
                      value={inviteScopes[resource] ?? 'ORGANIZATION'}
                      onChange={(event) => setInviteScopes((previous) => ({
                        ...previous,
                        [resource]: event.target.value as CompanyResourceScopes[CompanyResource],
                      }))}
                    >
                      {RESOURCE_SCOPES.map((scope) => (
                        <option key={scope} value={scope}>
                          {t(`company_management.scopes.${scope}`, { defaultValue: scope.replace(/_/g, ' ') })}
                        </option>
                      ))}
                    </select>
                    {inviteScopes[resource] === 'CUSTOM' && (
                      <input
                        className={inputClass}
                        value={(inviteCustomIds[resource] ?? []).join(', ')}
                        placeholder={t('company_management.custom_resource_ids', { defaultValue: 'Resource IDs, comma-separated' })}
                        onChange={(event) => setInviteCustomIds((previous) => ({
                          ...previous,
                          [resource]: event.target.value.split(',').map((id) => id.trim()).filter(Boolean),
                        }))}
                      />
                    )}
                  </label>
                ))}
              </div>
              {invitationToken && (
                <p className="mt-3 break-all rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                  {t('company_management.invitation_secret_warning')}
                  <br />
                  <a className="underline" href={invitationUrl}>{invitationUrl}</a>
                </p>
              )}
              {company.invitations.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-slate-500">
                  {company.invitations.map((invitation) => (
                    <li key={invitation.id}>
                      {invitation.invitedEmail} · {t(`company_management.roles.${invitation.targetInternalRole}`)} ·{' '}
                      {t(`company_management.statuses.${invitation.status}`, { defaultValue: invitation.status })} ·{' '}
                      {t('company_management.invitation_expires', { date: invitation.expiresAt })}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
            <h2 className="mb-3 text-lg font-bold">{t('company_management.history')}</h2>
            {history.length === 0 ? (
              <p className="text-sm text-slate-500">{t('company_management.no_history')}</p>
            ) : (
              <ol className="space-y-2">
                {history.map((entry) => (
                  <li key={entry.id} className="border-l-2 border-[#E85D22] pl-3 text-sm">
                    <strong>{entry.action}</strong>
                    <p className="text-xs text-slate-500">{entry.timestamp} · {entry.actorEmail}</p>
                    <p className="text-xs">{entry.details}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-teal-800 dark:bg-[#0B2E32]">
        <h2 className="mb-3 text-lg font-bold">{t('company_management.accept_invitation_title')}</h2>
        <form onSubmit={handleAcceptInvitation} className="grid gap-3 sm:grid-cols-3">
          <label className={labelClass}>
            {t('company_management.organization_id')}
            <input className={inputClass} required value={acceptance.companyId} onChange={(event) => setAcceptance((prev) => ({ ...prev, companyId: event.target.value }))} />
          </label>
          <label className={labelClass}>
            {t('company_management.invitation_id')}
            <input className={inputClass} required value={acceptance.invitationId} onChange={(event) => setAcceptance((prev) => ({ ...prev, invitationId: event.target.value }))} />
          </label>
          <label className={labelClass}>
            {t('company_management.secure_token')}
            <input className={inputClass} required value={acceptance.token} onChange={(event) => setAcceptance((prev) => ({ ...prev, token: event.target.value }))} />
          </label>
          <button disabled={saving} className="w-fit rounded-xl bg-[#E85D22] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {t('company_management.accept_invitation')}
          </button>
        </form>
      </section>
    </div>
  );
};
