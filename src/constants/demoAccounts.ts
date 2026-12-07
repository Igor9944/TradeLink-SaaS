export type DemoAccountRole =
  | 'CLIENT'
  | 'FOURNISSEUR'
  | 'TRANSPORTEUR'
  | 'COMPTABLE'
  | 'SUPPORT'
  | 'ADMIN';

export interface DemoAccountCredential {
  id: string;
  role: DemoAccountRole;
  roleLabel: string;
  fullName: string;
  companyName: string;
  email: string;
  password: string;
  workspacePath: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccountCredential[] = [
  {
    id: 'demo-client',
    role: 'CLIENT',
    roleLabel: 'Client B2B',
    fullName: 'Sofia Mansouri',
    companyName: 'Atlas Import & Distribution SARL',
    email: 's.mansouri@atlas-import.ma',
    password: 'ClientAtlas!2026',
    workspacePath: '/client/dashboard',
  },
  {
    id: 'demo-supplier',
    role: 'FOURNISSEUR',
    roleLabel: 'Fournisseur',
    fullName: 'Hans Weber',
    companyName: 'EuroTech Industrial GmbH',
    email: 'h.weber@eurotech-supply.de',
    password: 'SupplierEuro!2026',
    workspacePath: '/fournisseur/dashboard',
  },
  {
    id: 'demo-carrier',
    role: 'TRANSPORTEUR',
    roleLabel: 'Transporteur',
    fullName: 'Tariq Alami',
    companyName: 'LogisTrading Maroc SARL',
    email: 't.alami@logistrading.ma',
    password: 'CarrierLogis!2026',
    workspacePath: '/transporteur/dashboard',
  },
  {
    id: 'demo-accountant',
    role: 'COMPTABLE',
    roleLabel: 'Comptable',
    fullName: 'Claire Dupont',
    companyName: 'TradeLink Finance & Audit',
    email: 'c.dupont@tradelink-audit.fr',
    password: 'ComptableSecure!2026',
    workspacePath: '/comptable/dashboard',
  },
  {
    id: 'demo-support',
    role: 'SUPPORT',
    roleLabel: 'Support',
    fullName: 'Stéphane Lefèvre',
    companyName: 'TradeLink Global Support',
    email: 's.lefevre@tradelink-support.com',
    password: 'SupportAgent!2026',
    workspacePath: '/support/dashboard',
  },
  {
    id: 'demo-admin',
    role: 'ADMIN',
    roleLabel: 'Administrateur',
    fullName: 'Karim Benali',
    companyName: 'TradeLink Global HQ',
    email: 'k.benali@tradelink-global.com',
    password: 'AdminTradeLink!2026',
    workspacePath: '/admin/dashboard',
  },
];

export function resolveWorkspaceRedirectTarget(
  role: string,
  serverRedirectTarget?: string | null
): string {
  if (serverRedirectTarget && !serverRedirectTarget.includes('mfa')) {
    return serverRedirectTarget;
  }
  const matched = DEMO_ACCOUNTS.find((account) => account.role === role);
  return matched ? matched.workspacePath : '/';
}
