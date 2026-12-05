-- ============================================================================
-- MIGRATION : 20261128000000_add_room_live_google_meet_v2
-- TradeLink V6.2 — Room Live + Google Meet REST API V2
-- Ajout des modèles 63-69 pour l'intégration officielle Google Meet
-- Migration additive — aucune donnée existante n'est modifiée.
-- ============================================================================

-- 63. LiveRoom — Salle de réunion TradeLink (orchestrateur Google Meet)
CREATE TABLE "LiveRoom" (
    "id"                   TEXT NOT NULL,
    "title"                TEXT NOT NULL,
    "description"          TEXT,
    "type"                 TEXT NOT NULL DEFAULT 'BUSINESS_MEETING',
    "status"               TEXT NOT NULL DEFAULT 'SCHEDULED',
    "organizerId"          TEXT NOT NULL,
    "organizationId"       TEXT,
    "googleSpaceName"      TEXT,
    "googleMeetingUri"     TEXT,
    "googleMeetingCode"    TEXT,
    "conferenceRecordName" TEXT,
    "scheduledAt"          TIMESTAMP(3),
    "scheduledEndAt"       TIMESTAMP(3),
    "timezone"             TEXT DEFAULT 'Africa/Casablanca',
    "startedAt"            TIMESTAMP(3),
    "endedAt"              TIMESTAMP(3),
    "relatedEntityType"    TEXT,
    "relatedEntityId"      TEXT,
    "googleAccessType"     TEXT DEFAULT 'TRUSTED',
    "googleSyncStatus"     TEXT DEFAULT 'NOT_APPLICABLE',
    "configJson"           TEXT,
    "createdAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"            TIMESTAMP(3) NOT NULL,
    "deletedAt"            TIMESTAMP(3),

    CONSTRAINT "LiveRoom_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiveRoom_googleSpaceName_key" ON "LiveRoom"("googleSpaceName");
CREATE INDEX "LiveRoom_organizerId_status_idx" ON "LiveRoom"("organizerId", "status");
CREATE INDEX "LiveRoom_organizationId_scheduledAt_idx" ON "LiveRoom"("organizationId", "scheduledAt");
CREATE INDEX "LiveRoom_status_scheduledAt_idx" ON "LiveRoom"("status", "scheduledAt");
CREATE INDEX "LiveRoom_googleSpaceName_idx" ON "LiveRoom"("googleSpaceName");
CREATE INDEX "LiveRoom_relatedEntityType_relatedEntityId_idx" ON "LiveRoom"("relatedEntityType", "relatedEntityId");

-- 64. LiveRoomParticipant — Participants TradeLink à une réunion
CREATE TABLE "LiveRoomParticipant" (
    "id"               TEXT NOT NULL,
    "roomId"           TEXT NOT NULL,
    "userId"           TEXT NOT NULL,
    "role"             TEXT NOT NULL DEFAULT 'PARTICIPANT',
    "status"           TEXT NOT NULL DEFAULT 'INVITED',
    "googleMemberName" TEXT,
    "googleRole"       TEXT,
    "joinedAt"         TIMESTAMP(3),
    "leftAt"           TIMESTAMP(3),
    "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"        TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveRoomParticipant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiveRoomParticipant_roomId_userId_key" ON "LiveRoomParticipant"("roomId", "userId");
CREATE INDEX "LiveRoomParticipant_userId_status_idx" ON "LiveRoomParticipant"("userId", "status");
CREATE INDEX "LiveRoomParticipant_roomId_role_idx" ON "LiveRoomParticipant"("roomId", "role");

-- 65. LiveRoomInvitation — Centre d'invitations B2B
CREATE TABLE "LiveRoomInvitation" (
    "id"            TEXT NOT NULL,
    "roomId"        TEXT NOT NULL,
    "invitedUserId" TEXT NOT NULL,
    "invitedById"   TEXT NOT NULL,
    "status"        TEXT NOT NULL DEFAULT 'PENDING',
    "message"       TEXT,
    "respondedAt"   TIMESTAMP(3),
    "expiresAt"     TIMESTAMP(3),
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveRoomInvitation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiveRoomInvitation_roomId_invitedUserId_key" ON "LiveRoomInvitation"("roomId", "invitedUserId");
CREATE INDEX "LiveRoomInvitation_invitedUserId_status_idx" ON "LiveRoomInvitation"("invitedUserId", "status");
CREATE INDEX "LiveRoomInvitation_roomId_status_idx" ON "LiveRoomInvitation"("roomId", "status");
CREATE INDEX "LiveRoomInvitation_expiresAt_idx" ON "LiveRoomInvitation"("expiresAt");

-- 66. GoogleOAuthConnection — Connexion OAuth 2.0 Google par utilisateur
-- Les tokens sont chiffrés AES-256-GCM avant stockage.
CREATE TABLE "GoogleOAuthConnection" (
    "id"                        TEXT NOT NULL,
    "userId"                    TEXT NOT NULL,
    "googleAccountId"           TEXT,
    "googleEmail"               TEXT,
    "encryptedRefreshTokenData" TEXT,
    "grantedScopes"             TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "status"                    TEXT NOT NULL DEFAULT 'NOT_CONNECTED',
    "connectedAt"               TIMESTAMP(3),
    "lastRefreshedAt"           TIMESTAMP(3),
    "expiresAt"                 TIMESTAMP(3),
    "createdAt"                 TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"                 TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleOAuthConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GoogleOAuthConnection_userId_key" ON "GoogleOAuthConnection"("userId");
CREATE INDEX "GoogleOAuthConnection_status_idx" ON "GoogleOAuthConnection"("status");
CREATE INDEX "GoogleOAuthConnection_googleEmail_idx" ON "GoogleOAuthConnection"("googleEmail");

-- 67. LiveRoomEvent — Journal d'événements d'une réunion (immuable)
CREATE TABLE "LiveRoomEvent" (
    "id"          TEXT NOT NULL,
    "roomId"      TEXT NOT NULL,
    "actorId"     TEXT,
    "eventType"   TEXT NOT NULL,
    "description" TEXT,
    "metadata"    JSONB,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiveRoomEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LiveRoomEvent_roomId_createdAt_idx" ON "LiveRoomEvent"("roomId", "createdAt");
CREATE INDEX "LiveRoomEvent_eventType_createdAt_idx" ON "LiveRoomEvent"("eventType", "createdAt");

-- 68. LiveRoomArtifact — Artefacts Google Meet (enregistrements, transcriptions, notes)
CREATE TABLE "LiveRoomArtifact" (
    "id"                     TEXT NOT NULL,
    "roomId"                 TEXT NOT NULL,
    "conferenceRecordName"   TEXT,
    "artifactType"           TEXT NOT NULL,
    "availabilityStatus"     TEXT NOT NULL DEFAULT 'UNKNOWN',
    "googleResourceName"     TEXT,
    "googleDriveFileId"      TEXT,
    "startTime"              TEXT,
    "endTime"                TEXT,
    "accessibleByOrganizerId" BOOLEAN NOT NULL DEFAULT TRUE,
    "requiresRestrictedScope" BOOLEAN NOT NULL DEFAULT FALSE,
    "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"              TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveRoomArtifact_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LiveRoomArtifact_roomId_artifactType_idx" ON "LiveRoomArtifact"("roomId", "artifactType");
CREATE INDEX "LiveRoomArtifact_conferenceRecordName_idx" ON "LiveRoomArtifact"("conferenceRecordName");

-- 69. GoogleOAuthState — État CSRF pour le flux OAuth 2.0
CREATE TABLE "GoogleOAuthState" (
    "id"          TEXT NOT NULL,
    "userId"      TEXT NOT NULL,
    "stateToken"  TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "scopes"      TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "consumed"    BOOLEAN NOT NULL DEFAULT FALSE,
    "expiresAt"   TIMESTAMP(3) NOT NULL,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoogleOAuthState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GoogleOAuthState_stateToken_key" ON "GoogleOAuthState"("stateToken");
CREATE INDEX "GoogleOAuthState_userId_idx" ON "GoogleOAuthState"("userId");
CREATE INDEX "GoogleOAuthState_stateToken_idx" ON "GoogleOAuthState"("stateToken");
CREATE INDEX "GoogleOAuthState_expiresAt_idx" ON "GoogleOAuthState"("expiresAt");

-- ============================================================================
-- CONTRAINTES DE CLÉS ÉTRANGÈRES
-- ============================================================================

ALTER TABLE "LiveRoom"
    ADD CONSTRAINT "LiveRoom_organizerId_fkey"
        FOREIGN KEY ("organizerId") REFERENCES "User"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LiveRoom"
    ADD CONSTRAINT "LiveRoom_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LiveRoomParticipant"
    ADD CONSTRAINT "LiveRoomParticipant_roomId_fkey"
        FOREIGN KEY ("roomId") REFERENCES "LiveRoom"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveRoomParticipant"
    ADD CONSTRAINT "LiveRoomParticipant_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveRoomInvitation"
    ADD CONSTRAINT "LiveRoomInvitation_roomId_fkey"
        FOREIGN KEY ("roomId") REFERENCES "LiveRoom"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveRoomInvitation"
    ADD CONSTRAINT "LiveRoomInvitation_invitedUserId_fkey"
        FOREIGN KEY ("invitedUserId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveRoomInvitation"
    ADD CONSTRAINT "LiveRoomInvitation_invitedById_fkey"
        FOREIGN KEY ("invitedById") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GoogleOAuthConnection"
    ADD CONSTRAINT "GoogleOAuthConnection_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveRoomEvent"
    ADD CONSTRAINT "LiveRoomEvent_roomId_fkey"
        FOREIGN KEY ("roomId") REFERENCES "LiveRoom"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveRoomArtifact"
    ADD CONSTRAINT "LiveRoomArtifact_roomId_fkey"
        FOREIGN KEY ("roomId") REFERENCES "LiveRoom"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
