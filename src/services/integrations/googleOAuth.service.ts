// ============================================================================
// TRADELINK V6.2 — SERVICE GOOGLE OAUTH 2.0 PAR UTILISATEUR
// LOT 3 : Connexion Google individuelle, gestion des tokens, scopes progressifs
// Conforme aux Parties 3, 4 et 5 du cahier des charges Room Live
// ============================================================================

import crypto from 'node:crypto';
import { GoogleMeetService as _GoogleMeetService } from '../googleMeetService';
import { getServiceHmacSecret } from '../securityCrypto';

// ============================================================================
// TYPES ET CONSTANTES
// ============================================================================

export const GOOGLE_SCOPES = {
  meetCreate:
    'https://www.googleapis.com/auth/meetings.space.created',
  meetSettings:
    'https://www.googleapis.com/auth/meetings.space.settings',
  meetReadonly:
    'https://www.googleapis.com/auth/meetings.space.readonly',
  driveReadonly:
    'https://www.googleapis.com/auth/drive.readonly',
  driveMeetReadonly:
    'https://www.googleapis.com/auth/drive.meet.readonly',
  calendarEvents:
    'https://www.googleapis.com/auth/calendar.events',
  openid: 'openid',
  email: 'email',
  profile: 'profile',
} as const;

export type GoogleScope = typeof GOOGLE_SCOPES[keyof typeof GOOGLE_SCOPES];

/**
 * Capacités Google exposées à TradeLink.
 * Chaque capacité correspond à un ou plusieurs scopes.
 */
export type GoogleCapability =
  | 'MEET_SPACE_CREATE'   // meetings.space.created
  | 'MEET_SPACE_READ'     // meetings.space.readonly
  | 'MEET_SETTINGS'       // meetings.space.settings
  | 'DRIVE_MEET_FILES'    // drive.meet.readonly (fichiers Meet dans Drive)
  | 'DRIVE_ARTIFACT_DOWNLOAD' // drive.readonly (téléchargement enregistrements)
  | 'CALENDAR_SYNC';      // calendar.events

/** Scopes minimaux pour créer une réunion Google Meet */
export const MEET_CREATION_SCOPES: GoogleScope[] = [
  GOOGLE_SCOPES.openid,
  GOOGLE_SCOPES.email,
  GOOGLE_SCOPES.profile,
  GOOGLE_SCOPES.meetCreate,
];

/** Scopes additionnels pour accéder aux artefacts Drive (demandés uniquement si nécessaire) */
export const MEET_ARTIFACT_SCOPES: GoogleScope[] = [
  GOOGLE_SCOPES.driveMeetReadonly,
];

export const MEET_DRIVE_DOWNLOAD_SCOPES: GoogleScope[] = [
  GOOGLE_SCOPES.driveReadonly,
];

export const MEET_CALENDAR_SCOPES: GoogleScope[] = [
  GOOGLE_SCOPES.calendarEvents,
];

/** Map capability → scopes requis */
export const CAPABILITY_SCOPES: Record<GoogleCapability, GoogleScope[]> = {
  MEET_SPACE_CREATE:       [GOOGLE_SCOPES.meetCreate],
  MEET_SPACE_READ:         [GOOGLE_SCOPES.meetReadonly],
  MEET_SETTINGS:           [GOOGLE_SCOPES.meetSettings],
  DRIVE_MEET_FILES:        [GOOGLE_SCOPES.driveMeetReadonly],
  DRIVE_ARTIFACT_DOWNLOAD: [GOOGLE_SCOPES.driveReadonly],
  CALENDAR_SYNC:           [GOOGLE_SCOPES.calendarEvents],
};

export type GoogleConnectionStatus =
  | 'NOT_CONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'PARTIAL_CONSENT'
  | 'TOKEN_EXPIRED'
  | 'REAUTH_REQUIRED'
  | 'REVOKED'
  | 'ERROR';

