// ============================================================================
// TRADELINK V6.2 — SERVICE ROOM LIVE MÉTIER
// LOT 7 : Création, planification, invitations, participants, synchronisation
// Orchestre TradeLink (métier) et Google Meet API (visioconférence)
// Conforme aux Parties 8, 9, 10 et 12 du cahier des charges Room Live
// ============================================================================

import crypto from 'node:crypto';
import {
  googleOAuthService,
  MEET_CREATION_SCOPES as _MEET_CREATION_SCOPES,
  GoogleCapability as _GoogleCapability,
} from './googleOAuth.service';
import { googleMeetApiService, GoogleMeetApiError as _GoogleMeetApiError } from './googleMeet.service';
import { TradeLinkPostgresManager } from '../../server/database/prisma.client';

// ============================================================================
// TYPES MÉTIER ROOM LIVE V2
// ============================================================================

export type LiveRoomType =
  | 'BUSINESS_MEETING'
  | 'NEGOTIATION'
  | 'PRODUCT_PRESENTATION'
  | 'SUPPLIER_MEETING'
  | 'BUYER_MEETING'
  | 'SUPPORT_MEETING'
  | 'INTERNAL_MEETING'
  | 'OTHER';

export type LiveRoomStatus =
  | 'DRAFT'
  | 'PENDING_GOOGLE_SETUP'
  | 'SCHEDULED'
  | 'READY'
  | 'LIVE'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED';

export type InvitationStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'EXPIRED';

export type ParticipantRole =
  | 'ORGANIZER'
  | 'CO_ORGANIZER'
  | 'PARTICIPANT'
  | 'OBSERVER';

export type ParticipantStatus =
  | 'INVITED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'JOINED'
  | 'LEFT'
  | 'EXPELLED';

export interface LiveRoomRecord {
  id: string;
  title: string;
  description?: string;
  type: LiveRoomType;
  status: LiveRoomStatus;
  organizerId: string;
  organizerName: string;
  organizerEmail: string;
  organizationId?: string;

  // Google Meet — valeurs reçues de l'API, jamais inventées
  googleSpaceName?: string;
  googleMeetingUri?: string;
  googleMeetingCode?: string;
  conferenceRecordName?: string;

  // Planification
  scheduledAt?: string;
  scheduledEndAt?: string;
  timezone?: string;

  // Exécution
  startedAt?: string;
  endedAt?: string;

  // Objet métier associé
  relatedEntityType?: string;
  relatedEntityId?: string;

  // Paramètres Google
  googleAccessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED';
  googleSyncStatus?: 'NOT_APPLICABLE' | 'SYNCED' | 'PENDING' | 'FAILED';

  // Synchronisation Google
  lastGoogleSyncAt?: string;
  googleSyncError?: string;

  // Timestamps
  createdAt: string;
  updatedAt: string;

  // Relations (chargées à la demande)
  participants?: LiveRoomParticipant[];
  invitations?: LiveRoomInvitation[];
}

export interface LiveRoomParticipant {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  userEmail: string;
  role: ParticipantRole;
  status: ParticipantStatus;
  googleMemberName?: string;
  googleRole?: string;
  joinedAt?: string;
  leftAt?: string;
  createdAt: string;
}

export interface LiveRoomInvitation {
  id: string;
  roomId: string;
  invitedUserId: string;
  invitedUserName: string;
  invitedUserEmail: string;
  invitedById: string;
  invitedByName: string;
  status: InvitationStatus;
  message?: string;
  respondedAt?: string;
  expiresAt?: string;
  createdAt: string;
}

export interface LiveRoomEvent {
  id: string;
  roomId: string;
  actorId?: string;
  eventType: string;
  description?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface LiveRoomArtifacts {
  conferenceRecords: Array<{
    name: string;
    startTime?: string;
    endTime?: string;
  }>;
  recordings: Array<{
    name: string;
    state: string;
    driveExportUri?: string;
  }>;
  transcripts: Array<{
    name: string;
    state: string;
    docsExportUri?: string;
  }>;
  smartNotes: Array<{
    name: string;
    state: string;
    docsExportUri?: string;
  }>;
  participants: Array<{
    name: string;
    earliestStartTime?: string;
    displayName?: string;
  }>;
  syncedAt: string;
  errors: Array<{ resource: string; error: string }>;
}

// ============================================================================
// STORE EN MÉMOIRE (à remplacer par Prisma en production)
// ============================================================================

const liveRoomStore = new Map<string, LiveRoomRecord>();
const participantStore = new Map<string, LiveRoomParticipant[]>();
const invitationStore = new Map<string, LiveRoomInvitation[]>();
const eventStore = new Map<string, LiveRoomEvent[]>();

// ============================================================================
// SERVICE ROOM LIVE MÉTIER
// ============================================================================

export class RoomLiveService {
  private static instance: RoomLiveService | null = null;

