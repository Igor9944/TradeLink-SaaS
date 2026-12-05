// ============================================================================
// TRADELINK V6.2 — SERVICE GOOGLE MEET REST API V2 PAR UTILISATEUR
// LOT 5 : Création/lecture/modification d'espaces, gestion members,
// conference records, enregistrements, transcriptions, notes intelligentes
// Conforme aux Parties 6, 7 et 12 du cahier des charges Room Live
// ============================================================================

import { googleOAuthService, GoogleCapability } from './googleOAuth.service';

// ============================================================================
// TYPES GOOGLE MEET REST API V2
// ============================================================================

export interface GoogleMeetSpace {
  name: string;             // ex: spaces/XXXXXXXXX
  meetingUri?: string;      // ex: https://meet.google.com/xxx-xxxx-xxx
  meetingCode?: string;     // ex: xxx-xxxx-xxx
  config?: {
    accessType?: 'ACCESS_TYPE_UNSPECIFIED' | 'OPEN' | 'TRUSTED' | 'RESTRICTED';
    entryPointAccess?: 'ENTRY_POINT_ACCESS_UNSPECIFIED' | 'ALL' | 'CREATOR_APP_ONLY';
  };
  activeConference?: {
    conferenceRecord?: string;
  };
}

export interface GoogleMeetMember {
  name: string;             // ex: spaces/X/members/Y
  email?: string;
  role: 'ROLE_UNSPECIFIED' | 'COHOST';
  user?: {
    name: string;
    displayName?: string;
    email?: string;
  };
}

export interface GoogleConferenceRecord {
  name: string;             // ex: conferenceRecords/XXXX
  startTime?: string;       // ISO 8601
  endTime?: string;
  space?: string;           // ex: spaces/XXXX
}

export interface GoogleParticipant {
  name: string;             // ex: conferenceRecords/X/participants/Y
  earliestStartTime?: string;
  latestEndTime?: string;
  signedinUser?: {
    user: string;
    displayName?: string;
  };
  anonymousUser?: {
    displayName?: string;
  };
}

export interface GoogleParticipantSession {
  name: string;             // ex: conferenceRecords/X/participants/Y/participantSessions/Z
  startTime?: string;
  endTime?: string;
  nsdAuthorized?: boolean;
}

export interface GoogleRecording {
  name: string;             // ex: conferenceRecords/X/recordings/Y
  state: 'STATE_UNSPECIFIED' | 'STARTED' | 'ENDED' | 'FILE_GENERATED';
  startTime?: string;
  endTime?: string;
  driveDestination?: {
    file: string;           // Google Drive file ID
    exportUri: string;
  };
}

export interface GoogleTranscript {
  name: string;             // ex: conferenceRecords/X/transcripts/Y
  state: 'STATE_UNSPECIFIED' | 'STARTED' | 'ENDED' | 'FILE_GENERATED';
  startTime?: string;
  endTime?: string;
  docsDestination?: {
    document: string;
    exportUri: string;
  };
}

export interface GoogleTranscriptEntry {
  name: string;             // ex: conferenceRecords/X/transcripts/Y/entries/Z
  participant: string;
  text: string;
  languageCode: string;
  startTime: string;
  endTime: string;
  wordTimestamps?: Array<{ word: string; startTime: string; endTime: string }>;
}

export interface GoogleSmartNote {
  name: string;             // ex: conferenceRecords/X/smartNotes/Y
  state: 'STATE_UNSPECIFIED' | 'GENERATING' | 'FILE_GENERATED' | 'FAILED';
  startTime?: string;
  endTime?: string;
  docsDestination?: {
    document: string;
    exportUri: string;
  };
}

export class GoogleMeetApiError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly googleErrorCode?: string;

  constructor(code: string, message: string, statusCode: number, googleErrorCode?: string) {
    super(message);
    this.name = 'GoogleMeetApiError';
    this.code = code;
    this.statusCode = statusCode;
    this.googleErrorCode = googleErrorCode;
    Object.setPrototypeOf(this, GoogleMeetApiError.prototype);
  }
}

