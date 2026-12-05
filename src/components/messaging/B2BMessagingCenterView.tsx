// Vibe — TRADELINK V6.0 : Performance, Security & Reliability First.

import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ConversationRecord,
  ConversationMessageRecord,
  MessageAttachment,
  SupportedLocale,
  UserProfile,
} from '../../types';
import { Badge, Button } from '../ui/DesignSystem';

interface B2BMessagingCenterViewProps {
  currentUser: UserProfile;
  conversations: ConversationRecord[];
  activeConversation?: ConversationRecord;
  messages: ConversationMessageRecord[];
  messagesLoading?: boolean;
  onSelectConversation: (conversationId: string) => void;
  onSendMessage: (text: string, attachments?: MessageAttachment[]) => Promise<void>;
  onTranslateMessage?: (messageId: string, targetLang: SupportedLocale) => Promise<void>;
  onUploadAttachment?: (file: File) => Promise<MessageAttachment | null>;
  onMarkConversationRead?: (conversationId: string) => void;
  onStartRoomLive?: (conversation: ConversationRecord) => void;
  onTriggerVoiceDictation?: () => void;
  dictatedText?: string;
}

export const B2BMessagingCenterView: React.FC<B2BMessagingCenterViewProps> = ({
  currentUser,
  conversations,
  activeConversation,
  messages,
  messagesLoading = false,
  onSelectConversation,
  onSendMessage,
  onTranslateMessage,
  onUploadAttachment,
  onMarkConversationRead,
  onStartRoomLive,
  onTriggerVoiceDictation,
  dictatedText,
}) => {
  const { t } = useTranslation();
  const [inputText, setInputText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [toggledOriginals, setToggledOriginals] = useState<Record<string, boolean>>({});
  const [translatingMessages, setTranslatingMessages] = useState<Record<string, boolean>>({});
  const [translationErrors, setTranslationErrors] = useState<Record<string, boolean>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Synchronisation du texte dicté
  useEffect(() => {
    if (dictatedText) {
      setInputText((prev) => (prev ? `${prev} ${dictatedText}` : dictatedText));
    }
  }, [dictatedText]);

  // Défilement automatique vers le bas à chaque nouveau message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Marquer comme lu à l'ouverture de la conversation
  const activeConversationId = activeConversation?.id;
  useEffect(() => {
    if (activeConversationId && onMarkConversationRead) {
      onMarkConversationRead(activeConversationId);
    }
  }, [activeConversationId, onMarkConversationRead]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim() && pendingAttachments.length === 0) return;

    const textToSend = inputText;
    const attachmentsToSend = [...pendingAttachments];

    try {
      await onSendMessage(textToSend, attachmentsToSend);
      setInputText('');
      setPendingAttachments([]);
    } catch {
      // The parent surfaces the API error; keep the draft available for retry.
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onUploadAttachment) return;

    setIsUploading(true);
    try {
      const att = await onUploadAttachment(file);
      if (att) {
        setPendingAttachments((prev) => [...prev, att]);
      }
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleShowOriginal = (msgId: string) => {
    setToggledOriginals((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  };

  const handleTranslateMessage = async (messageId: string) => {
    if (!onTranslateMessage) return;

    setTranslatingMessages((previous) => ({ ...previous, [messageId]: true }));
    setTranslationErrors((previous) => ({ ...previous, [messageId]: false }));
    try {
      await onTranslateMessage(messageId, currentUser.locale);
      setToggledOriginals((previous) => ({ ...previous, [messageId]: false }));
    } catch {
      setTranslationErrors((previous) => ({ ...previous, [messageId]: true }));
    } finally {
      setTranslatingMessages((previous) => ({ ...previous, [messageId]: false }));
    }
  };

  const filteredConversations = conversations.filter((c) => {
    const q = searchQuery.toLowerCase();
    const matchTitle = c.title.toLowerCase().includes(q);
    const matchEntity = c.relatedEntityId?.toLowerCase().includes(q) ?? false;
    const matchParticipant = c.participantDetails.some(
      (p) => p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)
    );
    return matchTitle || matchEntity || matchParticipant;
  });

  return (
    <div dir={currentUser.locale === 'ar' ? 'rtl' : 'ltr'} className="flex h-[640px] sm:h-[750px] min-w-0 bg-white dark:bg-[#0A2540] rounded-2xl border border-slate-200 dark:border-teal-800 shadow-xl overflow-hidden">
      {/* 1. Colonne de gauche : Liste des conversations */}
      <div className={`w-full sm:w-80 shrink-0 border-r rtl:border-r-0 rtl:border-l border-slate-200 dark:border-teal-900/60 flex-col bg-slate-50/50 dark:bg-[#071d33] ${activeConversation ? 'hidden sm:flex' : 'flex'}`}>
        {/* En-tête filtre */}
        <div className="p-4 border-b border-slate-200 dark:border-teal-900/60">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <span>💬 {t('buyer_workspace.messaging_title')}</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold">
                {conversations.length}
              </span>
            </h3>
          </div>

          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('buyer_workspace.conversation_search')}
              aria-label={t('buyer_workspace.conversation_search')}
              className="w-full text-start text-xs ps-8 pe-3 py-2 rounded-xl border border-slate-300 dark:border-teal-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#E85D22]"
            />
            <span className="absolute start-2.5 top-2.5 text-slate-400 text-xs" aria-hidden="true">🔍</span>
          </div>
        </div>

        {/* Liste défilante des conversations */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-teal-900/30">
          {filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-slate-400 dark:text-slate-500 text-xs">
              {t('buyer_workspace.no_conversations')}
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isActive = conv.id === activeConversation?.id;
              const unread = conv.unreadCountByUser[currentUser.id] || 0;
              const otherParticipants = conv.participantDetails.filter(
                (p) => p.id !== currentUser.id
              );

              return (
                <div
                  key={conv.id}
                  onClick={() => onSelectConversation(conv.id)}
                  className={`p-3.5 cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[#E85D22]/10 dark:bg-[#E85D22]/20 border-l-4 border-l-[#E85D22] rtl:border-l-0 rtl:border-r-4 rtl:border-r-[#E85D22]'
                      : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                      {conv.title}
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {new Date(conv.lastMessageAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    {conv.type !== 'DIRECT' && (
                      <Badge variant="neutral">{conv.type.replace('_THREAD', '')}</Badge>
                    )}
                    {conv.relatedEntityId && (
                      <span className="text-[10px] font-mono text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60 px-1.5 py-0.5 rounded">
                        #{conv.relatedEntityId}
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-1.5">
                    {conv.lastMessageSnippet || 'Démarrer la discussion...'}
                  </p>

                  <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-200/40 dark:border-teal-900/20 text-[10px] text-slate-400">
                    <span className="truncate">
                      {otherParticipants.map((p) => p.name).join(', ') || 'Moi'}
                    </span>
                    {unread > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#E85D22] text-white font-bold text-[9px]">
                        {unread}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 2. Zone principale de chat */}
      {activeConversation ? (
        <div className="flex-1 min-w-0 flex flex-col bg-white dark:bg-[#0A2540]">
          {/* En-tête de conversation */}
          <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-teal-900/60 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#071d33]">
            <div>
              <Button
                size="sm"
                variant="secondary"
                className="mb-2 sm:hidden"
                onClick={() => onSelectConversation('')}
              >
                {t('buyer_workspace.return_conversations')}
              </Button>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-sm text-slate-900 dark:text-white">
                  {activeConversation.title}
                </h2>
                {activeConversation.relatedEntityId && (
                  <Badge variant="info">Dossier #{activeConversation.relatedEntityId}</Badge>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                <span>{t('buyer_workspace.participants')}</span>
                {activeConversation.participantDetails.map((p) => (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300"
                  >
                    <span>{p.name}</span>
                    <span className="text-[10px] text-slate-400">({p.role})</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onStartRoomLive && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onStartRoomLive(activeConversation)}
                >
                  <span className="me-1">🎥</span> {t('buyer_workspace.start_room_live')}
                </Button>
              )}
            </div>
          </div>

          {/* Liste des messages */}
          <div className="flex-1 min-w-0 p-3 sm:p-4 overflow-y-auto space-y-4 bg-slate-50/30 dark:bg-slate-900/20">
            {messagesLoading ? (
              <div role="status" className="flex h-full items-center justify-center text-sm text-slate-500">
                {t('buyer_workspace.loading_messages')}
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 text-xs">
                <div className="text-3xl mb-2">💬</div>
                <p className="font-medium text-slate-600 dark:text-slate-300">
                  {t('buyer_workspace.no_messages')}
                </p>
                <p className="text-slate-400 mt-1 max-w-sm">
                  {t('buyer_workspace.translation_note')}
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isMe = msg.senderId === currentUser.id;
                const isShowingOrig = toggledOriginals[msg.id];
                const displayText =
                  msg.isTranslated && !isShowingOrig && msg.translatedText
                    ? msg.translatedText
                    : msg.originalText;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                  >
                    {/* Auteur & rôle */}
                    <div className="flex items-center gap-1.5 mb-1 text-[11px] text-slate-400 px-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {isMe ? 'Moi' : msg.senderName}
                      </span>
                      <span>• {msg.senderRole}</span>
                      <span>
                        •{' '}
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {/* Bulle de texte */}
                    <div
                      className={`max-w-xl rounded-2xl p-3.5 shadow-xs ${
                        isMe
                          ? 'bg-[#E85D22] text-white rounded-tr-xs rtl:rounded-tr-none rtl:rounded-tl-xs'
                          : 'bg-white dark:bg-[#071d33] border border-slate-200 dark:border-teal-800 text-slate-900 dark:text-white rounded-tl-xs rtl:rounded-tl-none rtl:rounded-tr-xs'
                      }`}
                    >
                      <p className="text-xs leading-relaxed whitespace-pre-wrap">{displayText}</p>

                      {/* Notice de traduction IA */}
                      {msg.isTranslated && (
                        <div
                          className={`mt-2 pt-2 border-t flex items-center justify-between text-[10px] ${
                            isMe
                              ? 'border-white/20 text-white/80'
                              : 'border-slate-100 dark:border-teal-900/60 text-teal-700 dark:text-teal-400'
                          }`}
                        >
                          <span className="flex items-center gap-1">
                            <span>🌐</span>
                            <span>
                              {isShowingOrig
                                ? `${t('buyer_workspace.show_original')} (${msg.sourceLang.toUpperCase()})`
                                : `${t('common.translated')} (${msg.sourceLang.toUpperCase()} → ${msg.targetLang?.toUpperCase()})`}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleShowOriginal(msg.id)}
                            className="underline hover:opacity-100 cursor-pointer font-medium ml-2"
                          >
                            {isShowingOrig ? t('buyer_workspace.show_translation') : t('buyer_workspace.show_original')}
                          </button>
                        </div>
                      )}

                      {onTranslateMessage &&
                        msg.sourceLang !== currentUser.locale &&
                        (!msg.isTranslated || msg.targetLang !== currentUser.locale) && (
                          <div className="mt-2">
                            <button
                              type="button"
                              disabled={translatingMessages[msg.id]}
                              aria-busy={translatingMessages[msg.id] || undefined}
                              onClick={() => void handleTranslateMessage(msg.id)}
                              className="text-[10px] underline font-medium disabled:opacity-60"
                            >
                              {translatingMessages[msg.id] ? '…' : t('common.translate')}
                            </button>
                            {translationErrors[msg.id] && (
                              <p role="alert" className="mt-1 text-[10px] text-red-600 dark:text-red-400">
                                {t('buyer_workspace.feedback.errors.translation_failed')}
                              </p>
                            )}
                          </div>
                        )}

                      {/* Pièces jointes */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mt-3 space-y-2">
                          {msg.attachments.map((att) => (
                            <div
                              key={att.id}
                              className={`p-2 rounded-xl flex items-center justify-between gap-3 text-xs ${
                                isMe
                                  ? 'bg-black/10 text-white'
                                  : 'bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-teal-900 text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <span>📎</span>
                                <div className="truncate">
                                  <div className="font-medium truncate">{att.fileName}</div>
                                  <div className="text-[10px] opacity-75">
                                    {(att.fileSizeBytes / 1024).toFixed(1)} Ko •{' '}
                                    <span className="text-emerald-500 font-semibold">
                                      🛡️ {t('buyer_workspace.antivirus_scan')}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <a
                                href={att.presignedDownloadUrl}
                                download={att.fileName}
                                target="_blank"
                                rel="noreferrer"
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors ${
                                  isMe
                                    ? 'bg-white text-[#E85D22] hover:bg-white/90'
                                    : 'bg-[#E85D22] text-white hover:bg-[#E85D22]/90'
                                }`}
                              >
                                {t('buyer_workspace.download')}
                              </a>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Statut de lecture */}
                    <div className="text-[9px] text-slate-400 mt-0.5 px-1">
                      {isMe && (
                        <span>
                          {msg.status === 'READ' ? t('buyer_workspace.read') : t('buyer_workspace.sent')}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Pièces jointes en attente d'envoi */}
          {pendingAttachments.length > 0 && (
            <div className="px-4 py-2 border-t border-slate-200 dark:border-teal-900/60 bg-slate-50 dark:bg-slate-900/40 flex items-center gap-2 overflow-x-auto">
              <span className="text-[11px] font-semibold text-slate-500">{t('buyer_workspace.ready_to_send')}</span>
              {pendingAttachments.map((att, idx) => (
                <div
                  key={idx}
                  className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950 border border-teal-200 dark:border-teal-800 text-[11px] flex items-center gap-2"
                >
                  <span className="truncate max-w-[150px]">{att.fileName}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-red-500 hover:text-red-700 font-bold ml-1"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Formulaire de saisie */}
          <form
            onSubmit={handleSend}
            className="p-3 border-t border-slate-200 dark:border-teal-900/60 bg-white dark:bg-[#071d33] flex items-center gap-2"
          >
            {/* Input fichier caché */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              className="hidden"
            />

            {/* Bouton attachement */}
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              title={t('buyer_workspace.attachment_title')}
              aria-label={t('buyer_workspace.attachment_title')}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              📎
            </button>

            {/* Bouton Dictée vocale intelligente STT */}
            {onTriggerVoiceDictation && (
              <button
                type="button"
                onClick={onTriggerVoiceDictation}
                title={t('buyer_workspace.voice_title')}
                aria-label={t('buyer_workspace.voice_title')}
                className="p-2 rounded-xl text-slate-500 hover:text-[#E85D22] dark:text-slate-400 dark:hover:text-[#E85D22] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                🎙️
              </button>
            )}

            {/* Champ texte principal */}
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={t('buyer_workspace.message_placeholder')}
              aria-label={t('buyer_workspace.message_placeholder')}
              className="flex-1 min-w-0 text-start text-xs px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-teal-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-[#E85D22]"
            />

            {/* Bouton Envoyer */}
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={messagesLoading || (!inputText.trim() && pendingAttachments.length === 0)}
            >
              {t('buyer_workspace.send')}
            </Button>
          </form>
        </div>
      ) : (
        <div className="hidden sm:flex flex-1 flex-col items-center justify-center text-center p-8 text-slate-400 text-xs">
          <div className="text-4xl mb-3">💬</div>
          <h3 className="font-bold text-sm text-slate-700 dark:text-slate-200">
            {t('buyer_workspace.select_conversation')}
          </h3>
          <p className="text-slate-400 mt-1 max-w-sm">
            {t('buyer_workspace.choose_conversation')}
          </p>
        </div>
      )}
    </div>
  );
};