  private constructor() {}

  public static getInstance(): RoomLiveService {
    if (!RoomLiveService.instance) {
      RoomLiveService.instance = new RoomLiveService();
    }
    return RoomLiveService.instance;
  }

  // --------------------------------------------------------------------------
  // DUAL-WRITE : PERSISTANCE PRISMA (fire-and-forget, non-bloquant)
  // --------------------------------------------------------------------------

  private getPrisma() {
    try {
      return TradeLinkPostgresManager.getPrismaClient();
    } catch { return null; }
  }

  private persistRoomAsync(room: LiveRoomRecord): void {
    setImmediate(async () => {
      try {
        const prisma = this.getPrisma();
        if (!prisma) return;
        await (prisma as any).liveRoom.upsert({
          where: { id: room.id },
          update: {
            title: room.title,
            description: room.description,
            type: room.type,
            status: room.status,
            googleSpaceName: room.googleSpaceName,
            googleMeetingUri: room.googleMeetingUri,
            googleMeetingCode: room.googleMeetingCode,
            conferenceRecordName: room.conferenceRecordName,
            scheduledAt: room.scheduledAt ? new Date(room.scheduledAt) : null,
            scheduledEndAt: room.scheduledEndAt ? new Date(room.scheduledEndAt) : null,
            startedAt: room.startedAt ? new Date(room.startedAt) : null,
            endedAt: room.endedAt ? new Date(room.endedAt) : null,
            googleSyncStatus: room.googleSyncStatus,
            updatedAt: new Date(room.updatedAt),
          },
          create: {
            id: room.id,
            title: room.title,
            description: room.description,
            type: room.type,
            status: room.status,
            organizerId: room.organizerId,
            organizationId: room.organizationId,
            googleSpaceName: room.googleSpaceName,
            googleMeetingUri: room.googleMeetingUri,
            googleMeetingCode: room.googleMeetingCode,
            scheduledAt: room.scheduledAt ? new Date(room.scheduledAt) : null,
            scheduledEndAt: room.scheduledEndAt ? new Date(room.scheduledEndAt) : null,
            timezone: room.timezone,
            relatedEntityType: room.relatedEntityType,
            relatedEntityId: room.relatedEntityId,
            googleAccessType: room.googleAccessType,
            googleSyncStatus: room.googleSyncStatus,
            createdAt: new Date(room.createdAt),
          },
        });
      } catch { /* non-critical */ }
    });
  }

  private persistParticipantAsync(p: LiveRoomParticipant): void {
    setImmediate(async () => {
      try {
        const prisma = this.getPrisma();
        if (!prisma) return;
        await (prisma as any).liveRoomParticipant.upsert({
          where: { id: p.id },
          update: { status: p.status, role: p.role, googleMemberName: p.googleMemberName, googleRole: p.googleRole, leftAt: p.leftAt ? new Date(p.leftAt) : null },
          create: { id: p.id, roomId: p.roomId, userId: p.userId, role: p.role, status: p.status, googleMemberName: p.googleMemberName, googleRole: p.googleRole, createdAt: new Date(p.createdAt) },
        });
      } catch { /* non-critical */ }
    });
  }

  private persistEventAsync(roomId: string, event: LiveRoomEvent): void {
    setImmediate(async () => {
      try {
        const prisma = this.getPrisma();
        if (!prisma) return;
        await (prisma as any).liveRoomEvent.create({
          data: { id: event.id, roomId, actorId: event.actorId, eventType: event.eventType, description: event.description, metadata: event.metadata as any, createdAt: new Date(event.createdAt) },
        });
      } catch { /* non-critical */ }
    });
  }

  // --------------------------------------------------------------------------
  // CRÉATION D'UNE RÉUNION
  // --------------------------------------------------------------------------