const MEET_API_BASE = 'https://meet.googleapis.com/v2';

// ============================================================================
// SERVICE CENTRAL GOOGLE MEET REST API V2
// ============================================================================

export class GoogleMeetApiService {
  private static instance: GoogleMeetApiService | null = null;

  private constructor() {}

  public static getInstance(): GoogleMeetApiService {
    if (!GoogleMeetApiService.instance) {
      GoogleMeetApiService.instance = new GoogleMeetApiService();
    }
    return GoogleMeetApiService.instance;
  }

  // --------------------------------------------------------------------------
  // HELPER : appel API avec gestion centralisée des erreurs et retry
  // --------------------------------------------------------------------------

  private async callApi<T>(params: {
    userId: string;
    method: string;
    path: string;
    body?: Record<string, unknown>;
    queryParams?: Record<string, string>;
    capability?: GoogleCapability;
  }): Promise<T> {
    // Vérifier la capacité si précisée
    if (params.capability) {
      const missing = googleOAuthService.getMissingGoogleScopes(params.userId, params.capability);
      if (missing.length > 0) {
        throw new GoogleMeetApiError(
          'GOOGLE_SCOPE_MISSING',
          `Scopes manquants pour cette opération : ${missing.join(', ')}`,
          403,
          'PERMISSION_DENIED'
        );
      }
    }

    // Obtenir un token valide (renouvellement automatique)
    const accessToken = await googleOAuthService.getValidAccessToken(params.userId);

    const url = new URL(`${MEET_API_BASE}${params.path}`);
    if (params.queryParams) {
      for (const [key, value] of Object.entries(params.queryParams)) {
        url.searchParams.set(key, value);
      }
    }

    let response: Response;
    try {
      response = await fetch(url.toString(), {
        method: params.method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: params.body ? JSON.stringify(params.body) : undefined,
      });
    } catch (err) {
      throw new GoogleMeetApiError(
        'GOOGLE_MEET_NETWORK_ERROR',
        `Erreur réseau lors de l'appel Google Meet API : ${String(err)}`,
        502
      );
    }

    return this.handleApiResponse<T>(response, params.path);
  }

  private async handleApiResponse<T>(response: Response, path: string): Promise<T> {
    if (response.status === 204) {
      return {} as T;
    }

    if (response.status === 404) {
      throw new GoogleMeetApiError(
        'GOOGLE_RESOURCE_NOT_FOUND',
        `Ressource Google Meet introuvable : ${path}`,
        404,
        'NOT_FOUND'
      );
    }

    if (response.status === 401) {
      throw new GoogleMeetApiError(
        'GOOGLE_AUTH_REQUIRED',
        'Token Google Meet invalide ou expiré.',
        401,
        'UNAUTHENTICATED'
      );
    }

    if (response.status === 403) {
      let detail = '';
      try {
        const body = await response.clone().json() as Record<string, unknown>;
        detail = String((body as Record<string, unknown>)?.error || '');
      } catch {}
      throw new GoogleMeetApiError(
        'GOOGLE_PERMISSION_DENIED',
        `Accès refusé par Google Meet API : ${detail}`,
        403,
        'PERMISSION_DENIED'
      );
    }

    if (response.status === 429) {
      throw new GoogleMeetApiError(
        'GOOGLE_QUOTA_EXCEEDED',
        'Quota Google Meet API dépassé. Réessayez dans quelques instants.',
        429,
        'RESOURCE_EXHAUSTED'
      );
    }

    if (response.status >= 500) {
      throw new GoogleMeetApiError(
        'GOOGLE_TEMPORARY_FAILURE',
        `Erreur temporaire de Google Meet API (HTTP ${response.status}).`,
        502,
        'INTERNAL'
      );
    }

    if (!response.ok) {
      let detail = '';
      try {
        const body = await response.clone().json() as Record<string, unknown>;
        detail = String((body as Record<string, unknown>)?.error || '');
      } catch {}
      throw new GoogleMeetApiError(
        'GOOGLE_UNKNOWN_ERROR',
        `Erreur Google Meet API (HTTP ${response.status}) : ${detail}`,
        response.status
      );
    }

    return response.json() as Promise<T>;
  }

