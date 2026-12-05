import type {
  CompanyB2BRecord,
  CompanyHistoryEntry,
  CompanyInternalPermission,
  CompanyInternalRole,
  CompanyMemberRecord,
  CompanyResourceIds,
  CompanyResourceScopes,
} from './companyAndAccountEngine';
import { requestData } from './catalogApi';

export type CompanyProfilePatch = Partial<
  Pick<
    CompanyB2BRecord,
    | 'legalName'
    | 'tradeName'
    | 'legalForm'
    | 'registrationNumber'
    | 'taxId'
    | 'vatNumber'
    | 'legalCapital'
    | 'currency'
    | 'headquartersAddress'
    | 'city'
    | 'postalCode'
    | 'contactEmail'
    | 'contactPhone'
    | 'website'
  >
>;

export type CompanyCreationPayload = CompanyProfilePatch & {
  actorType: CompanyB2BRecord['actorType'];
  countryCode: string;
};

export type CommercialRelationRecord = {
  id: string;
  ownerOrganizationId: string;
  partnerOrganizationId: string;
  partnerCategory: string;
  status: 'PROSPECT' | 'CONTACTED' | 'QUALIFIED' | 'NEGOTIATION' | 'ACTIVE_PARTNER' | 'INACTIVE' | 'ARCHIVED';
  internalTags: string[];
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  partnerOrganization?: { id: string; name: string; status: string; country: string };
  notes?: Array<{ id: string; content: string; createdAt: string }>;
  reminders?: Array<{ id: string; title: string; dueAt: string; status: string }>;
};

export type InternationalOperationRecord = {
  id: string;
  reference: string;
  organizationId: string;
  operationType: 'IMPORT' | 'EXPORT' | 'REEXPORT' | 'TRANSIT' | 'INTERNATIONAL_DELIVERY' | 'MULTIPARTY';
  status: string;
  originCountry: string;
  destinationCountry: string;
  incoterm?: string;
  commercialDescription?: string;
  departureAddress?: string;
  destinationAddress?: string;
  goodsDescription?: string;
  quantity?: number;
  unit?: string;
  declaredCommercialValue?: number;
  currency?: string;
  plannedDate?: string;
  transporterId?: string;
  responsibleUserId?: string;
  createdAt: string;
  updatedAt: string;
  events?: Array<{ id: string; eventType: string; message: string; createdAt: string }>;
};

export type CommercialRecommendationRecord = {
  id: string;
  targetType: 'SUPPLIER' | 'BUYER' | 'PRODUCT' | 'PARTNER' | 'OPPORTUNITY';
  targetId: string;
  score: number;
  reasons: string[];
  missingCriteria: string[];
  status: 'ACTIVE' | 'SAVED' | 'DISMISSED';
  calculatedAt: string;
};

export type OrganizationUnitRecord = {
  id: string;
  organizationId: string;
  parentUnitId?: string;
  internalCode: string;
  name: string;
  unitType: string;
  country?: string;
  address?: string;
  responsibleUserId?: string;
  status: 'ACTIVE' | 'INACTIVE';
};

export type ProductionLineRecord = {
  id: string;
  code: string;
  name: string;
  lineType: string;
  status: 'ACTIVE' | 'INACTIVE';
};

export type ManufacturingOrderRecord = {
  id: string;
  reference: string;
  productSku: string;
  plannedQuantity: string;
  producedQuantity: string;
  conformingQuantity: string;
  rejectedQuantity: string;
  lostQuantity: string;
  unit: string;
  status: string;
};