  /**
   * Crée une réunion TradeLink et l'espace Google Meet correspondant.
   * Contrainte : l'organisateur doit avoir connecté son compte Google
   * et accordé le scope meetings.space.created.
   *
   * Si le compte Google n'est pas connecté, la réunion est créée en état
   * PENDING_GOOGLE_SETUP pour permettre une tentative ultérieure.
   */
  public async createLiveRoom(params: {
    title: string;
    description?: string;
    type?: LiveRoomType;
    organizerId: string;
    organizerName: string;
    organizerEmail: string;
    organizationId?: string;
    scheduledAt?: string;
    scheduledEndAt?: string;
    timezone?: string;
    relatedEntityType?: string;
    relatedEntityId?: string;
    googleAccessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED';
    isImmediate?: boolean;
    invitedUserIds?: string[];
    invitedUserEmails?: string[];
  }): Promise<{
    room: LiveRoomRecord;
    googleSpaceCreated: boolean;
    requiresGoogleSetup: boolean;
    googleSetupUrl?: string;
  }> {
    const roomId = `lr-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();

    // Vérifier si l'organisateur a les droits Google Meet
    const hasGoogleCapability = googleOAuthService.hasGoogleCapability(
      params.organizerId,
      'MEET_SPACE_CREATE'
    );

    let googleSpaceName: string | undefined;
    let googleMeetingUri: string | undefined;
    let googleMeetingCode: string | undefined;
    let status: LiveRoomStatus = 'SCHEDULED';
    let googleSyncStatus: 'NOT_APPLICABLE' | 'SYNCED' | 'PENDING' | 'FAILED' = 'PENDING';
    let googleSpaceCreated = false;
    let requiresGoogleSetup = false;

    if (hasGoogleCapability) {
      // Créer l'espace Google Meet immédiatement
      try {
        const space = await googleMeetApiService.createSpace({
          userId: params.organizerId,
          accessType: params.googleAccessType || 'TRUSTED',
          entryPointAccess: 'ALL',
        });

        googleSpaceName = space.name;
        googleMeetingUri = space.meetingUri;
        googleMeetingCode = space.meetingCode || this.extractMeetingCode(space.meetingUri);
        status = params.isImmediate ? 'LIVE' : 'SCHEDULED';
        googleSyncStatus = 'SYNCED';
        googleSpaceCreated = true;

        this.addEvent(roomId, {
          actorId: params.organizerId,
          eventType: 'GOOGLE_SPACE_CREATED',
          description: `Espace Google Meet créé : ${googleSpaceName}`,
          metadata: { spaceName: googleSpaceName, meetingUri: googleMeetingUri },
        });
      } catch (err) {
        // Échec de création Meet — sauvegarder en état FAILED mais conserver la réunion TradeLink
        status = 'PENDING_GOOGLE_SETUP';
        googleSyncStatus = 'FAILED';
        const errorMsg = err instanceof Error ? err.message : String(err);

        this.addEvent(roomId, {
          actorId: params.organizerId,
          eventType: 'GOOGLE_SPACE_FAILED',
          description: `Échec création espace Google Meet : ${errorMsg}`,
          metadata: { error: errorMsg },
        });
      }
    } else {
      // Pas de compte Google connecté → réunion en attente de configuration
      status = 'PENDING_GOOGLE_SETUP';
      requiresGoogleSetup = true;
      googleSyncStatus = 'NOT_APPLICABLE';
    }

    const room: LiveRoomRecord = {
      id: roomId,
      title: params.title,
      description: params.description,
      type: params.type || 'BUSINESS_MEETING',
      status,
      organizerId: params.organizerId,
      organizerName: params.organizerName,
      organizerEmail: params.organizerEmail,
      organizationId: params.organizationId,
      googleSpaceName,
      googleMeetingUri,
      googleMeetingCode,
      scheduledAt: params.scheduledAt,
      scheduledEndAt: params.scheduledEndAt,
      timezone: params.timezone || 'Africa/Casablanca',
      relatedEntityType: params.relatedEntityType,
      relatedEntityId: params.relatedEntityId,
      googleAccessType: params.googleAccessType || 'TRUSTED',
      googleSyncStatus,
      lastGoogleSyncAt: googleSpaceCreated ? now : undefined,
      createdAt: now,
      updatedAt: now,
    };

    liveRoomStore.set(roomId, room);
    this.persistRoomAsync(room);
    participantStore.set(roomId, []);
    invitationStore.set(roomId, []);

    // Ajouter l'organisateur comme participant
    this.addParticipant({
      roomId,
      userId: params.organizerId,
      userName: params.organizerName,
      userEmail: params.organizerEmail,
      role: 'ORGANIZER',
      status: 'ACCEPTED',
    });

    this.addEvent(roomId, {
      actorId: params.organizerId,
      eventType: 'ROOM_CREATED',
      description: `Réunion créée : ${params.title}`,
      metadata: {
        type: params.type,
        googleSpaceCreated,
        scheduledAt: params.scheduledAt,
      },
    });

    return {
      room,
      googleSpaceCreated,
      requiresGoogleSetup,
    };
  }

  /**
   * Finalise la configuration Google Meet pour une réunion en état
   * PENDING_GOOGLE_SETUP (après connexion du compte Google).
   */
  public async setupGoogleMeetForRoom(params: {
    roomId: string;
    organizerId: string;
  }): Promise<LiveRoomRecord> {
    const room = this.getRoom(params.roomId);
    if (!room) {
      throw new Error(`ROOM_NOT_FOUND: ${params.roomId}`);
    }

    if (room.organizerId !== params.organizerId) {
      throw new Error('FORBIDDEN: Seul l\'organisateur peut configurer l\'espace Google Meet.');
    }

    if (!googleOAuthService.hasGoogleCapability(params.organizerId, 'MEET_SPACE_CREATE')) {
      throw new Error('GOOGLE_SCOPE_MISSING: Connectez votre compte Google avant de créer l\'espace Meet.');
    }

    try {
      const space = await googleMeetApiService.createSpace({
        userId: params.organizerId,
        accessType: room.googleAccessType || 'TRUSTED',
        entryPointAccess: 'ALL',
      });

      const updated: LiveRoomRecord = {
        ...room,
        googleSpaceName: space.name,
        googleMeetingUri: space.meetingUri,
        googleMeetingCode: space.meetingCode || this.extractMeetingCode(space.meetingUri),
        status: 'SCHEDULED',
        googleSyncStatus: 'SYNCED',
        lastGoogleSyncAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      liveRoomStore.set(params.roomId, updated);
      this.persistRoomAsync(updated);

      this.addEvent(params.roomId, {
        actorId: params.organizerId,
        eventType: 'GOOGLE_SPACE_CREATED',
        description: `Espace Google Meet configuré : ${space.name}`,
        metadata: { spaceName: space.name, meetingUri: space.meetingUri },
      });

      return updated;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.addEvent(params.roomId, {
        actorId: params.organizerId,
        eventType: 'GOOGLE_SPACE_FAILED',
        description: `Échec configuration espace Meet : ${errorMsg}`,
        metadata: { error: errorMsg },
      });
      throw err;
    }
  }

  // --------------------------------------------------------------------------
  // INVITATIONS
  // --------------------------------------------------------------------------

  public sendInvitation(params: {
    roomId: string;
    invitedUserId: string;
    invitedUserName: string;
    invitedUserEmail: string;
    invitedById: string;
    invitedByName: string;
    message?: string;
    expiresInHours?: number;
  }): LiveRoomInvitation {
    const room = this.getRoom(params.roomId);
    if (!room) throw new Error(`ROOM_NOT_FOUND: ${params.roomId}`);

    // Vérifier qu'une invitation n'existe pas déjà
    const existing = (invitationStore.get(params.roomId) || []).find(
      (i) => i.invitedUserId === params.invitedUserId
    );
    if (existing && existing.status === 'PENDING') {
      throw new Error('INVITATION_ALREADY_PENDING: Une invitation est déjà en attente pour cet utilisateur.');
    }

    const expiresAt = params.expiresInHours
      ? new Date(Date.now() + params.expiresInHours * 3600 * 1000).toISOString()
      : new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(); // 7 jours par défaut

    const invitation: LiveRoomInvitation = {
      id: `inv-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
      roomId: params.roomId,
      invitedUserId: params.invitedUserId,
      invitedUserName: params.invitedUserName,
      invitedUserEmail: params.invitedUserEmail,
      invitedById: params.invitedById,
      invitedByName: params.invitedByName,
      status: 'PENDING',
      message: params.message,
      expiresAt,
      createdAt: new Date().toISOString(),
    };

