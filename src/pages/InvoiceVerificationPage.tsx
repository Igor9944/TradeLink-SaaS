// ============================================================================
// TRADELINK V6.2 — PAGE PUBLIQUE DE VÉRIFICATION DE FACTURE (QR CODE)
// Route : /verify/invoice/:token
// Accès : public (aucune authentification requise)
// Révèle uniquement : existence, numéro, émetteur, date, statut.
// Ne révèle pas : montants, données personnelles, références de paiement.
// ============================================================================

import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

type VerificationState =
  | 'LOADING'
  | 'VALID'
  | 'CANCELLED'
  | 'REPLACED'
  | 'NOT_FOUND'
  | 'TOKEN_INVALID'
  | 'VERIFICATION_UNAVAILABLE'
  | 'ERROR';

interface VerificationResult {
  state: Exclude<VerificationState, 'LOADING' | 'ERROR'>;
  invoiceNumber?: string;
  issuerName?: string;
  issuedAt?: string;
  status?: string;
  orderNumber?: string;
  transactionRef?: string;
  replacedByNumber?: string;
  message: string;
}

export const InvoiceVerificationPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<VerificationState>('LOADING');
  const [result, setResult] = useState<VerificationResult | null>(null);

  useEffect(() => {
    if (!token || token.length < 8) {
      setState('TOKEN_INVALID');
      setResult({ state: 'TOKEN_INVALID', message: 'Token de vérification invalide ou manquant.' });
      return;
    }

    let active = true;

    fetch(`/api/v1/invoices/verify/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!active) return;
        const data = await res.json();
        const result = data.data as VerificationResult | undefined;
        if (res.ok && result?.state) {
          setResult(result);
          setState(result.state as VerificationState);
        } else {
          setState('ERROR');
          setResult({ state: 'NOT_FOUND', message: data.error?.message || 'Vérification indisponible.' });
        }
      })
      .catch(() => {
        if (!active) return;
        setState('VERIFICATION_UNAVAILABLE');
        setResult({ state: 'VERIFICATION_UNAVAILABLE', message: 'Le service de vérification est temporairement indisponible. Réessayez dans quelques instants.' });
      });

    return () => { active = false; };
  }, [token]);

  const stateConfig: Record<VerificationState, { icon: string; color: string; label: string }> = {
    LOADING:                   { icon: '⏳', color: 'text-slate-500',  label: 'Vérification en cours…' },
    VALID:                     { icon: '✅', color: 'text-green-700',  label: 'Facture valide' },
    CANCELLED:                 { icon: '❌', color: 'text-red-700',    label: 'Facture annulée' },
    REPLACED:                  { icon: '🔄', color: 'text-orange-700', label: 'Facture remplacée' },
    NOT_FOUND:                 { icon: '🔍', color: 'text-slate-600',  label: 'Introuvable' },
    TOKEN_INVALID:             { icon: '⚠️', color: 'text-amber-700',  label: 'Token invalide' },
    VERIFICATION_UNAVAILABLE:  { icon: '🔧', color: 'text-slate-500',  label: 'Service indisponible' },
    ERROR:                     { icon: '⚠️', color: 'text-red-600',    label: 'Erreur' },
  };

  const cfg = stateConfig[state];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-teal-50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg">

        {/* En-tête TradeLink */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#0D2D4E] mb-4">
            <span className="text-2xl text-white font-black">TL</span>
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">Vérification de Facture</h1>
          <p className="text-sm text-slate-500 mt-1">TradeLink Global B2B</p>
        </div>

        {/* Carte de résultat */}
        <div className={`rounded-3xl border p-8 bg-white shadow-xl space-y-6 ${
          state === 'VALID' ? 'border-green-200' :
          state === 'CANCELLED' || state === 'ERROR' ? 'border-red-200' :
          state === 'REPLACED' ? 'border-orange-200' :
          'border-slate-200'
        }`}>

          {/* Icône + statut */}
          <div className="text-center space-y-2">
            <div className="text-5xl">{cfg.icon}</div>
            <p className={`text-lg font-extrabold ${cfg.color}`}>{cfg.label}</p>
          </div>

          {/* Message */}
          {result && (
            <div className="bg-slate-50 rounded-2xl p-4 text-sm text-slate-600 leading-relaxed">
              {result.message}
            </div>
          )}

          {/* Détails de la facture (si trouvée) */}
          {result && result.invoiceNumber && (
            <div className="space-y-3 border-t border-slate-100 pt-4">
              {[
                { label: 'Numéro de facture', value: result.invoiceNumber },
                { label: 'Émetteur', value: result.issuerName },
                { label: 'Date d\'émission', value: result.issuedAt },
                result.orderNumber ? { label: 'Commande', value: result.orderNumber } : null,
                result.transactionRef ? { label: 'Transaction', value: result.transactionRef } : null,
                { label: 'Statut', value: result.status },
                result.replacedByNumber ? { label: 'Remplacée par', value: result.replacedByNumber } : null,
              ].filter(Boolean).map((item) => (
                <div key={item!.label} className="flex items-center justify-between text-sm">
                  <span className="text-slate-500">{item!.label}</span>
                  <span className="font-semibold text-slate-900 font-mono text-xs">{item!.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Avertissement */}
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs text-amber-800">
            <strong>⚠️ Important :</strong> Ce QR Code atteste de l'existence et du statut du document.
            Il ne constitue pas à lui seul une preuve de paiement.
          </div>
        </div>

        {/* Pied de page */}
        <div className="text-center mt-6 text-xs text-slate-400 space-y-1">
          <p>Vérification effectuée le {new Date().toLocaleString('fr-FR')}</p>
          <p>Pour toute contestation, contactez <strong>support@tradelink.ma</strong></p>
        </div>

      </div>
    </div>
  );
};