export const companyApi = {
  list(): Promise<CompanyB2BRecord[]> {
    return requestData('/api/v1/companies');
  },

  activeCompanyId(): Promise<string | undefined> {
    return requestData<{ user: { organizationId?: string; companyId?: string } }>('/api/v1/auth/session').then(
      ({ user }) => user.organizationId ?? user.companyId
    );
  },

  get(companyId: string): Promise<CompanyB2BRecord> {
    return requestData(`/api/v1/companies/${encodeURIComponent(companyId)}`);
  },

  activate(companyId: string): Promise<{ company: CompanyB2BRecord; accessToken: string }> {
    return requestData(`/api/v1/companies/${encodeURIComponent(companyId)}/activate`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  create(payload: CompanyCreationPayload): Promise<CompanyB2BRecord> {
    return requestData('/api/v1/companies', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  update(companyId: string, patch: CompanyProfilePatch): Promise<CompanyB2BRecord> {
    return requestData(`/api/v1/companies/${encodeURIComponent(companyId)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  listMembers(companyId: string): Promise<CompanyMemberRecord[]> {
    return requestData(`/api/v1/companies/${encodeURIComponent(companyId)}/members`);
  },

  listHistory(companyId: string): Promise<CompanyHistoryEntry[]> {
    return requestData(`/api/v1/companies/${encodeURIComponent(companyId)}/history`);
  },

  inviteMember(
    companyId: string,
    invitedEmail: string,
    targetInternalRole: CompanyInternalRole,
    resourceScopes?: CompanyResourceScopes,
    customResourceIds?: CompanyResourceIds,
    teamId?: string
  ): Promise<{ invitation: CompanyB2BRecord['invitations'][number]; rawInvitationToken: string }> {
    return requestData(`/api/v1/companies/${encodeURIComponent(companyId)}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ invitedEmail, targetInternalRole, resourceScopes, customResourceIds, teamId }),
    });
  },

  acceptInvitation(
    companyId: string,
    invitationId: string,
    token: string
  ): Promise<CompanyMemberRecord> {
    return requestData(
      `/api/v1/companies/${encodeURIComponent(companyId)}/invitations/${encodeURIComponent(invitationId)}/accept`,
      {
        method: 'POST',
        body: JSON.stringify({ token }),
      }
    );
  },

  updateMember(
    companyId: string,
    memberId: string,
    internalRole: CompanyInternalRole,
    permissions?: CompanyInternalPermission[],
    resourceScopes?: CompanyResourceScopes,
    customResourceIds?: CompanyResourceIds,
    teamId?: string | null
  ): Promise<CompanyMemberRecord> {
    return requestData(
      `/api/v1/companies/${encodeURIComponent(companyId)}/members/${encodeURIComponent(memberId)}/permissions`,
      {
        method: 'PUT',
        body: JSON.stringify({ internalRole, permissions, resourceScopes, customResourceIds, teamId }),
      }
    );
  },

  transferOwnership(companyId: string, newOwnerMemberId: string): Promise<CompanyB2BRecord> {
    return requestData(`/api/v1/companies/${encodeURIComponent(companyId)}/ownership`, {
      method: 'PUT',
      body: JSON.stringify({ newOwnerMemberId }),
    });
  },

  setMemberStatus(
    companyId: string,
    memberId: string,
    status: CompanyMemberRecord['status']
  ): Promise<CompanyMemberRecord> {
    return requestData(
      `/api/v1/companies/${encodeURIComponent(companyId)}/members/${encodeURIComponent(memberId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
  },

  removeMember(companyId: string, memberId: string): Promise<unknown> {
    return requestData(
      `/api/v1/companies/${encodeURIComponent(companyId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' }
    );
  },

  listCommercialRelations(status?: string): Promise<{ relations: CommercialRelationRecord[]; total: number }> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return requestData(`/api/v1/crm/relations${query}`);
  },

  createCommercialRelation(payload: {
    partnerOrganizationId: string;
    partnerCategory: string;
    status?: CommercialRelationRecord['status'];
  }): Promise<{ relation: CommercialRelationRecord }> {
    return requestData('/api/v1/crm/relations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateCommercialRelationStatus(
    relationId: string,
    status: CommercialRelationRecord['status']
  ): Promise<{ relation: CommercialRelationRecord }> {
    return requestData(`/api/v1/crm/relations/${encodeURIComponent(relationId)}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  },

  addCommercialRelationNote(relationId: string, content: string): Promise<{ note: unknown }> {
    return requestData(`/api/v1/crm/relations/${encodeURIComponent(relationId)}/notes`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  },

  createCommercialRelationReminder(
    relationId: string,
    title: string,
    dueAt: string
  ): Promise<{ reminder: unknown }> {
    return requestData(`/api/v1/crm/relations/${encodeURIComponent(relationId)}/reminders`, {
      method: 'POST',
      body: JSON.stringify({ title, dueAt }),
    });
  },

  listInternationalOperations(filters?: { status?: string; operationType?: string; originCountry?: string; destinationCountry?: string }): Promise<{ operations: InternationalOperationRecord[]; total: number }> {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.operationType) params.set('operationType', filters.operationType);
    if (filters?.originCountry) params.set('originCountry', filters.originCountry);
    if (filters?.destinationCountry) params.set('destinationCountry', filters.destinationCountry);
    const query = params.size ? `?${params.toString()}` : '';
    return requestData(`/api/v1/international/operations${query}`);
  },

  internationalDashboard(): Promise<{
    importsInProgress: number;
    exportsInProgress: number;
    activeShipments: number;
    operationsAwaitingDocuments: number;
    customsInProgress: number;
    deliveriesCompleted: number;
    blockedOperations: number;
    cancelledOperations: number;
    totalOperations: number;
    byCountry: Array<{ country: string; count: number }>;
    byStatus: Array<{ status: string; count: number }>;
  }> {
    return requestData('/api/v1/international/dashboard');
  },

  createInternationalOperation(payload: {
    operationType: InternationalOperationRecord['operationType'];
    originCountry: string;
    destinationCountry: string;
    incoterm?: string;
    commercialDescription?: string;
  }): Promise<{ operation: InternationalOperationRecord }> {
    return requestData('/api/v1/international/operations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateInternationalOperationStatus(
    operationId: string,
    status: string
  ): Promise<{ operation: InternationalOperationRecord }> {
    return requestData(`/api/v1/international/operations/${encodeURIComponent(operationId)}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  },

  listProductionLines(): Promise<{ lines: ProductionLineRecord[]; total: number }> {
    return requestData('/api/v1/production/lines');
  },

  listManufacturingOrders(): Promise<{ orders: ManufacturingOrderRecord[]; total: number }> {
    return requestData('/api/v1/production/orders');
  },

  createManufacturingOrder(payload: {
    lineId?: string;
    productId: string;
    productSku: string;
    plannedQuantity: number;
    unit: string;
  }): Promise<{ order: ManufacturingOrderRecord }> {
    return requestData('/api/v1/production/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  listCommercialRecommendations(targetType?: CommercialRecommendationRecord['targetType']): Promise<{ recommendations: CommercialRecommendationRecord[]; total: number }> {
    const query = targetType ? `?targetType=${encodeURIComponent(targetType)}` : '';
    return requestData(`/api/v1/recommendations${query}`);
  },

  updateRecommendationStatus(
    recommendationId: string,
    status: CommercialRecommendationRecord['status']
  ): Promise<{ recommendation: CommercialRecommendationRecord }> {
    return requestData(`/api/v1/recommendations/${encodeURIComponent(recommendationId)}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  },

  listOrganizationUnits(): Promise<{ units: OrganizationUnitRecord[]; total: number }> {
    return requestData('/api/v1/governance/units');
  },

  createOrganizationUnit(payload: {
    internalCode: string;
    name: string;
    unitType: string;
    parentUnitId?: string;
  }): Promise<{ unit: OrganizationUnitRecord }> {
    return requestData('/api/v1/governance/units', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  moveOrganizationUnit(unitId: string, parentUnitId?: string): Promise<{ unit: OrganizationUnitRecord }> {
    return requestData(`/api/v1/governance/units/${encodeURIComponent(unitId)}/move`, {
      method: 'PUT',
      body: JSON.stringify({ parentUnitId }),
    });
  },
};