    const invitations = invitationStore.get(params.roomId) || [];
    // Si une ancienne invitation existait (refusée/annulée), la remplacer
    const filteredInvitations = invitations.filter(
      (i) => i.invitedUserId !== params.invitedUserId
    );
    filteredInvitations.push(invitation);
    invitationStore.set(params.roomId, filteredInvitations);

    this.addEvent(params.roomId, {
      actorId: params.invitedById,
      eventType: 'INVITATION_SENT',
      description: `Invitation envoyée à ${params.invitedUserEmail}`,
      metadata: { invitationId: invitation.id, invitedUserId: params.invitedUserId },
    });

    return invitation;
  }

  public respondToInvitation(params: {
    roomId: string;
    invitedUserId: string;
    response: 'ACCEPTED' | 'DECLINED';
  }): LiveRoomInvitation {
    const invitations = invitationStore.get(params.roomId) || [];
    const invitation = invitations.find(
      (i) => i.invitedUserId === params.invitedUserId && i.status === 'PENDING'
    );

    if (!invitation) {
      throw new Error('INVITATION_NOT_FOUND: Aucune invitation en attente trouvée.');
    }

    // Vérifier l'expiration
    if (invitation.expiresAt && new Date(invitation.expiresAt) < new Date()) {
      invitation.status = 'EXPIRED';
      invitationStore.set(params.roomId, invitations);
      throw new Error('INVITATION_EXPIRED: Cette invitation a expiré.');
    }

    invitation.status = params.response;
    invitation.respondedAt = new Date().toISOString();
    invitationStore.set(params.roomId, invitations);

    // Si accepté, ajouter comme participant
    if (params.response === 'ACCEPTED') {
      this.addParticipant({
        roomId: params.roomId,
        userId: invitation.invitedUserId,
        userName: invitation.invitedUserName,
        userEmail: invitation.invitedUserEmail,
        role: 'PARTICIPANT',
        status: 'ACCEPTED',
      });
    }

    this.addEvent(params.roomId, {
      actorId: params.invitedUserId,
      eventType: params.response === 'ACCEPTED' ? 'INVITATION_ACCEPTED' : 'INVITATION_DECLINED',
      description: `Invitation ${params.response === 'ACCEPTED' ? 'acceptée' : 'refusée'} par ${invitation.invitedUserEmail}`,
      metadata: { invitationId: invitation.id },
    });

    return invitation;
  }