export interface GoogleUserConnectionState {
  userId: string;
  status: GoogleConnectionStatus;
  googleEmail?: string;
  googleAccountId?: string;
  grantedScopes: GoogleScope[];
  connectedAt?: string;
  lastRefreshedAt?: string;
  expiresAt?: string;
}

export interface GoogleOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;   // Unix timestamp ms
  scope: string;
  tokenType: string;
  idToken?: string;
}

export interface GoogleUserInfo {
  sub: string;      // Google Account ID
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

export class GoogleOAuthError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'GoogleOAuthError';
    this.code = code;
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, GoogleOAuthError.prototype);
  }
}

// ============================================================================
// STOCKAGE EN MÉMOIRE (à remplacer par Prisma en production)
// Structure : Map<userId, { encryptedData, grantedScopes, status, ... }>
// En production : GoogleOAuthConnection Prisma avec encryptedRefreshTokenData
// ============================================================================

interface StoredConnection {
  userId: string;
  googleAccountId?: string;
  googleEmail?: string;
  encryptedAccessToken?: string;    // AES-256-GCM, expire rapidement
  encryptedRefreshTokenData?: string; // JSON {ciphertextHex, ivHex, authTagHex}
  grantedScopes: string[];
  status: GoogleConnectionStatus;
  connectedAt?: string;
  lastRefreshedAt?: string;
  expiresAt?: string;
}

// En production ce Map serait remplacé par des requêtes Prisma
const connectionStore = new Map<string, StoredConnection>();

// Map état OAuth CSRF : stateToken → { userId, redirectUri, scopes, expiresAt }
const oauthStateStore = new Map<string, {
  userId: string;
  redirectUri: string;
  scopes: string[];
  expiresAt: number;
}>();

// ============================================================================
// SERVICE GOOGLE OAUTH PAR UTILISATEUR
// ============================================================================

export class GoogleOAuthService {
  private static instance: GoogleOAuthService | null = null;

  private constructor() {}

  public static getInstance(): GoogleOAuthService {
    if (!GoogleOAuthService.instance) {
      GoogleOAuthService.instance = new GoogleOAuthService();
    }
    return GoogleOAuthService.instance;
  }

  // --------------------------------------------------------------------------
  // CHIFFREMENT / DÉCHIFFREMENT DES TOKENS
  // --------------------------------------------------------------------------

  private getEncryptionKey(): Buffer {
    const keySource = getServiceHmacSecret('KMS_MASTER_KEY');
    return crypto.createHash('sha256').update(keySource).digest();
  }