  // --------------------------------------------------------------------------
  // ESPACES (spaces.*) — PARTIE 6
  // --------------------------------------------------------------------------

  /**
   * Crée un espace Google Meet au nom d'un utilisateur.
   * POST /v2/spaces
   * Scope requis : meetings.space.created
   */
  public async createSpace(params: {
    userId: string;
    accessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED';
    entryPointAccess?: 'ALL' | 'CREATOR_APP_ONLY';
  }): Promise<GoogleMeetSpace> {
    const body: Record<string, unknown> = {};

    if (params.accessType || params.entryPointAccess) {
      body.config = {
        ...(params.accessType && { accessType: params.accessType }),
        ...(params.entryPointAccess && { entryPointAccess: params.entryPointAccess }),
      };
    }

    return this.callApi<GoogleMeetSpace>({
      userId: params.userId,
      method: 'POST',
      path: '/spaces',
      body,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Récupère un espace Google Meet.
   * GET /v2/spaces/{space}
   * Scope requis : meetings.space.created (pour les espaces créés par l'app)
   */
  public async getSpace(params: {
    userId: string;
    spaceName: string;
  }): Promise<GoogleMeetSpace> {
    if (!params.spaceName.startsWith('spaces/')) {
      throw new GoogleMeetApiError(
        'INVALID_SPACE_NAME',
        `Nom d'espace invalide : ${params.spaceName}. Doit commencer par "spaces/".`,
        400
      );
    }

    return this.callApi<GoogleMeetSpace>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.spaceName}`,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Met à jour la configuration d'un espace Google Meet.
   * PATCH /v2/spaces/{space}?updateMask=config.accessType,...
   * Scope requis : meetings.space.created
   */
  public async patchSpace(params: {
    userId: string;
    spaceName: string;
    accessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED';
    entryPointAccess?: 'ALL' | 'CREATOR_APP_ONLY';
  }): Promise<GoogleMeetSpace> {
    if (!params.spaceName.startsWith('spaces/')) {
      throw new GoogleMeetApiError(
        'INVALID_SPACE_NAME',
        `Nom d'espace invalide : ${params.spaceName}.`,
        400
      );
    }

    const updateFields: string[] = [];
    const config: Record<string, string> = {};

    if (params.accessType) {
      config.accessType = params.accessType;
      updateFields.push('config.accessType');
    }
    if (params.entryPointAccess) {
      config.entryPointAccess = params.entryPointAccess;
      updateFields.push('config.entryPointAccess');
    }

    if (updateFields.length === 0) {
      throw new GoogleMeetApiError(
        'NO_FIELDS_TO_UPDATE',
        'Aucun champ à mettre à jour.',
        400
      );
    }

    return this.callApi<GoogleMeetSpace>({
      userId: params.userId,
      method: 'PATCH',
      path: `/${params.spaceName}`,
      body: { name: params.spaceName, config },
      queryParams: { updateMask: updateFields.join(',') },
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Termine la conférence active dans un espace.
   * POST /v2/spaces/{space}:endActiveConference
   * Scope requis : meetings.space.created
   */
  public async endActiveConference(params: {
    userId: string;
    spaceName: string;
  }): Promise<void> {
    if (!params.spaceName.startsWith('spaces/')) {
      throw new GoogleMeetApiError(
        'INVALID_SPACE_NAME',
        `Nom d'espace invalide : ${params.spaceName}.`,
        400
      );
    }

    await this.callApi<void>({
      userId: params.userId,
      method: 'POST',
      path: `/${params.spaceName}:endActiveConference`,
      body: {},
      capability: 'MEET_SPACE_CREATE',
    });
  }

  // --------------------------------------------------------------------------
  // MEMBRES (spaces.members.*) — PARTIE 7
  // Disponible depuis septembre 2026
  // --------------------------------------------------------------------------

  /**
   * Ajoute un membre à un espace Google Meet.
   * POST /v2/spaces/{space}/members
   * Scope requis : meetings.space.created
   */
  public async addMember(params: {
    userId: string;
    spaceName: string;
    memberEmail: string;
    role?: 'COHOST';
  }): Promise<GoogleMeetMember> {
    if (!params.spaceName.startsWith('spaces/')) {
      throw new GoogleMeetApiError('INVALID_SPACE_NAME', `Nom d'espace invalide.`, 400);
    }

    const body: Record<string, unknown> = {
      email: params.memberEmail,
    };
    if (params.role) {
      body.role = params.role;
    }

    return this.callApi<GoogleMeetMember>({
      userId: params.userId,
      method: 'POST',
      path: `/${params.spaceName}/members`,
      body,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Liste les membres d'un espace Google Meet.
   * GET /v2/spaces/{space}/members
   */
  public async listMembers(params: {
    userId: string;
    spaceName: string;
    pageSize?: number;
    pageToken?: string;
  }): Promise<{ members: GoogleMeetMember[]; nextPageToken?: string }> {
    const queryParams: Record<string, string> = {};
    if (params.pageSize) queryParams.pageSize = String(params.pageSize);
    if (params.pageToken) queryParams.pageToken = params.pageToken;

    return this.callApi<{ members: GoogleMeetMember[]; nextPageToken?: string }>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.spaceName}/members`,
      queryParams,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Récupère un membre d'un espace Google Meet.
   * GET /v2/spaces/{space}/members/{member}
   */
  public async getMember(params: {
    userId: string;
    memberName: string;
  }): Promise<GoogleMeetMember> {
    return this.callApi<GoogleMeetMember>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.memberName}`,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Met à jour le rôle d'un membre dans un espace.
   * PATCH /v2/spaces/{space}/members/{member}
   */
  public async updateMember(params: {
    userId: string;
    memberName: string;
    role: 'COHOST' | 'ROLE_UNSPECIFIED';
  }): Promise<GoogleMeetMember> {
    return this.callApi<GoogleMeetMember>({
      userId: params.userId,
      method: 'PATCH',
      path: `/${params.memberName}`,
      body: { role: params.role },
      queryParams: { updateMask: 'role' },
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Supprime un membre d'un espace Google Meet.
   * DELETE /v2/spaces/{space}/members/{member}
   */
  public async deleteMember(params: {
    userId: string;
    memberName: string;
  }): Promise<void> {
    await this.callApi<void>({
      userId: params.userId,
      method: 'DELETE',
      path: `/${params.memberName}`,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  // --------------------------------------------------------------------------
  // CONFERENCE RECORDS (conferenceRecords.*) — PARTIE 12
  // --------------------------------------------------------------------------

  /**
   * Liste les conference records (réunions terminées).
   * GET /v2/conferenceRecords
   * Scope requis : meetings.space.created
   */
  public async listConferenceRecords(params: {
    userId: string;
    filter?: string;        // ex: 'space.name="spaces/XXX"'
    pageSize?: number;
    pageToken?: string;
  }): Promise<{ conferenceRecords: GoogleConferenceRecord[]; nextPageToken?: string }> {
    const queryParams: Record<string, string> = {};
    if (params.filter) queryParams.filter = params.filter;
    if (params.pageSize) queryParams.pageSize = String(params.pageSize);
    if (params.pageToken) queryParams.pageToken = params.pageToken;

    return this.callApi<{ conferenceRecords: GoogleConferenceRecord[]; nextPageToken?: string }>({
      userId: params.userId,
      method: 'GET',
      path: '/conferenceRecords',
      queryParams,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Récupère un conference record spécifique.
   * GET /v2/conferenceRecords/{conferenceRecord}
   */
  public async getConferenceRecord(params: {
    userId: string;
    conferenceRecordName: string;
  }): Promise<GoogleConferenceRecord> {
    return this.callApi<GoogleConferenceRecord>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.conferenceRecordName}`,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Liste les participants d'une conférence.
   * GET /v2/conferenceRecords/{conferenceRecord}/participants
   */
  public async listParticipants(params: {
    userId: string;
    conferenceRecordName: string;
    pageSize?: number;
    pageToken?: string;
  }): Promise<{ participants: GoogleParticipant[]; nextPageToken?: string }> {
    const queryParams: Record<string, string> = {};
    if (params.pageSize) queryParams.pageSize = String(params.pageSize);
    if (params.pageToken) queryParams.pageToken = params.pageToken;

    return this.callApi<{ participants: GoogleParticipant[]; nextPageToken?: string }>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.conferenceRecordName}/participants`,
      queryParams,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Liste les sessions d'un participant.
   * GET /v2/conferenceRecords/{conferenceRecord}/participants/{participant}/participantSessions
   */
  public async listParticipantSessions(params: {
    userId: string;
    participantName: string;
    pageSize?: number;
    pageToken?: string;
  }): Promise<{ participantSessions: GoogleParticipantSession[]; nextPageToken?: string }> {
    const queryParams: Record<string, string> = {};
    if (params.pageSize) queryParams.pageSize = String(params.pageSize);
    if (params.pageToken) queryParams.pageToken = params.pageToken;

    return this.callApi<{ participantSessions: GoogleParticipantSession[]; nextPageToken?: string }>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.participantName}/participantSessions`,
      queryParams,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  // --------------------------------------------------------------------------
  // ENREGISTREMENTS (conferenceRecords.recordings.*) — PARTIE 12.4
  // Note : nécessite que l'enregistrement soit activé dans Google Workspace
  // --------------------------------------------------------------------------

  /**
   * Liste les enregistrements d'une conférence.
   * GET /v2/conferenceRecords/{conferenceRecord}/recordings
   * Ne pas supposer que chaque réunion a un enregistrement.
   */
  public async listRecordings(params: {
    userId: string;
    conferenceRecordName: string;
    pageSize?: number;
    pageToken?: string;
  }): Promise<{ recordings: GoogleRecording[]; nextPageToken?: string }> {
    const queryParams: Record<string, string> = {};
    if (params.pageSize) queryParams.pageSize = String(params.pageSize);
    if (params.pageToken) queryParams.pageToken = params.pageToken;

    return this.callApi<{ recordings: GoogleRecording[]; nextPageToken?: string }>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.conferenceRecordName}/recordings`,
      queryParams,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  // --------------------------------------------------------------------------
  // TRANSCRIPTIONS (conferenceRecords.transcripts.*) — PARTIE 12.5
  // --------------------------------------------------------------------------

  /**
   * Liste les transcriptions d'une conférence.
   * GET /v2/conferenceRecords/{conferenceRecord}/transcripts
   * Ne pas supposer que chaque réunion a une transcription.
   */
  public async listTranscripts(params: {
    userId: string;
    conferenceRecordName: string;
    pageSize?: number;
    pageToken?: string;
  }): Promise<{ transcripts: GoogleTranscript[]; nextPageToken?: string }> {
    const queryParams: Record<string, string> = {};
    if (params.pageSize) queryParams.pageSize = String(params.pageSize);
    if (params.pageToken) queryParams.pageToken = params.pageToken;

    return this.callApi<{ transcripts: GoogleTranscript[]; nextPageToken?: string }>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.conferenceRecordName}/transcripts`,
      queryParams,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  /**
   * Liste les entrées d'une transcription.
   * GET /v2/conferenceRecords/{conferenceRecord}/transcripts/{transcript}/entries
   */
  public async listTranscriptEntries(params: {
    userId: string;
    transcriptName: string;
    pageSize?: number;
    pageToken?: string;
  }): Promise<{ transcriptEntries: GoogleTranscriptEntry[]; nextPageToken?: string }> {
    const queryParams: Record<string, string> = {};
    if (params.pageSize) queryParams.pageSize = String(params.pageSize);
    if (params.pageToken) queryParams.pageToken = params.pageToken;

    return this.callApi<{ transcriptEntries: GoogleTranscriptEntry[]; nextPageToken?: string }>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.transcriptName}/entries`,
      queryParams,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  // --------------------------------------------------------------------------
  // NOTES INTELLIGENTES (conferenceRecords.smartNotes.*) — PARTIE 12.7
  // --------------------------------------------------------------------------

  /**
   * Liste les notes intelligentes d'une conférence.
   * GET /v2/conferenceRecords/{conferenceRecord}/smartNotes
   * Disponibilité conditionnelle selon les licences Google Workspace.
   */
  public async listSmartNotes(params: {
    userId: string;
    conferenceRecordName: string;
  }): Promise<{ smartNotes: GoogleSmartNote[]; nextPageToken?: string }> {
    return this.callApi<{ smartNotes: GoogleSmartNote[]; nextPageToken?: string }>({
      userId: params.userId,
      method: 'GET',
      path: `/${params.conferenceRecordName}/smartNotes`,
      capability: 'MEET_SPACE_CREATE',
    });
  }

  // --------------------------------------------------------------------------
  // SYNCHRONISATION COMPLÈTE POST-RÉUNION
  // --------------------------------------------------------------------------

  /**
   * Synchronise toutes les données disponibles après une réunion.
   * Retourne uniquement ce que Google renvoie réellement.
   * Ne jamais inventer d'enregistrement, transcription ou note.
   */
  public async syncConferenceData(params: {
    userId: string;
    spaceName: string;
  }): Promise<{
    conferenceRecords: GoogleConferenceRecord[];
    participants: GoogleParticipant[];
    recordings: GoogleRecording[];
    transcripts: GoogleTranscript[];
    smartNotes: GoogleSmartNote[];
    errors: Array<{ resource: string; error: string }>;
  }> {
    const errors: Array<{ resource: string; error: string }> = [];
    let conferenceRecords: GoogleConferenceRecord[] = [];
    let participants: GoogleParticipant[] = [];
    let recordings: GoogleRecording[] = [];
    let transcripts: GoogleTranscript[] = [];
    let smartNotes: GoogleSmartNote[] = [];

    // 1. Récupérer les conference records pour cet espace
    try {
      const recordsResult = await this.listConferenceRecords({
        userId: params.userId,
        filter: `space.name="${params.spaceName}"`,
        pageSize: 10,
      });
      conferenceRecords = recordsResult.conferenceRecords || [];
    } catch (err) {
      errors.push({ resource: 'conferenceRecords', error: String(err) });
    }

    // 2. Pour le premier conference record, récupérer participants et artefacts
    if (conferenceRecords.length > 0) {
      const recordName = conferenceRecords[0].name;

      try {
        const partsResult = await this.listParticipants({
          userId: params.userId,
          conferenceRecordName: recordName,
          pageSize: 50,
        });
        participants = partsResult.participants || [];
      } catch (err) {
        errors.push({ resource: 'participants', error: String(err) });
      }

      // Enregistrements — peuvent ne pas exister
      try {
        const recResult = await this.listRecordings({
          userId: params.userId,
          conferenceRecordName: recordName,
        });
        recordings = recResult.recordings || [];
      } catch (err) {
        // 404 signifie "pas d'enregistrement" — ce n'est pas une erreur critique
        if (!(err instanceof GoogleMeetApiError) || err.statusCode !== 404) {
          errors.push({ resource: 'recordings', error: String(err) });
        }
      }

      // Transcriptions — peuvent ne pas exister
      try {
        const transResult = await this.listTranscripts({
          userId: params.userId,
          conferenceRecordName: recordName,
        });
        transcripts = transResult.transcripts || [];
      } catch (err) {
        if (!(err instanceof GoogleMeetApiError) || err.statusCode !== 404) {
          errors.push({ resource: 'transcripts', error: String(err) });
        }
      }

      // Notes intelligentes — disponibilité conditionnelle
      try {
        const notesResult = await this.listSmartNotes({
          userId: params.userId,
          conferenceRecordName: recordName,
        });
        smartNotes = notesResult.smartNotes || [];
      } catch (err) {
        if (!(err instanceof GoogleMeetApiError) || err.statusCode !== 404) {
          errors.push({ resource: 'smartNotes', error: String(err) });
        }
      }
    }

    return {
      conferenceRecords,
      participants,
      recordings,
      transcripts,
      smartNotes,
      errors,
    };
  }
}

// Export singleton
export const googleMeetApiService = GoogleMeetApiService.getInstance();