  public cancelInvitation(params: {
    roomId: string;
    invitedUserId: string;
    cancelledById: string;
  }): LiveRoomInvitation {
    const invitations = invitationStore.get(params.roomId) || [];
    const invitation = invitations.find(
      (i) => i.invitedUserId === params.invitedUserId && i.status === 'PENDING'
    );

    if (!invitation) {
      throw new Error('INVITATION_NOT_FOUND: Aucune invitation en attente trouvée.');
    }

    invitation.status = 'CANCELLED';
    invitation.respondedAt = new Date().toISOString();
    invitationStore.set(params.roomId, invitations);

    this.addEvent(params.roomId, {
      actorId: params.cancelledById,
      eventType: 'INVITATION_CANCELLED',
      description: `Invitation annulée pour ${invitation.invitedUserEmail}`,
      metadata: { invitationId: invitation.id },
    });

    return invitation;
  }

  // --------------------------------------------------------------------------
  // PARTICIPANTS
  // --------------------------------------------------------------------------

  private addParticipant(params: {
    roomId: string;
    userId: string;
    userName: string;
    userEmail: string;
    role: ParticipantRole;
    status: ParticipantStatus;
  }): LiveRoomParticipant {
    const participants = participantStore.get(params.roomId) || [];

    // Éviter les doublons
    const existing = participants.find((p) => p.userId === params.userId);
    if (existing) {
      existing.role = params.role;
      existing.status = params.status;
      participantStore.set(params.roomId, participants);
      return existing;
    }

    const participant: LiveRoomParticipant = {
      id: `lrp-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
      roomId: params.roomId,
      userId: params.userId,
      userName: params.userName,
      userEmail: params.userEmail,
      role: params.role,
      status: params.status,
      createdAt: new Date().toISOString(),
    };

    participants.push(participant);
    participantStore.set(params.roomId, participants);
    this.persistParticipantAsync(participant);
    return participant;
  }

  /**
   * Synchronise un participant TradeLink avec un membre Google Meet.
   * Un participant TradeLink n'est pas automatiquement un membre Google.
   * Le rôle COHOST Google ≠ rôle TradeLink.
   */
  public async syncParticipantWithGoogleMember(params: {
    roomId: string;
    userId: string;
    userEmail: string;
    organizerId: string;
    assignAsCoHost?: boolean;
  }): Promise<{ synced: boolean; googleMemberName?: string; googleRole?: string; error?: string }> {
    const room = this.getRoom(params.roomId);
    if (!room?.googleSpaceName) {
      return { synced: false, error: 'Pas d\'espace Google Meet associé à cette réunion.' };
    }

    const participants = participantStore.get(params.roomId) || [];
    const participant = participants.find((p) => p.userId === params.userId);
    if (!participant) {
      return { synced: false, error: 'Participant introuvable dans TradeLink.' };
    }

    try {
      // Vérifier si un membre Google existe déjà
      const membersResult = await googleMeetApiService.listMembers({
        userId: params.organizerId,
        spaceName: room.googleSpaceName,
      });

      const existingMember = (membersResult.members || []).find(
        (m) => m.email === params.userEmail
      );

      if (existingMember) {
        // Mettre à jour le rôle si nécessaire
        if (params.assignAsCoHost && existingMember.role !== 'COHOST') {
          const updated = await googleMeetApiService.updateMember({
            userId: params.organizerId,
            memberName: existingMember.name,
            role: 'COHOST',
          });
          participant.googleMemberName = updated.name;
          participant.googleRole = updated.role;
        } else {
          participant.googleMemberName = existingMember.name;
          participant.googleRole = existingMember.role;
        }
      } else {
        // Ajouter le membre à Google Meet
        const member = await googleMeetApiService.addMember({
          userId: params.organizerId,
          spaceName: room.googleSpaceName,
          memberEmail: params.userEmail,
          role: params.assignAsCoHost ? 'COHOST' : undefined,
        });
        participant.googleMemberName = member.name;
        participant.googleRole = member.role;
      }

      participantStore.set(params.roomId, participants);
      this.persistParticipantAsync(participant);

      this.addEvent(params.roomId, {
        actorId: params.organizerId,
        eventType: 'GOOGLE_SYNC_SUCCESS',
        description: `Participant ${params.userEmail} synchronisé avec Google Meet`,
        metadata: {
          googleMemberName: participant.googleMemberName,
          googleRole: participant.googleRole,
        },
      });

      return {
        synced: true,
        googleMemberName: participant.googleMemberName,
        googleRole: participant.googleRole,
      };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.addEvent(params.roomId, {
        actorId: params.organizerId,
        eventType: 'GOOGLE_SYNC_FAILED',
        description: `Échec synchronisation participant ${params.userEmail} : ${errorMsg}`,
        metadata: { error: errorMsg },
      });
      return { synced: false, error: errorMsg };
    }
  }

  // --------------------------------------------------------------------------
  // CYCLE DE VIE D'UNE RÉUNION
  // --------------------------------------------------------------------------

  public async startRoom(params: {
    roomId: string;
    actorId: string;
  }): Promise<LiveRoomRecord> {
    const room = this.getRoomOrThrow(params.roomId);

    if (room.organizerId !== params.actorId) {
      throw new Error('FORBIDDEN: Seul l\'organisateur peut démarrer la réunion.');
    }

    if (room.status !== 'SCHEDULED' && room.status !== 'READY') {
      throw new Error(`INVALID_STATUS: La réunion ne peut pas démarrer depuis l'état ${room.status}.`);
    }

    const updated: LiveRoomRecord = {
      ...room,
      status: 'LIVE',
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    liveRoomStore.set(params.roomId, updated);
    this.persistRoomAsync(updated);

    this.addEvent(params.roomId, {
      actorId: params.actorId,
      eventType: 'MEETING_STARTED',
      description: `Réunion démarrée`,
    });

    return updated;
  }

  public async endRoom(params: {
    roomId: string;
    actorId: string;
    endGoogleConference?: boolean;
  }): Promise<LiveRoomRecord> {
    const room = this.getRoomOrThrow(params.roomId);

    if (room.organizerId !== params.actorId) {
      throw new Error('FORBIDDEN: Seul l\'organisateur peut terminer la réunion.');
    }

    // Terminer la conférence côté Google Meet si l'espace existe
    if (room.googleSpaceName && params.endGoogleConference !== false) {
      try {
        await googleMeetApiService.endActiveConference({
          userId: params.actorId,
          spaceName: room.googleSpaceName,
        });
      } catch (err) {
        // Logguer mais ne pas bloquer la terminaison TradeLink
        this.addEvent(params.roomId, {
          actorId: params.actorId,
          eventType: 'GOOGLE_SYNC_FAILED',
          description: `Impossible de terminer la conférence Google côté API : ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    const now = new Date().toISOString();
    const updated: LiveRoomRecord = {
      ...room,
      status: 'COMPLETED',
      endedAt: now,
      updatedAt: now,
    };

    liveRoomStore.set(params.roomId, updated);
    this.persistRoomAsync(updated);

    this.addEvent(params.roomId, {
      actorId: params.actorId,
      eventType: 'MEETING_ENDED',
      description: `Réunion terminée`,
    });

    return updated;
  }

  public cancelRoom(params: {
    roomId: string;
    actorId: string;
    reason?: string;
  }): LiveRoomRecord {
    const room = this.getRoomOrThrow(params.roomId);

    if (room.organizerId !== params.actorId) {
      throw new Error('FORBIDDEN: Seul l\'organisateur peut annuler la réunion.');
    }

    if (room.status === 'COMPLETED' || room.status === 'CANCELLED') {
      throw new Error(`INVALID_STATUS: La réunion est déjà ${room.status}.`);
    }

    const updated: LiveRoomRecord = {
      ...room,
      status: 'CANCELLED',
      updatedAt: new Date().toISOString(),
    };

    liveRoomStore.set(params.roomId, updated);
    this.persistRoomAsync(updated);

    this.addEvent(params.roomId, {
      actorId: params.actorId,
      eventType: 'MEETING_CANCELLED',
      description: `Réunion annulée${params.reason ? ` : ${params.reason}` : ''}`,
      metadata: { reason: params.reason },
    });

    return updated;
  }

  // --------------------------------------------------------------------------
  // SYNCHRONISATION APRÈS RÉUNION
  // --------------------------------------------------------------------------

  /**
   * Synchronise les artefacts Google Meet après la fin d'une réunion.
   * Affiche uniquement ce que Google renvoie réellement.
   */
  public async syncPostMeetingArtifacts(params: {
    roomId: string;
    organizerId: string;
  }): Promise<LiveRoomArtifacts> {
    const room = this.getRoomOrThrow(params.roomId);

    if (!room.googleSpaceName) {
      return {
        conferenceRecords: [],
        recordings: [],
        transcripts: [],
        smartNotes: [],
        participants: [],
        syncedAt: new Date().toISOString(),
        errors: [{ resource: 'googleSpace', error: 'Pas d\'espace Google Meet associé.' }],
      };
    }

    const syncData = await googleMeetApiService.syncConferenceData({
      userId: params.organizerId,
      spaceName: room.googleSpaceName,
    });

    // Mettre à jour le conferenceRecordName si trouvé
    if (syncData.conferenceRecords.length > 0) {
      const updated: LiveRoomRecord = {
        ...room,
        conferenceRecordName: syncData.conferenceRecords[0].name,
        googleSyncStatus: 'SYNCED',
        lastGoogleSyncAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      liveRoomStore.set(params.roomId, updated);
      this.persistRoomAsync(updated);
    }

    this.addEvent(params.roomId, {
      actorId: params.organizerId,
      eventType: 'GOOGLE_SYNC_SUCCESS',
      description: `Synchronisation post-réunion : ${syncData.conferenceRecords.length} records, ${syncData.recordings.length} enregistrements`,
      metadata: {
        conferenceRecordsCount: syncData.conferenceRecords.length,
        recordingsCount: syncData.recordings.length,
        transcriptsCount: syncData.transcripts.length,
        smartNotesCount: syncData.smartNotes.length,
        errorsCount: syncData.errors.length,
      },
    });

    return {
      conferenceRecords: syncData.conferenceRecords.map((r) => ({
        name: r.name,
        startTime: r.startTime,
        endTime: r.endTime,
      })),
      recordings: syncData.recordings.map((r) => ({
        name: r.name,
        state: r.state,
        driveExportUri: r.driveDestination?.exportUri,
      })),
      transcripts: syncData.transcripts.map((t) => ({
        name: t.name,
        state: t.state,
        docsExportUri: t.docsDestination?.exportUri,
      })),
      smartNotes: syncData.smartNotes.map((n) => ({
        name: n.name,
        state: n.state,
        docsExportUri: n.docsDestination?.exportUri,
      })),
      participants: syncData.participants.map((p) => ({
        name: p.name,
        earliestStartTime: p.earliestStartTime,
        displayName: p.signedinUser?.displayName || p.anonymousUser?.displayName,
      })),
      syncedAt: new Date().toISOString(),
      errors: syncData.errors,
    };
  }

  // --------------------------------------------------------------------------
  // LECTURE ET LISTES
  // --------------------------------------------------------------------------

  public getRoom(roomId: string): LiveRoomRecord | undefined {
    return liveRoomStore.get(roomId);
  }

  private getRoomOrThrow(roomId: string): LiveRoomRecord {
    const room = liveRoomStore.get(roomId);
    if (!room) throw new Error(`ROOM_NOT_FOUND: ${roomId}`);
    return room;
  }

  public getRoomWithDetails(roomId: string): LiveRoomRecord | undefined {
    const room = liveRoomStore.get(roomId);
    if (!room) return undefined;

    return {
      ...room,
      participants: participantStore.get(roomId) || [],
      invitations: invitationStore.get(roomId) || [],
    };
  }

  public listRoomsByOrganizer(organizerId: string): LiveRoomRecord[] {
    return Array.from(liveRoomStore.values())
      .filter((r) => r.organizerId === organizerId)
      .sort((a, b) => (a.scheduledAt || a.createdAt) > (b.scheduledAt || b.createdAt) ? -1 : 1);
  }

  public listRoomsByOrganization(organizationId: string): LiveRoomRecord[] {
    return Array.from(liveRoomStore.values())
      .filter((r) => r.organizationId === organizationId)
      .sort((a, b) => (a.scheduledAt || a.createdAt) > (b.scheduledAt || b.createdAt) ? -1 : 1);
  }

  public listInvitationsForUser(userId: string): Array<LiveRoomInvitation & { room: LiveRoomRecord | undefined }> {
    const result: Array<LiveRoomInvitation & { room: LiveRoomRecord | undefined }> = [];

    for (const [roomId, invitations] of invitationStore.entries()) {
      for (const inv of invitations) {
        if (inv.invitedUserId === userId) {
          result.push({ ...inv, room: liveRoomStore.get(roomId) });
        }
      }
    }

    return result.sort((a, b) => a.createdAt > b.createdAt ? -1 : 1);
  }

  public listParticipants(roomId: string): LiveRoomParticipant[] {
    return participantStore.get(roomId) || [];
  }

  public listEvents(roomId: string): LiveRoomEvent[] {
    return (eventStore.get(roomId) || []).sort((a, b) => a.createdAt > b.createdAt ? -1 : 1);
  }

  public getUserAccessibleRooms(params: {
    userId: string;
    organizationId?: string;
    role: string;
  }): LiveRoomRecord[] {
    if (params.role === 'ADMIN') {
      return Array.from(liveRoomStore.values());
    }

    return Array.from(liveRoomStore.values()).filter((room) => {
      // Organisateur
      if (room.organizerId === params.userId) return true;

      // Participant
      const participants = participantStore.get(room.id) || [];
      if (participants.some((p) => p.userId === params.userId)) return true;

      // Invitation reçue
      const invitations = invitationStore.get(room.id) || [];
      if (invitations.some((i) => i.invitedUserId === params.userId && i.status !== 'CANCELLED')) {
        return true;
      }

      // Même organisation (réunions non privées)
      if (params.organizationId && room.organizationId === params.organizationId) {
        return true;
      }

      return false;
    });
  }

  // --------------------------------------------------------------------------
  // VÉRIFICATION DES DROITS D'ACCÈS AU LIEN GOOGLE MEET
  // --------------------------------------------------------------------------

  /**
   * Vérifie si un utilisateur est autorisé à rejoindre une réunion Google Meet.
   * Retourne le lien Meet uniquement si l'accès est autorisé.
   */
  public authorizeJoinGoogleMeet(params: {
    roomId: string;
    userId: string;
    role: string;
  }): { authorized: boolean; meetingUri?: string; reason?: string } {
    const room = liveRoomStore.get(params.roomId);

    if (!room) {
      return { authorized: false, reason: 'ROOM_NOT_FOUND' };
    }

    if (!room.googleMeetingUri) {
      return { authorized: false, reason: 'NO_GOOGLE_MEET_URI: La réunion n\'a pas d\'espace Google Meet configuré.' };
    }

    if (room.status === 'CANCELLED') {
      return { authorized: false, reason: 'ROOM_CANCELLED' };
    }

    if (room.status === 'COMPLETED') {
      return { authorized: false, reason: 'ROOM_COMPLETED' };
    }

    // Admin : toujours autorisé
    if (params.role === 'ADMIN') {
      return { authorized: true, meetingUri: room.googleMeetingUri };
    }

    // Organisateur
    if (room.organizerId === params.userId) {
      return { authorized: true, meetingUri: room.googleMeetingUri };
    }

    // Participant accepté
    const participants = participantStore.get(params.roomId) || [];
    const participant = participants.find(
      (p) => p.userId === params.userId &&
        (p.status === 'ACCEPTED' || p.status === 'JOINED')
    );
    if (participant) {
      return { authorized: true, meetingUri: room.googleMeetingUri };
    }

    // Invitation acceptée
    const invitations = invitationStore.get(params.roomId) || [];
    const invitation = invitations.find(
      (i) => i.invitedUserId === params.userId && i.status === 'ACCEPTED'
    );
    if (invitation) {
      return { authorized: true, meetingUri: room.googleMeetingUri };
    }

    return { authorized: false, reason: 'NOT_AUTHORIZED: Vous n\'êtes pas autorisé à rejoindre cette réunion.' };
  }

  // --------------------------------------------------------------------------
  // STATISTIQUES ADMIN
  // --------------------------------------------------------------------------

  public getAdminStats(): {
    total: number;
    byStatus: Record<string, number>;
    totalParticipants: number;
    totalInvitations: number;
    pendingInvitations: number;
    googleMeetRooms: number;
  } {
    const rooms = Array.from(liveRoomStore.values());
    const byStatus: Record<string, number> = {};

    for (const room of rooms) {
      byStatus[room.status] = (byStatus[room.status] || 0) + 1;
    }

    let totalParticipants = 0;
    let totalInvitations = 0;
    let pendingInvitations = 0;

    for (const participants of participantStore.values()) {
      totalParticipants += participants.length;
    }
    for (const invitations of invitationStore.values()) {
      totalInvitations += invitations.length;
      pendingInvitations += invitations.filter((i) => i.status === 'PENDING').length;
    }

    return {
      total: rooms.length,
      byStatus,
      totalParticipants,
      totalInvitations,
      pendingInvitations,
      googleMeetRooms: rooms.filter((r) => r.googleSpaceName).length,
    };
  }

  // --------------------------------------------------------------------------
  // HELPERS PRIVÉS
  // --------------------------------------------------------------------------

  private addEvent(roomId: string, event: Omit<LiveRoomEvent, 'id' | 'roomId' | 'createdAt'>): void {
    const events = eventStore.get(roomId) || [];
    const newEvent: LiveRoomEvent = {
      id: `lre-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
      roomId,
      ...event,
      createdAt: new Date().toISOString(),
    };
    events.push(newEvent);
    eventStore.set(roomId, events);
    this.persistEventAsync(roomId, newEvent);
  }

  private extractMeetingCode(meetingUri?: string): string | undefined {
    if (!meetingUri) return undefined;
    const match = meetingUri.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
    return match ? match[1].toLowerCase() : undefined;
  }
}

// Export singleton
export const roomLiveService = RoomLiveService.getInstance();