  public encryptToken(rawToken: string): string {
    const key = this.getEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([
      cipher.update(rawToken, 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    return JSON.stringify({
      ciphertextHex: encrypted.toString('hex'),
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
    });
  }

  public decryptToken(encryptedJson: string): string {
    const { ciphertextHex, ivHex, authTagHex } = JSON.parse(encryptedJson);
    const key = this.getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ciphertextHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  // --------------------------------------------------------------------------
  // GÉNÉRATION DE L'URL D'AUTORISATION OAUTH 2.0
  // --------------------------------------------------------------------------

  /**
   * Génère l'URL de consentement OAuth 2.0 pour un utilisateur.
   * Le state est aléatoire, lié à l'userId, et stocké pour vérification CSRF.
   * Les scopes demandés sont ceux minimaux pour créer une réunion Meet.
   */
  public generateAuthorizationUrl(params: {
    userId: string;
    redirectUri: string;
    scopes?: GoogleScope[];
    additionalScopes?: GoogleScope[];
  }): {
    authorizationUrl: string;
    state: string;
    scopes: string[];
  } {
    const clientId = process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_MEET_CLIENT_ID;
    if (!clientId) {
      throw new GoogleOAuthError(
        'GOOGLE_CLIENT_ID_NOT_CONFIGURED',
        'GOOGLE_CLIENT_ID non configuré.',
        503
      );
    }

    // Scopes demandés : minimaux + additionnels si précisés
    const requestedScopes: string[] = [
      ...MEET_CREATION_SCOPES,
      ...(params.scopes || []),
      ...(params.additionalScopes || []),
    ];
    // Déduplication
    const uniqueScopes = Array.from(new Set(requestedScopes));

    // State CSRF : aléatoire + horodaté
    const stateToken = `tl-${params.userId.slice(0, 8)}-${crypto.randomBytes(16).toString('hex')}`;
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

    oauthStateStore.set(stateToken, {
      userId: params.userId,
      redirectUri: params.redirectUri,
      scopes: uniqueScopes,
      expiresAt,
    });

    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: params.redirectUri,
      response_type: 'code',
      scope: uniqueScopes.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state: stateToken,
    });

    return {
      authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`,
      state: stateToken,
      scopes: uniqueScopes,
    };
  }

  // --------------------------------------------------------------------------
  // ÉCHANGE DU CODE D'AUTORISATION CONTRE DES TOKENS
  // --------------------------------------------------------------------------

  /**
   * Reçoit le code d'autorisation Google, vérifie le state CSRF,
   * échange contre access_token + refresh_token, persiste chiffré.
   */
  public async handleOAuthCallback(params: {
    code: string;
    state: string;
    redirectUri: string;
  }): Promise<{
    userId: string;
    googleEmail: string;
    grantedScopes: string[];
    status: GoogleConnectionStatus;
  }> {
    // 1. Vérifier et consommer le state CSRF
    const storedState = oauthStateStore.get(params.state);
    if (!storedState) {
      throw new GoogleOAuthError(
        'OAUTH_STATE_INVALID',
        'State OAuth invalide ou expiré.',
        400
      );
    }
    if (Date.now() > storedState.expiresAt) {
      oauthStateStore.delete(params.state);
      throw new GoogleOAuthError(
        'OAUTH_STATE_EXPIRED',
        'State OAuth expiré. Recommencez la connexion Google.',
        400
      );
    }
    oauthStateStore.delete(params.state); // Consommé une seule fois

    const { userId } = storedState;

    // 2. Échanger le code contre des tokens
    const tokens = await this.exchangeCodeForTokens({
      code: params.code,
      redirectUri: params.redirectUri,
    });

    // 3. Récupérer le profil Google de l'utilisateur
    const userInfo = await this.fetchGoogleUserInfo(tokens.accessToken);

    // 4. Parser les scopes accordés
    const grantedScopes = tokens.scope
      .split(' ')
      .filter((s) => s.length > 0) as GoogleScope[];

    // 5. Chiffrer et persister les tokens
    const encryptedAccessToken = this.encryptToken(tokens.accessToken);
    const encryptedRefreshTokenData = tokens.refreshToken
      ? this.encryptToken(tokens.refreshToken)
      : undefined;

    const connection: StoredConnection = {
      userId,
      googleAccountId: userInfo.sub,
      googleEmail: userInfo.email,
      encryptedAccessToken,
      encryptedRefreshTokenData,
      grantedScopes,
      status: 'CONNECTED',
      connectedAt: new Date().toISOString(),
      lastRefreshedAt: new Date().toISOString(),
      expiresAt: new Date(tokens.expiresAt).toISOString(),
    };

    connectionStore.set(userId, connection);

    return {
      userId,
      googleEmail: userInfo.email,
      grantedScopes,
      status: 'CONNECTED',
    };
  }

  // --------------------------------------------------------------------------
  // ÉCHANGE CODE → TOKENS (appel réseau Google)
  // --------------------------------------------------------------------------

  private async exchangeCodeForTokens(params: {
    code: string;
    redirectUri: string;
  }): Promise<GoogleOAuthTokens> {
    const clientId = process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_MEET_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_MEET_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new GoogleOAuthError(
        'GOOGLE_CREDENTIALS_NOT_CONFIGURED',
        'Identifiants OAuth Google non configurés.',
        503
      );
    }

    let response: Response;
    try {
      response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: params.code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: params.redirectUri,
          grant_type: 'authorization_code',
        }),
      });
    } catch (err) {
      throw new GoogleOAuthError(
        'GOOGLE_TOKEN_EXCHANGE_NETWORK_ERROR',
        `Erreur réseau lors de l'échange de code OAuth : ${String(err)}`,
        502
      );
    }

    if (!response.ok) {
      let detail = '';
      try {
        const body = await response.json() as Record<string, unknown>;
        detail = String(body.error_description || body.error || '');
      } catch {}
      throw new GoogleOAuthError(
        'GOOGLE_TOKEN_EXCHANGE_FAILED',
        `Échec de l'échange de code OAuth (HTTP ${response.status}) : ${detail}`,
        400
      );
    }

    const data = await response.json() as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      scope: string;
      token_type: string;
      id_token?: string;
    };

    if (!data.access_token) {
      throw new GoogleOAuthError(
        'GOOGLE_ACCESS_TOKEN_MISSING',
        'Pas d\'access_token dans la réponse Google.',
        400
      );
    }

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
      scope: data.scope || '',
      tokenType: data.token_type || 'Bearer',
      idToken: data.id_token,
    };
  }

  // --------------------------------------------------------------------------
  // REFRESH DU TOKEN D'ACCÈS PAR UTILISATEUR
  // --------------------------------------------------------------------------

  /**
   * Renouvelle l'access token d'un utilisateur spécifique à partir de son
   * refresh token chiffré. Préserve le refresh token existant si Google
   * n'en renvoie pas de nouveau (comportement standard Google).
   */
  public async refreshAccessToken(userId: string): Promise<string> {
    const connection = connectionStore.get(userId);
    if (!connection || !connection.encryptedRefreshTokenData) {
      throw new GoogleOAuthError(
        'GOOGLE_REFRESH_TOKEN_NOT_FOUND',
        'Refresh token introuvable. L\'utilisateur doit reconnecter son compte Google.',
        401
      );
    }

    const clientId = process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_MEET_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_MEET_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new GoogleOAuthError(
        'GOOGLE_CREDENTIALS_NOT_CONFIGURED',
        'Identifiants OAuth Google non configurés.',
        503
      );
    }

    const refreshToken = this.decryptToken(connection.encryptedRefreshTokenData);

    let response: Response;
    try {
      response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
      });
    } catch (err) {
      throw new GoogleOAuthError(
        'GOOGLE_REFRESH_NETWORK_ERROR',
        `Erreur réseau lors du renouvellement du token : ${String(err)}`,
        502
      );
    }

    if (!response.ok) {
      let errorCode = 'GOOGLE_TOKEN_REFRESH_FAILED';
      let detail = '';
      try {
        const body = await response.json() as Record<string, unknown>;
        detail = String(body.error || '');
        if (detail === 'invalid_grant') {
          errorCode = 'GOOGLE_INVALID_GRANT';
          // Marquer la connexion comme révoquée
          const updated = { ...connection, status: 'REVOKED' as GoogleConnectionStatus };
          connectionStore.set(userId, updated);
        }
      } catch {}
      throw new GoogleOAuthError(
        errorCode,
        `Échec du renouvellement du token (HTTP ${response.status}) : ${detail}`,
        401
      );
    }

    const data = await response.json() as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };

    if (!data.access_token) {
      throw new GoogleOAuthError(
        'GOOGLE_ACCESS_TOKEN_MISSING',
        'Pas d\'access_token dans la réponse de renouvellement.',
        400
      );
    }

    // Chiffrer et mettre à jour l'access token
    const encryptedAccessToken = this.encryptToken(data.access_token);
    const expiresAt = new Date(Date.now() + (data.expires_in || 3600) * 1000).toISOString();

    // Préserver le refresh token existant si Google n'en renvoie pas de nouveau
    const updatedRefreshTokenData = data.refresh_token
      ? this.encryptToken(data.refresh_token)
      : connection.encryptedRefreshTokenData;

    connectionStore.set(userId, {
      ...connection,
      encryptedAccessToken,
      encryptedRefreshTokenData: updatedRefreshTokenData,
      status: 'CONNECTED',
      lastRefreshedAt: new Date().toISOString(),
      expiresAt,
    });

    return data.access_token;
  }

  // --------------------------------------------------------------------------
  // OBTENIR UN TOKEN D'ACCÈS VALIDE POUR UN UTILISATEUR
  // --------------------------------------------------------------------------

  /**
   * Retourne un access token valide pour l'utilisateur.
   * Renouvelle automatiquement si expiré.
   * Utilisé par tous les appels Google Meet API par utilisateur.
   */
  public async getValidAccessToken(userId: string): Promise<string> {
    const connection = connectionStore.get(userId);

    if (!connection || connection.status === 'NOT_CONNECTED') {
      throw new GoogleOAuthError(
        'GOOGLE_NOT_CONNECTED',
        'L\'utilisateur n\'a pas connecté son compte Google.',
        401
      );
    }

    if (connection.status === 'REVOKED') {
      throw new GoogleOAuthError(
        'GOOGLE_CONNECTION_REVOKED',
        'La connexion Google a été révoquée. Reconnectez votre compte.',
        401
      );
    }

    // Vérifier si l'access token est encore valide (marge de 60 secondes)
    const expiresAt = connection.expiresAt ? new Date(connection.expiresAt).getTime() : 0;
    const isTokenExpired = !connection.encryptedAccessToken || Date.now() > expiresAt - 60_000;

    if (isTokenExpired) {
      // Tenter le renouvellement automatique
      return await this.refreshAccessToken(userId);
    }

    return this.decryptToken(connection.encryptedAccessToken!);
  }

  // --------------------------------------------------------------------------
  // GESTION DES SCOPES ET CAPACITÉS
  // --------------------------------------------------------------------------

  /**
   * Vérifie si l'utilisateur a accordé les scopes pour une capacité donnée.
   */
  public hasGoogleCapability(userId: string, capability: GoogleCapability): boolean {
    const connection = connectionStore.get(userId);
    if (!connection || connection.status !== 'CONNECTED') return false;

    const requiredScopes = CAPABILITY_SCOPES[capability];
    return requiredScopes.every((scope) =>
      connection.grantedScopes.includes(scope)
    );
  }

  /**
   * Retourne les scopes manquants pour une capacité.
   */
  public getMissingGoogleScopes(userId: string, capability: GoogleCapability): GoogleScope[] {
    const connection = connectionStore.get(userId);
    if (!connection) return CAPABILITY_SCOPES[capability];

    return CAPABILITY_SCOPES[capability].filter(
      (scope) => !connection.grantedScopes.includes(scope)
    );
  }

  /**
   * Génère l'URL de consentement pour des scopes additionnels
   * (autorisation progressive — ne demander que ce qui est nécessaire).
   */
  public generateAdditionalConsentUrl(params: {
    userId: string;
    redirectUri: string;
    capability: GoogleCapability;
  }): { authorizationUrl: string; state: string; missingScopes: string[] } {
    const missingScopes = this.getMissingGoogleScopes(params.userId, params.capability);
    if (missingScopes.length === 0) {
      throw new GoogleOAuthError(
        'NO_ADDITIONAL_SCOPES_NEEDED',
        'L\'utilisateur a déjà tous les scopes nécessaires.',
        400
      );
    }

    const result = this.generateAuthorizationUrl({
      userId: params.userId,
      redirectUri: params.redirectUri,
      additionalScopes: missingScopes,
    });

    return {
      authorizationUrl: result.authorizationUrl,
      state: result.state,
      missingScopes,
    };
  }

  // --------------------------------------------------------------------------
  // ÉTAT DE LA CONNEXION
  // --------------------------------------------------------------------------

  public getConnectionState(userId: string): GoogleUserConnectionState {
    const connection = connectionStore.get(userId);

    if (!connection) {
      return {
        userId,
        status: 'NOT_CONNECTED',
        grantedScopes: [],
      };
    }

    // Vérifier si le token a expiré
    const expiresAt = connection.expiresAt
      ? new Date(connection.expiresAt).getTime()
      : 0;
    const isExpired = expiresAt > 0 && Date.now() > expiresAt;

    const status: GoogleConnectionStatus = isExpired
      ? 'TOKEN_EXPIRED'
      : connection.status;

    return {
      userId,
      status,
      googleEmail: connection.googleEmail,
      googleAccountId: connection.googleAccountId,
      grantedScopes: connection.grantedScopes as GoogleScope[],
      connectedAt: connection.connectedAt,
      lastRefreshedAt: connection.lastRefreshedAt,
      expiresAt: connection.expiresAt,
    };
  }

  // --------------------------------------------------------------------------
  // DÉCONNEXION ET RÉVOCATION
  // --------------------------------------------------------------------------

  /**
   * Révoque la connexion Google de l'utilisateur.
   * Appelle l'API de révocation Google et supprime les tokens locaux.
   */
  public async revokeGoogleConnection(userId: string): Promise<{ revoked: boolean }> {
    const connection = connectionStore.get(userId);

    // Révoquer l'access token côté Google si disponible
    if (connection?.encryptedAccessToken) {
      try {
        const accessToken = this.decryptToken(connection.encryptedAccessToken);
        await fetch(
          `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(accessToken)}`,
          { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
        );
      } catch {
        // Ignorer les erreurs réseau — on supprime localement quand même
      }
    }

    // Supprimer la connexion locale
    connectionStore.delete(userId);

    return { revoked: true };
  }

  // --------------------------------------------------------------------------
  // INFORMATIONS UTILISATEUR GOOGLE
  // --------------------------------------------------------------------------

  private async fetchGoogleUserInfo(accessToken: string): Promise<GoogleUserInfo> {
    let response: Response;
    try {
      response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch (err) {
      throw new GoogleOAuthError(
        'GOOGLE_USERINFO_NETWORK_ERROR',
        `Erreur réseau lors de la récupération du profil Google : ${String(err)}`,
        502
      );
    }

    if (!response.ok) {
      throw new GoogleOAuthError(
        'GOOGLE_USERINFO_FAILED',
        `Impossible de récupérer le profil Google (HTTP ${response.status}).`,
        400
      );
    }

    const data = await response.json() as {
      sub: string;
      email: string;
      email_verified: boolean;
      name?: string;
      picture?: string;
    };

    return {
      sub: data.sub,
      email: data.email,
      emailVerified: data.email_verified,
      name: data.name,
      picture: data.picture,
    };
  }

  // --------------------------------------------------------------------------
  // STATISTIQUES ADMIN
  // --------------------------------------------------------------------------

  public getConnectionStats(): {
    total: number;
    connected: number;
    expired: number;
    revoked: number;
    notConnected: number;
  } {
    let connected = 0, expired = 0, revoked = 0, notConnected = 0;

    for (const conn of connectionStore.values()) {
      const expiresAt = conn.expiresAt ? new Date(conn.expiresAt).getTime() : 0;
      const isExpired = expiresAt > 0 && Date.now() > expiresAt;

      if (conn.status === 'NOT_CONNECTED') notConnected++;
      else if (conn.status === 'REVOKED') revoked++;
      else if (isExpired) expired++;
      else connected++;
    }

    return {
      total: connectionStore.size,
      connected,
      expired,
      revoked,
      notConnected,
    };
  }
}

// Export singleton
export const googleOAuthService = GoogleOAuthService.getInstance();
