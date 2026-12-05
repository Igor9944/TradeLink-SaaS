import type {
  InstitutionalPageSlug,
  LocalizedText,
  PublicEditorialPageRecord,
} from '../../types';

export const INSTITUTIONAL_PAGE_SLUGS: readonly InstitutionalPageSlug[] = [
  'home',
  'about',
  'services',
  'how-it-works',
  'faq',
  'blog',
  'contact',
  'legal',
  'privacy',
  'cookies',
] as const;

const t = (fr: string, en: string, ar: string): LocalizedText => ({ fr, en, ar });

export function buildDefaultInstitutionalPages(): PublicEditorialPageRecord[] {
  const now = '2026-12-01T09:00:00.000Z';

  return [
    {
      id: 'pub-page-home',
      organizationId: 'org-tradelink-hq',
      slug: 'home',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'L’écosystème B2B unifié du commerce international, de la logistique et de la finance.',
        'The unified B2B ecosystem for international trade, logistics, and finance.',
        'المنظومة الموحدة للأعمال التجارية الدولية واللوجستيات والمالية بين الشركات.'
      ),
      subtitle: t(
        'TradeLink connecte acheteurs professionnels, fournisseurs industriels, transporteurs agréés, comptables et équipes support dans un environnement multilingue sécurisé et traçable.',
        'TradeLink connects enterprise buyers, industrial suppliers, licensed carriers, accountants, and support teams in a secure, traceable multilingual workspace.',
        'يربط منصة TradeLink المشترين المؤسسيين والموردين الصناعيين والناقلين المعتمدين والمحاسبين وفرق الدعم داخل بيئة متعددة اللغات وآمنة وقابلة للتتبع.'
      ),
      badge: t(
        'Plateforme SaaS B2B · Commerce, Logistique & Conformité',
        'B2B SaaS Platform · Trade, Logistics & Compliance',
        'منصة أعمال B2B · التجارة الدولية واللوجستيات والامتثال'
      ),
      seoTitle: t(
        'TradeLink | Plateforme SaaS B2B Commerce International, Logistique & Facturation',
        'TradeLink | B2B International Trade, Logistics & Invoicing SaaS Platform',
        'TradeLink | منصة الأعمال الدولية واللوجستيات والفوترة بين الشركات'
      ),
      seoDescription: t(
        'Pilotez vos achats, devis, expéditions multimodales, dossiers KYC et factures certifiées multi-juridictions (FR, MA, TN, EAU) depuis une seule plateforme B2B.',
        'Manage enterprise procurement, quotes, multimodal shipments, KYC compliance, and multi-jurisdiction certified invoicing from one B2B platform.',
        'إدارة المشتريات وعروض الأسعار والشحنات متعددة الوسائط وملفات KYC والفواتير المعتمدة متعددة الاختصاصات من منصة واحدة.'
      ),
      primaryCtaLabel: t('Ouvrir un compte B2B', 'Open a B2B account', 'إنشاء حساب شركات'),
      primaryCtaHref: '/register',
      secondaryCtaLabel: t('Explorer le catalogue', 'Explore catalog', 'استكشاف الكتالوج'),
      secondaryCtaHref: '/catalogue',
      sections: [
        {
          id: 'home-srv-procurement',
          kind: 'SERVICE',
          order: 1,
          icon: 'warehouse',
          badge: t('Achats & Devis', 'Procurement & RFQ', 'المشتريات وعروض الأسعار'),
          heading: t(
            'Catalogue B2B & Négociation',
            'B2B Catalog & RFQ Negotiation',
            'كتالوج الأعمال والتفاوض'
          ),
          body: t(
            'Centralisez les références fournisseurs, vérifiez les stocks en temps réel, négociez par devis formels et convertissez vos commandes avec traçabilité complète.',
            'Centralize verified supplier SKUs, check real-time inventory, negotiate formal quotes, and convert purchase orders with full auditability.',
            'توحيد أصناف الموردين والتحقق من المخزون الفوري والتفاوض عبر عروض الأسعار وتحويلها إلى طلبات شراء موثقة.'
          ),
          ctaLabel: t('Voir les services', 'View services', 'عرض الخدمات'),
          ctaHref: '/services',
        },
        {
          id: 'home-srv-logistics',
          kind: 'SERVICE',
          order: 2,
          icon: 'container',
          badge: t('Logistique & Douane', 'Logistics & Customs', 'اللوجستيات والجمارك'),
          heading: t(
            'Suivi Multimodal & e-CMR',
            'Multimodal Tracking & e-CMR',
            'التتبع متعدد الوسائط ووثائق النقل'
          ),
          body: t(
            'Affectez vos expéditions routières, maritimes, aériennes ou ferroviaires, signez la preuve de livraison (POD) et remontez les incidents en direct.',
            'Assign road, sea, air, or rail shipments, capture certified Proof of Delivery (POD), and manage transit incidents in real time.',
            'تعيين الشحنات البرية والبحرية والجوية والسككية وتوثيق إثبات التسليم الإلكتروني وإدارة الحوادث فورياً.'
          ),
          ctaLabel: t('Découvrir le workflow', 'Explore workflow', 'استكشاف مسار العمل'),
          ctaHref: '/how-it-works',
        },
        {
          id: 'home-srv-finance',
          kind: 'SERVICE',
          order: 3,
          icon: 'invoice',
          badge: t('Finance & Fiscalité', 'Finance & Tax', 'المالية والضرائب'),
          heading: t(
            'Facturation Certifiée FR / EN / AR',
            'Certified Invoicing FR / EN / AR',
            'فوترة معتمدة بالعربية والفرنسية والإنجليزية'
          ),
          body: t(
            'Générez des factures conformes aux juridictions UE, Maroc, Tunisie et GCC avec empreinte SHA-256, QR de vérification publique et export FEC.',
            'Issue compliant commercial invoices across EU, Morocco, Tunisia, and GCC jurisdictions with SHA-256 sealing, QR verification, and FEC exports.',
            'إصدار فواتير متوافقة مع أنظمة الاتحاد الأوروبي والمغرب وتونس والخليج مع ختم رقمي SHA-256 ورمز QR للتحقق العام.'
          ),
          ctaLabel: t('Explorer les services', 'Explore services', 'استكشاف الخدمات'),
          ctaHref: '/services',
        },
        {
          id: 'home-srv-compliance',
          kind: 'SERVICE',
          order: 4,
          icon: 'insured',
          badge: t('Sécurité & Gouvernance', 'Security & Governance', 'الأمن والحوكمة'),
          heading: t(
            'KYC 7 Jours, MFA & Audit Immuable',
            '7-Day KYC, MFA & Immutable Audit',
            'تحقق KYC والمصادقة الثنائية والتدقيق غير القابل للتعديل'
          ),
          body: t(
            'Conformité encadrée des tiers, isolation stricte par organisation (RBAC + ABAC), authentification Argon2id / TOTP et collaboration via Room Live Google Meet.',
            'Structured counterparty onboarding, strict multi-tenant organization isolation (RBAC + ABAC), Argon2id / TOTP security, and Google Meet collaboration.',
            'تحقق منظم من الأطراف التجارية، وعزل صارم حسب المؤسسة، ومصادقة ثنائية وتعاون مباشر عبر غرف الاجتماعات.'
          ),
          ctaLabel: t('Contacter nos équipes', 'Contact our teams', 'التواصل مع فريقنا'),
          ctaHref: '/contact',
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-about',
      organizationId: 'org-tradelink-hq',
      slug: 'about',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'À propos de TradeLink',
        'About TradeLink',
        'حول منصة TradeLink'
      ),
      subtitle: t(
        'Une infrastructure SaaS conçue pour structurer, sécuriser et accélérer les échanges B2B transfrontaliers entre l’Europe, le Maghreb et le Golfe.',
        'A SaaS infrastructure engineered to structure, secure, and accelerate cross-border B2B trade across Europe, North Africa, and the Gulf.',
        'بنية سحابية مصممة لتنظيم وتأمين وتسريع المبادلات التجارية بين الشركات عبر أوروبا وشمال إفريقيا والخليج.'
      ),
      badge: t(
        'Vision & Gouvernance Institutionnelle',
        'Vision & Institutional Governance',
        'الرؤية والحوكمة المؤسسية'
      ),
      seoTitle: t(
        'À propos | TradeLink B2B Trade Ecosystem',
        'About Us | TradeLink B2B Trade Ecosystem',
        'من نحن | منصة TradeLink للتجارة بين الشركات'
      ),
      seoDescription: t(
        'Découvrez la mission, l’architecture de sécurité et les engagements réglementaires de l’écosystème TradeLink.',
        'Learn about the mission, security architecture, and regulatory commitments of the TradeLink B2B ecosystem.',
        'تعرف على رسالة TradeLink وبنيتها الأمنية والتزاماتها التنظيمية في التجارة الدولية.'
      ),
      primaryCtaLabel: t('Parler à un conseiller', 'Speak with an advisor', 'التحدث مع مستشار'),
      primaryCtaHref: '/contact',
      secondaryCtaLabel: t('Voir comment ça marche', 'See how it works', 'كيف تعمل المنصة'),
      secondaryCtaHref: '/how-it-works',
      sections: [
        {
          id: 'about-sec-mission',
          kind: 'HIGHLIGHT',
          order: 1,
          icon: 'global-reach',
          badge: t('Mission', 'Mission', 'الرسالة'),
          heading: t(
            'Unifier les flux commerciaux, documentaires et financiers',
            'Unify commercial, documentary, and financial workflows',
            'توحيد التدفقات التجارية والمستندات والمعاملات المالية'
          ),
          body: t(
            'Les entreprises importatrices et exportatrices perdent chaque semaine un temps critique entre tableurs, courriels dispersés et portails isolés. TradeLink rassemble la chaîne complète — du devis initial au dédouanement et au rapprochement comptable — sur une source de vérité unique.',
            'Importing and exporting enterprises lose critical hours across spreadsheets, scattered emails, and disconnected portals. TradeLink consolidates the end-to-end chain — from initial quote to customs clearance and accounting reconciliation — into one system of record.',
            'تفقد الشركات المستوردة والمصدرة ساعات حاسمة بين الجداول المنفصلة والرسائل المتفرقة. توحد TradeLink السلسلة الكاملة من عرض السعر حتى التخليص الجمركي والمطابقة المحاسبية في مرجع موحد.'
          ),
        },
        {
          id: 'about-sec-trust',
          kind: 'HIGHLIGHT',
          order: 2,
          icon: 'insured',
          badge: t('Confiance & Conformité', 'Trust & Compliance', 'الثقة والامتثال'),
          heading: t(
            'Isolation multi-tenant et souveraineté des preuves',
            'Multi-tenant isolation and cryptographic proof sovereignty',
            'عزل المؤسسات وسيادة الإثبات الرقمي'
          ),
          body: t(
            'Chaque acteur opère selon son périmètre exact (Acheteur, Fournisseur, Transporteur, Comptable, Support, Administrateur) avec vérification KYC sous 7 jours, contrôle d’attribution stricte et piste d’audit horodatée.',
            'Every participant operates within strictly enforced permissions (Buyer, Supplier, Carrier, Accountant, Support, Admin) backed by 7-day KYC verification, strict assignment controls, and timestamped audit logs.',
            'يعمل كل طرف ضمن صلاحياته المحددة بدقة مع إلزامية التحقق KYC خلال 7 أيام وضوابط التعيين وسجل تدقيق مؤرخ.'
          ),
        },
        {
          id: 'about-sec-languages',
          kind: 'HIGHLIGHT',
          order: 3,
          icon: 'analytics',
          badge: t('Accessibilité', 'Accessibility', 'إتاحة شاملة'),
          heading: t(
            'Trilingue natif : Français, English et العربية (RTL)',
            'Native trilingual experience: French, English, and Arabic (RTL)',
            'دعم أصيل لثلاث لغات: الفرنسية والإنجليزية والعربية (من اليمين لليسار)'
          ),
          body: t(
            'L’ensemble des pages publiques, espaces opérationnels, formulaires, factures PDF et communications commerciales s’adaptent dynamiquement au français, à l’anglais et à l’arabe avec mise en page RTL complète.',
            'All public pages, operational workspaces, forms, PDF invoices, and B2B communications dynamically adapt to French, English, and Arabic with complete RTL layout support.',
            'تتكيف جميع الصفحات العامة ومساحات العمل والنماذج والفواتير والتواصل التجاري بالكامل مع العربية واتجاه الكتابة من اليمين إلى اليسار.'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-services',
      organizationId: 'org-tradelink-hq',
      slug: 'services',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'Services & Capacités de la Plateforme',
        'Platform Services & Capabilities',
        'خدمات المنصة وقدراتها التشغيلية'
      ),
      subtitle: t(
        'Six piliers intégrés couvrant le cycle complet de vos opérations B2B nationales et internationales.',
        'Six integrated pillars covering the entire lifecycle of your domestic and international B2B operations.',
        'ستة محاور متكاملة تغطي دورة العمليات التجارية المحلية والدولية بالكامل.'
      ),
      badge: t('Suite Modulaire B2B', 'Modular B2B Suite', 'منظومة وحدات متكاملة'),
      seoTitle: t(
        'Services B2B | Catalogue, Logistique, Finance, OCR & Room Live — TradeLink',
        'B2B Services | Catalog, Logistics, Finance, OCR & Room Live — TradeLink',
        'الخدمات | الكتالوج واللوجستيات والمالية والغرف المباشرة — TradeLink'
      ),
      seoDescription: t(
        'Explorez les services TradeLink : marketplace B2B, gestion de flotte et e-CMR, facturation multi-juridictions, KYC 7 jours, OCR documentaire et visioconférence sécurisée.',
        'Explore TradeLink services: B2B marketplace, shipment & e-CMR management, multi-jurisdiction invoicing, 7-day KYC, OCR document processing, and secure video rooms.',
        'استكشف خدمات TradeLink: سوق الأعمال وإدارة الشحنات والفوترة متعددة الأنظمة والتحقق الجمركي وOCR والاجتماعات الآمنة.'
      ),
      primaryCtaLabel: t('Demander une démonstration', 'Request a walkthrough', 'طلب عرض توضيحي'),
      primaryCtaHref: '/contact',
      secondaryCtaLabel: t('Consulter la FAQ', 'Read FAQ', 'الأسئلة الشائعة'),
      secondaryCtaHref: '/faq',
      sections: [
        {
          id: 'srv-1-marketplace',
          kind: 'SERVICE',
          order: 1,
          icon: 'pallet-load',
          badge: t('Commerce & Catalogue', 'Commerce & Catalog', 'التجارة والكتالوج'),
          heading: t('Sourcing, Devis & Commandes B2B', 'Sourcing, Quotes & Purchase Orders', 'التوريد وعروض الأسعار والطلبات'),
          body: t(
            'Publication modérée des catalogues fournisseurs, réservation automatique des stocks, gestion des Incoterms et conversion devis-commande sans ressaisie.',
            'Moderated supplier catalogs, automated inventory reservation, Incoterms tracking, and zero-rekeying quote-to-order conversion.',
            'إدارة كتالوجات الموردين وحجز المخزون تلقائياً ومتابعة شروط التسليم الدولية وتحويل عروض الأسعار إلى طلبات.'
          ),
        },
        {
          id: 'srv-2-logistics',
          kind: 'SERVICE',
          order: 2,
          icon: 'semi-truck',
          badge: t('Transport & Douane', 'Freight & Customs', 'النقل والجمارك'),
          heading: t('Orchestration Logistique Multimodale', 'Multimodal Freight Orchestration', 'تنسيق الشحن متعدد الوسائط'),
          body: t(
            'Suivi de 10 statuts officiels, contrôle de chaîne du froid, bordereaux de colisage, preuves de livraison signées (POD) et gestion des litiges transport.',
            '10-stage shipment lifecycle tracking, cold-chain monitoring, detailed packing lists, signed Proof of Delivery (POD), and transport incident workflows.',
            'تتبع مراحل الشحن العشر ومراقبة سلسلة التبريد وقوائم التعبئة وتوقيع إثبات التسليم وإدارة الحوادث.'
          ),
        },
        {
          id: 'srv-3-finance',
          kind: 'SERVICE',
          order: 3,
          icon: 'payment',
          badge: t('Finance & Comptabilité', 'Finance & Accounting', 'المالية والمحاسبة'),
          heading: t('Facturation Multi-Juridictions & Trésorerie', 'Multi-Jurisdiction Invoicing & Treasury', 'الفوترة متعددة الاختصاصات والخزينة'),
          body: t(
            'Moteur fiscal paramétré (UE, Maroc, Tunisie, EAU/GCC, Export), balance âgée, calcul déterministe des pénalités légales (Decimal.js) et vérificateur QR public.',
            'Pre-configured tax rules (EU, Morocco, Tunisia, UAE/GCC, Export), aging balances, deterministic statutory calculations, and public QR verification.',
            'قواعد ضريبية مهيأة للاتحاد الأوروبي والمغرب وتونس والخليج وميزان أعمار الديون والتحقق عبر رمز QR.'
          ),
        },
        {
          id: 'srv-4-kyc',
          kind: 'SERVICE',
          order: 4,
          icon: 'customs-stamp',
          badge: t('Conformité KYC', 'KYC Compliance', 'الامتثال والتحقق'),
          heading: t('Vérification des Tiers & Contrôle RBAC', 'Counterparty Verification & RBAC', 'التحقق من الأطراف والصلاحيات'),
          body: t(
            'Dossiers KYC adaptés par pays et par rôle (RC/ICE, Kbis, Handelsregister, licences transport), relances J+1 à J+7 et validation administrateur tracée.',
            'Jurisdiction- and role-aware KYC dossiers, automated J+1 to J+7 countdown reminders, and fully audited administrator compliance decisions.',
            'ملفات KYC مخصصة حسب البلد والدور الوظيفي مع تنبيهات تلقائية وقرارات مراجعة موثقة.'
          ),
        },
        {
          id: 'srv-5-ai-ocr',
          kind: 'SERVICE',
          order: 5,
          icon: 'scanner',
          badge: t('IDP & Traduction', 'IDP & Translation', 'المعالجة الذكية والترجمة'),
          heading: t('OCR Documentaire & Traduction Hybride', 'Document OCR & Hybrid Translation', 'الاستخلاص الآلي والترجمة'),
          body: t(
            'Extraction structurée des factures, bons de commande et documents CMR avec révision humaine obligatoire, plus traduction contextuelle FR/EN/AR.',
            'Structured field extraction for invoices, purchase orders, and CMR documents with mandatory human verification, plus FR/EN/AR business translation.',
            'استخلاص منظم لبيانات الفواتير وأوامر الشراء ووثائق النقل مع مراجعة بشرية إلزامية وترجمة أعمال فورية.'
          ),
        },
        {
          id: 'srv-6-collab',
          kind: 'SERVICE',
          order: 6,
          icon: 'support',
          badge: t('Collaboration', 'Collaboration', 'التعاون المباشر'),
          heading: t('Messagerie B2B, Support & Room Live', 'B2B Messaging, Helpdesk & Room Live', 'المراسلة والدعم والغرف المباشرة'),
          body: t(
            'Fils de discussion rattachés aux commandes et expéditions, gestion des tickets avec SLA, pièces jointes analysées et réunions Google Meet intégrées.',
            'Order- and shipment-linked messaging threads, SLA-governed support tickets, scanned private attachments, and integrated Google Meet sessions.',
            'محادثات مرتبطة بالطلبات والشحنات وتذاكر دعم وفق مستويات الخدمة ومرفقات مفحوصة واجتماعات مرئية مدمجة.'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-how',
      organizationId: 'org-tradelink-hq',
      slug: 'how-it-works',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'Comment fonctionne TradeLink',
        'How TradeLink Works',
        'كيف تعمل منصة TradeLink'
      ),
      subtitle: t(
        'Un parcours structuré en quatre étapes pour passer de l’inscription entreprise à l’exécution logistique et financière certifiée.',
        'A structured four-step journey from company onboarding to certified logistics and financial settlement.',
        'مسار منظم من أربع مراحل للانتقال من تسجيل الشركة إلى التنفيذ اللوجستي والتسوية المالية المعتمدة.'
      ),
      badge: t('Parcours Opérationnel B2B', 'B2B Operational Workflow', 'مسار العمل التشغيلي'),
      seoTitle: t(
        'Fonctionnement | TradeLink B2B',
        'How It Works | TradeLink B2B',
        'آلية العمل | TradeLink للأعمال'
      ),
      seoDescription: t(
        'Comprenez les 4 étapes du cycle TradeLink : inscription et KYC, devis et commande, transport et suivi, facturation et archivage.',
        'Understand the 4 stages of the TradeLink lifecycle: onboarding & KYC, quote & order, freight & tracking, invoicing & archiving.',
        'تعرّف على مراحل العمل الأربع في TradeLink: التسجيل والتحقق، عروض الأسعار والطلبات، الشحن والتتبع، والفوترة والأرشفة.'
      ),
      primaryCtaLabel: t('Créer votre compte', 'Create your account', 'إنشاء حسابك الآن'),
      primaryCtaHref: '/register',
      secondaryCtaLabel: t('Accéder au catalogue public', 'Open public catalog', 'فتح الكتالوج العام'),
      secondaryCtaHref: '/catalogue',
      sections: [
        {
          id: 'how-step-1',
          kind: 'STEP',
          order: 1,
          icon: 'checklist',
          badge: t('Étape 01', 'Step 01', 'المرحلة 01'),
          heading: t('Inscription Entreprise & Vérification KYC', 'Company Registration & KYC Verification', 'تسجيل المؤسسة والتحقق KYC'),
          body: t(
            'Créez votre organisation (Client, Fournisseur ou Transporteur), activez votre authentification sécurisée et déposez vos pièces légales dans un délai encadré de 7 jours.',
            'Register your organization (Buyer, Supplier, or Carrier), activate secure authentication, and submit legal compliance documents within a structured 7-day window.',
            'سجّل مؤسستك كمشتري أو مورد أو ناقل وفعّل المصادقة الآمنة وأودع مستندات الامتثال القانونية خلال مهلة 7 أيام.'
          ),
        },
        {
          id: 'how-step-2',
          kind: 'STEP',
          order: 2,
          icon: 'handover',
          badge: t('Étape 02', 'Step 02', 'المرحلة 02'),
          heading: t('Demande de Devis, Négociation & Commande', 'Quote Request, Negotiation & Purchase Order', 'طلب عرض السعر والتفاوض وأمر الشراء'),
          body: t(
            'Sélectionnez vos références catalogue, définissez vos quantités, Incoterms et conditions tarifaires, puis convertissez le devis validé en commande ferme avec réservation de stock.',
            'Select catalog items, specify quantities, Incoterms, and commercial terms, and convert approved quotes into firm purchase orders with stock reservation.',
            'اختر المنتجات وحدد الكميات وشروط التسليم ثم حوّل عرض السعر المعتمد إلى طلب شراء مؤكد مع حجز المخزون.'
          ),
        },
        {
          id: 'how-step-3',
          kind: 'STEP',
          order: 3,
          icon: 'route-map',
          badge: t('Étape 03', 'Step 03', 'المرحلة 03'),
          heading: t('Expédition Multimodale & Preuve de Livraison', 'Multimodal Shipment & Proof of Delivery', 'الشحن متعدد الوسائط وإثبات التسليم'),
          body: t(
            'Le transporteur accepte la mission, planifie la collecte, met à jour chaque jalon jusqu’à la destination et génère une preuve de livraison signée horodatée.',
            'Assigned carriers accept missions, schedule pickups, update each transit milestone, and record timestamped digital Proof of Delivery (POD).',
            'يقبل الناقل المهمة ويجدول الاستلام ويحدّث كل محطة عبور حتى التسليم النهائي الموثق بالتوقيع الرقمي.'
          ),
        },
        {
          id: 'how-step-4',
          kind: 'STEP',
          order: 4,
          icon: 'proof-of-delivery',
          badge: t('Étape 04', 'Step 04', 'المرحلة 04'),
          heading: t('Facturation Scellée, Paiement & Contrôle Comptable', 'Sealed Invoicing, Settlement & Audit', 'الفوترة المختومة والتسوية والتدقيق'),
          body: t(
            'Les factures multi-devises sont scellées par empreinte SHA-256 et code QR opaque vérifiable publiquement, puis rapprochées dans l’espace comptable.',
            'Multi-currency invoices are cryptographically sealed with SHA-256 and an opaque publicly verifiable QR code, then reconciled inside the accounting workspace.',
            'تُختم الفواتير متعددة العملات ببصمة SHA-256 ورمز QR قابل للتحقق العام وتُطابق مباشرة في مساحة المحاسبة.'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-faq',
      organizationId: 'org-tradelink-hq',
      slug: 'faq',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'Questions Fréquentes (FAQ)',
        'Frequently Asked Questions (FAQ)',
        'الأسئلة الشائعة'
      ),
      subtitle: t(
        'Réponses claires sur l’inscription, la conformité KYC, la sécurité des accès, les rôles métiers et la facturation B2B.',
        'Clear answers on registration, KYC compliance, access security, enterprise roles, and B2B invoicing.',
        'إجابات واضحة حول التسجيل والامتثال KYC وأمن الحسابات والأدوار المؤسسية والفوترة.'
      ),
      badge: t('Centre de Réponses TradeLink', 'TradeLink Knowledge Desk', 'مركز الإجابات المؤسسي'),
      seoTitle: t(
        'FAQ | TradeLink B2B SaaS',
        'FAQ | TradeLink B2B SaaS',
        'الأسئلة الشائعة | TradeLink'
      ),
      seoDescription: t(
        'Consultez les questions fréquentes sur TradeLink : délai KYC 7 jours, MFA TOTP administrateur, rôles RBAC, langues FR/EN/AR et vérification des factures.',
        'Browse TradeLink FAQs covering 7-day KYC, admin TOTP MFA, RBAC roles, FR/EN/AR localization, and invoice verification.',
        'تصفح الأسئلة الشائعة حول منصة TradeLink: مهلة KYC والمصادقة الثنائية والأدوار واللغات والتحقق من الفواتير.'
      ),
      primaryCtaLabel: t('Poser une question', 'Ask a question', 'طرح سؤال'),
      primaryCtaHref: '/contact',
      secondaryCtaLabel: t('Voir nos services', 'Explore services', 'استكشاف الخدمات'),
      secondaryCtaHref: '/services',
      sections: [
        {
          id: 'faq-1',
          kind: 'FAQ_ITEM',
          order: 1,
          badge: t('Conformité KYC', 'KYC Compliance', 'الامتثال KYC'),
          heading: t(
            'Pourquoi un délai de 7 jours est-il appliqué au dossier KYC ?',
            'Why is a 7-day window enforced on KYC verification?',
            'لماذا تُطبّق مهلة 7 أيام لاستكمال ملف KYC؟'
          ),
          body: t(
            'Afin de garantir l’authenticité de chaque entreprise partenaire, l’utilisateur dispose de 7 jours après validation OTP pour transmettre ses documents légaux (Patente/RC/ICE, Kbis ou licence transport). Des rappels automatiques sont envoyés avant toute restriction préventive.',
            'To verify the legal standing of every counterparty, newly registered accounts have 7 days after OTP confirmation to submit corporate documents. Automated reminders are issued before any preventive account restriction.',
            'لضمان موثوقية جميع الشركات الشريكة، تُمنح الحسابات الجديدة مهلة 7 أيام بعد تأكيد البريد الإلكتروني لإيداع الوثائق القانونية مع إشعارات تذكير تلقائية قبل أي تعليق وقائي.'
          ),
        },
        {
          id: 'faq-2',
          kind: 'FAQ_ITEM',
          order: 2,
          badge: t('Sécurité & Accès', 'Security & Access', 'الأمن والصلاحيات'),
          heading: t(
            'Comment sont protégés les comptes administrateurs et les données inter-entreprises ?',
            'How are administrator accounts and cross-organization data protected?',
            'كيف تتم حماية حسابات الإدارة وعزل بيانات الشركات؟'
          ),
          body: t(
            'Les mots de passe utilisent Argon2id, les administrateurs doivent valider un second facteur TOTP (MFA), et chaque endpoint applique côté serveur le contrôle RBAC, ABAC et l’isolation stricte par organisation et affectation.',
            'Passwords are hashed with Argon2id, administrator sessions require verified TOTP MFA, and every API endpoint enforces server-side RBAC, ABAC, organization tenant isolation, and explicit assignment rules.',
            'تُشفّر كلمات المرور بخوارزمية Argon2id، وتُفرض المصادقة الثنائية TOTP على حسابات الإدارة، مع تطبيق ضوابط RBAC وABAC وعزل المؤسسات على الخادم.'
          ),
        },
        {
          id: 'faq-3',
          kind: 'FAQ_ITEM',
          order: 3,
          badge: t('Facturation', 'Invoicing', 'الفوترة'),
          heading: t(
            'Comment vérifier l’authenticité d’une facture émise sur TradeLink ?',
            'How can I verify the authenticity of a TradeLink-issued invoice?',
            'كيف يمكن التحقق من صحة فاتورة صادرة عبر TradeLink؟'
          ),
          body: t(
            'Chaque facture comporte un QR code opaque relié à un jeton de vérification public accessible depuis la page /verify-invoice, permettant de confirmer son statut, ses montants et son empreinte SHA-256 sans exposer de données confidentielles.',
            'Every commercial invoice carries an opaque QR token verified on /verify-invoice, confirming issuance status, totals, and SHA-256 integrity without exposing private tenant records.',
            'تحمل كل فاتورة رمز QR مرتبطاً بصفحة التحقق العامة /verify-invoice لتأكيد حالة الإصدار والمبالغ وبصمة SHA-256 دون كشف البيانات السرية.'
          ),
        },
        {
          id: 'faq-4',
          kind: 'FAQ_ITEM',
          order: 4,
          badge: t('Multilingue', 'Multilingual', 'تعدد اللغات'),
          heading: t(
            'Quelles langues sont officiellement supportées par l’écosystème TradeLink ?',
            'Which languages are officially supported across the TradeLink platform?',
            'ما هي اللغات المعتمدة رسمياً في منصة TradeLink؟'
          ),
          body: t(
            'TradeLink supporte officiellement le français (FR), l’anglais (EN) et l’arabe (AR) avec bascule RTL native sur l’ensemble de l’interface, des formulaires et des factures PDF.',
            'TradeLink officially supports French (FR), English (EN), and Arabic (AR) with native RTL layout switching across all interfaces, forms, and PDF invoices.',
            'تدعم المنصة رسمياً العربية والفرنسية والإنجليزية مع دعم كامل لاتجاه النص من اليمين إلى اليسار في الواجهات والنماذج والفواتير.'
          ),
        },
        {
          id: 'faq-5',
          kind: 'FAQ_ITEM',
          order: 5,
          badge: t('Rôles Métiers', 'Business Roles', 'الأدوار التشغيلية'),
          heading: t(
            'Un comptable ou un agent support peut-il modifier des commandes ou des pages publiques ?',
            'Can an accountant or support agent modify purchase orders or public pages?',
            'هل يمكن للمحاسب أو موظف الدعم تعديل الطلبات أو صفحات الموقع العام؟'
          ),
          body: t(
            'Non. Le comptable dispose d’un accès strictement en lecture seule sur les données commerciales sources, le support gère uniquement les demandes et tickets de son périmètre, et l’administration éditoriale du site public est réservée aux administrateurs authentifiés avec MFA.',
            'No. Accountants have strict read-only access to commercial source records, support agents only handle assigned or queue-scoped tickets and inquiries, and public CMS administration is restricted to MFA-verified administrators.',
            'لا. يمتلك المحاسب صلاحية قراءة فقط على البيانات التجارية الأصلية، ويعالج فريق الدعم التذاكر والطلبات ضمن نطاقه فقط، بينما يقتصر تعديل صفحات الموقع العام على المسؤولين المصادقين ثنائياً.'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-blog',
      organizationId: 'org-tradelink-hq',
      slug: 'blog',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'Actualités & Notes Réglementaires',
        'Insights & Regulatory Briefings',
        'المقالات والمستجدات التنظيمية'
      ),
      subtitle: t(
        'Analyses opérationnelles sur le commerce international, la conformité documentaire, la logistique et la dématérialisation fiscale.',
        'Operational briefings on international trade, documentary compliance, freight logistics, and e-invoicing.',
        'مقالات تحليلية حول التجارة الدولية والامتثال المستندي واللوجستيات والفوترة الإلكترونية.'
      ),
      badge: t('Éditorial & Veille B2B', 'Editorial & B2B Briefings', 'النشرة التحريرية للأعمال'),
      seoTitle: t(
        'Actualités & Veille B2B | TradeLink',
        'Insights & B2B Briefings | TradeLink',
        'المقالات والمستجدات | TradeLink'
      ),
      seoDescription: t(
        'Lisez les notes techniques et réglementaires de TradeLink sur le fret international, la norme e-CMR, le KYC B2B et la facturation multi-juridictions.',
        'Read TradeLink technical and regulatory briefings covering international freight, e-CMR standards, B2B KYC, and multi-jurisdiction invoicing.',
        'اطلع على المذكرات التقنية والتنظيمية من TradeLink حول الشحن الدولي ووثائق النقل والتحقق المؤسسي والفوترة.'
      ),
      primaryCtaLabel: t('S’inscrire sur la plateforme', 'Join the platform', 'انضم إلى المنصة'),
      primaryCtaHref: '/register',
      secondaryCtaLabel: t('Nous contacter', 'Contact us', 'تواصل معنا'),
      secondaryCtaHref: '/contact',
      sections: [
        {
          id: 'blog-art-1',
          kind: 'ARTICLE',
          order: 1,
          icon: 'customs-stamp',
          badge: t('Conformité Douanière', 'Customs Compliance', 'الامتثال الجمركي'),
          meta: t('Référence · Commerce International', 'Reference · International Trade', 'مرجع · التجارة الدولية'),
          heading: t(
            'Structurer les Incoterms 2020 et les codes HS dans vos devis B2B',
            'Structuring Incoterms 2020 and HS codes across B2B quotes',
            'هيكلة شروط التسليم Incoterms 2020 والرموز الجمركية في عروض الأسعار'
          ),
          body: t(
            'La précision des codes douaniers (HS Code) et la désignation explicite du lieu de transfert de risque (FOB, CIF, DDP) dès le devis réduisent les blocages à l’importation et sécurisent les engagements transport.',
            'Capturing HS tariff codes and explicit risk-transfer points (FOB, CIF, DDP) directly at the quotation stage prevents customs holds and aligns carrier liabilities.',
            'تحديد الرموز الجمركية ومواقع انتقال المخاطر بدقة منذ مرحلة عرض السعر يحد من التأخير الجمركي ويؤمن التزامات النقل.'
          ),
        },
        {
          id: 'blog-art-2',
          kind: 'ARTICLE',
          order: 2,
          icon: 'invoice',
          badge: t('Fiscalité & Audit', 'Tax & Audit', 'الضرائب والتدقيق'),
          meta: t('Référence · Facturation Électronique', 'Reference · E-Invoicing', 'مرجع · الفوترة الإلكترونية'),
          heading: t(
            'Scellement SHA-256 et vérification QR : sécuriser la piste d’audit fiable',
            'SHA-256 sealing and QR verification for reliable audit trails',
            'الختم الرقمي SHA-256 والتحقق عبر QR لحماية مسار التدقيق المالي'
          ),
          body: t(
            'En liant chaque facture à sa commande source, à sa transaction de paiement et à une empreinte cryptographique vérifiable, les directions financières gagnent en rapidité lors des contrôles multi-pays.',
            'Linking each invoice to its source order, payment transaction, and verifiable cryptographic digest accelerates multi-country financial audits.',
            'ربط كل فاتورة بأمر الشراء ومعاملة الدفع وبصمة تشفير قابلة للتحقق يسرّع عمليات التدقيق المالي عبر الدول.'
          ),
        },
        {
          id: 'blog-art-3',
          kind: 'ARTICLE',
          order: 3,
          icon: 'cold-chain',
          badge: t('Logistique', 'Logistics', 'اللوجستيات'),
          meta: t('Référence · Fret Multimodal', 'Reference · Multimodal Freight', 'مرجع · الشحن متعدد الوسائط'),
          heading: t(
            'Chaîne du froid et preuves de livraison numériques (e-POD)',
            'Cold-chain monitoring and digital Proof of Delivery (e-POD)',
            'مراقبة سلسلة التبريد وإثبات التسليم الرقمي الموثق'
          ),
          body: t(
            'La traçabilité continue des écarts thermiques, des réservations transporteurs et des signatures électroniques à quai limite les litiges commerciaux après réception.',
            'Continuous tracking of temperature excursions, carrier reservations, and dockside digital signatures reduces post-delivery commercial disputes.',
            'التتبع المستمر لتغيرات الحرارة وتحفظات الناقل والتوقيعات الرقمية عند الرصيف يقلص النزاعات التجارية بعد الاستلام.'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-contact',
      organizationId: 'org-tradelink-hq',
      slug: 'contact',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'Contacter TradeLink',
        'Contact TradeLink',
        'تواصل مع TradeLink'
      ),
      subtitle: t(
        'Transmettez votre demande commerciale, logistique ou de conformité directement à nos équipes. Un numéro de référence unique est généré immédiatement après enregistrement.',
        'Submit your commercial, logistics, or compliance inquiry directly to our teams. A unique tracking reference is issued immediately upon persistence.',
        'أرسل استفسارك التجاري أو اللوجستي أو المتعلق بالامتثال مباشرة إلى فرقنا مع إصدار رمز مرجعي فوري للمتابعة.'
      ),
      badge: t('Canal Officiel B2B & Support', 'Official B2B & Support Desk', 'قناة التواصل الرسمية للشركات'),
      seoTitle: t(
        'Contact | TradeLink B2B',
        'Contact | TradeLink B2B',
        'اتصل بنا | TradeLink'
      ),
      seoDescription: t(
        'Contactez les équipes TradeLink à Casablanca et Paris pour vos projets e-procurement, partenariats transporteurs et questions de conformité.',
        'Contact TradeLink teams in Casablanca and Paris for enterprise procurement, carrier partnerships, and compliance inquiries.',
        'تواصل مع فرق TradeLink في الدار البيضاء وباريس لمشاريع المشتريات وشراكات النقل واستفسارات الامتثال.'
      ),
      primaryCtaLabel: t('Ouvrir un compte', 'Create an account', 'فتح حساب'),
      primaryCtaHref: '/register',
      secondaryCtaLabel: t('Consulter la FAQ', 'View FAQ', 'الأسئلة الشائعة'),
      secondaryCtaHref: '/faq',
      sections: [
        {
          id: 'contact-office-ma',
          kind: 'OFFICE',
          order: 1,
          icon: 'location-pin',
          badge: t('Siège Opérationnel Afrique & Méditerranée', 'Africa & Mediterranean Hub', 'المقر الإقليمي — إفريقيا والمتوسط'),
          heading: t('Casablanca Finance City', 'Casablanca Finance City', 'القطب المالي للدار البيضاء'),
          body: t(
            'Tour CFC, Boulevard Main, Casablanca 20250, Maroc · Ligne directe : +212 522 00 40 90 · contact@tradelink-global.com',
            'CFC Tower, Main Boulevard, Casablanca 20250, Morocco · Direct line: +212 522 00 40 90 · contact@tradelink-global.com',
            'برج القطب المالي، الدار البيضاء 20250، المغرب · الهاتف المباشر: +212 522 00 40 90 · contact@tradelink-global.com'
          ),
        },
        {
          id: 'contact-office-eu',
          kind: 'OFFICE',
          order: 2,
          icon: 'global-reach',
          badge: t('Bureau Europe & Conformité UE', 'Europe & EU Compliance Desk', 'مكتب أوروبا والامتثال الأوروبي'),
          heading: t('Paris La Défense', 'Paris La Défense', 'باريس لا ديفانس'),
          body: t(
            'Esplanade du Général de Gaulle, 92400 Courbevoie, France · Support dédié : support@tradelink-global.com',
            'Esplanade du Général de Gaulle, 92400 Courbevoie, France · Dedicated desk: support@tradelink-global.com',
            'باريس لا ديفانس، 92400 كوربفوا، فرنسا · الدعم المخصص: support@tradelink-global.com'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-legal',
      organizationId: 'org-tradelink-hq',
      slug: 'legal',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'Mentions Légales & Éditeur',
        'Legal Notice & Publisher Information',
        'البيانات القانونية ومعلومات الناشر'
      ),
      subtitle: t(
        'Informations légales relatives à l’éditeur de la plateforme SaaS TradeLink, à son hébergement et aux règles d’utilisation professionnelle.',
        'Statutory disclosures regarding the TradeLink SaaS publisher, infrastructure hosting, and enterprise terms of use.',
        'الإفصاحات القانونية المتعلقة بناشر منصة TradeLink السحابية والاستضافة وشروط الاستخدام المهني.'
      ),
      badge: t('Information Réglementaire', 'Regulatory Disclosure', 'إشعار تنظيمي'),
      seoTitle: t(
        'Mentions Légales | TradeLink',
        'Legal Notice | TradeLink',
        'البيانات القانونية | TradeLink'
      ),
      seoDescription: t(
        'Mentions légales de la plateforme TradeLink B2B : identification de l’éditeur, responsabilité, propriété intellectuelle et droit applicable.',
        'TradeLink B2B platform legal notice: corporate identification, liability scope, intellectual property, and governing law.',
        'البيانات القانونية لمنصة TradeLink للأعمال: هوية الناشر والملكية الفكرية والقانون المنظم.'
      ),
      sections: [
        {
          id: 'legal-1-publisher',
          kind: 'POLICY',
          order: 1,
          heading: t('1. Éditeur de la plateforme', '1. Platform Publisher', '1. ناشر المنصة'),
          body: t(
            'La plateforme TradeLink B2B est éditée par TradeLink Global Technologies SARL, société dédiée aux infrastructures numériques de commerce international et de logistique B2B.',
            'The TradeLink B2B platform is published by TradeLink Global Technologies SARL, specialized in digital infrastructure for international trade and B2B logistics.',
            'تصدر منصة TradeLink للأعمال عن شركة TradeLink Global Technologies المتخصصة في البنى الرقمية للتجارة الدولية واللوجستيات.'
          ),
        },
        {
          id: 'legal-2-ip',
          kind: 'POLICY',
          order: 2,
          heading: t('2. Propriété intellectuelle & marques', '2. Intellectual Property & Trademarks', '2. الملكية الفكرية والعلامات'),
          body: t(
            'L’architecture logicielle, les interfaces, les schémas de documents certifiés, les textes institutionnels et les éléments visuels sont protégés par les lois applicables sur la propriété intellectuelle.',
            'Software architecture, user interfaces, certified document schemas, editorial content, and visual assets are protected under applicable intellectual property laws.',
            'جميع مكونات البرمجيات والواجهات ونماذج المستندات المعتمدة والمحتوى التحريري محمية بموجب قوانين الملكية الفكرية السارية.'
          ),
        },
        {
          id: 'legal-3-audit',
          kind: 'POLICY',
          order: 3,
          heading: t('3. Intégrité des documents & preuves', '3. Document Integrity & Audit Evidence', '3. سلامة المستندات وأدلة التدقيق'),
          body: t(
            'Les factures, journaux d’audit et preuves de livraison générés dans TradeLink sont associés à des empreintes cryptographiques horodatées permettant d’en vérifier l’authenticité.',
            'Invoices, audit logs, and Proof of Delivery records generated within TradeLink carry timestamped cryptographic digests for integrity verification.',
            'ترتبط الفواتير وسجلات التدقيق وإثباتات التسليم الصادرة عبر المنصة ببصمات تشفير مؤرخة للتحقق من صحتها.'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-privacy',
      organizationId: 'org-tradelink-hq',
      slug: 'privacy',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'Politique de Confidentialité & Protection des Données',
        'Privacy Policy & Data Protection',
        'سياسة الخصوصية وحماية البيانات'
      ),
      subtitle: t(
        'Engagements de TradeLink concernant le traitement des données d’entreprise et personnelles conformément au RGPD et à la loi marocaine 09-08.',
        'TradeLink commitments regarding corporate and personal data processing in accordance with GDPR and Moroccan Law 09-08.',
        'التزامات TradeLink تجاه معالجة بيانات الشركات والأفراد وفق اللائحة العامة لحماية البيانات والقانون رقم 09-08.'
      ),
      badge: t('RGPD & Loi 09-08', 'GDPR & Law 09-08', 'حماية البيانات والامتثال'),
      seoTitle: t(
        'Politique de Confidentialité | TradeLink',
        'Privacy Policy | TradeLink',
        'سياسة الخصوصية | TradeLink'
      ),
      seoDescription: t(
        'Consultez la politique de confidentialité TradeLink : finalités des traitements B2B, durée de conservation, sécurité par chiffrement et droits d’accès.',
        'Review TradeLink privacy policy covering B2B processing purposes, retention rules, encryption safeguards, and data subject rights.',
        'اطلع على سياسة الخصوصية لمنصة TradeLink: أغراض المعالجة ومدة الاحتفاظ والتشفير وحقوق الوصول.'
      ),
      sections: [
        {
          id: 'privacy-1-purpose',
          kind: 'POLICY',
          order: 1,
          heading: t('1. Données collectées & finalités B2B', '1. Collected Data & B2B Purposes', '1. البيانات المجمعة وأغراض المعالجة'),
          body: t(
            'Les données soumises via nos formulaires publics (nom, société, identifiant légal, courriel, téléphone, objet) et dans les espaces authentifiés sont traitées exclusivement pour l’exécution des relations commerciales, le contrôle KYC et l’assistance utilisateur.',
            'Information submitted through public contact forms (name, company, registration ID, email, phone, inquiry) and authenticated workspaces is processed strictly for B2B operations, KYC compliance, and user support.',
            'تُعالج البيانات المقدمة عبر نماذج التواصل العام أو مساحات العمل حصراً لتنفيذ العمليات التجارية والتحقق KYC وتقديم الدعم.'
          ),
        },
        {
          id: 'privacy-2-security',
          kind: 'POLICY',
          order: 2,
          heading: t('2. Isolation & chiffrement des accès', '2. Tenant Isolation & Encryption Safeguards', '2. العزل التنظيمي وتشفير الوصول'),
          body: t(
            'Les mots de passe sont hachés avec Argon2id, les secrets d’API demeurent exclusivement côté serveur et les pièces justificatives KYC transitent par un stockage isolé avec contrôle d’accès basé sur les rôles et organisations.',
            'Credentials are hashed using Argon2id, API secrets remain strictly server-side, and compliance documents reside in access-controlled storage governed by RBAC and organization boundaries.',
            'تُحفظ كلمات المرور بتجزئة Argon2id، وتبقى المفاتيح السرية على الخادم فقط، وتُخزن مستندات الامتثال في مساحات محمية حسب الأدوار والمؤسسات.'
          ),
        },
        {
          id: 'privacy-3-rights',
          kind: 'POLICY',
          order: 3,
          heading: t('3. Exercice de vos droits', '3. Exercising Your Data Rights', '3. ممارسة حقوق الوصول والتعديل'),
          body: t(
            'Vous pouvez demander l’accès, la rectification ou la suppression des données non soumises à conservation légale comptable via notre formulaire officiel /contact ou depuis les paramètres de votre compte.',
            'You may request access, rectification, or erasure of data not subject to statutory accounting retention through our official /contact channel or your account settings.',
            'يمكنك طلب الاطلاع على بياناتك أو تصحيحها أو حذفها ضمن الحدود القانونية المحاسبية عبر صفحة التواصل الرسمية أو إعدادات حسابك.'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'pub-page-cookies',
      organizationId: 'org-tradelink-hq',
      slug: 'cookies',
      status: 'PUBLISHED',
      version: 1,
      title: t(
        'Gestion des Cookies & Traceurs Techniques',
        'Cookie & Technical Storage Policy',
        'سياسة ملفات الارتباط والتخزين التقني'
      ),
      subtitle: t(
        'Transparence complète sur les traceurs strictement nécessaires à la sécurité des sessions et aux préférences d’interface.',
        'Full transparency regarding essential security session cookies and interface preference storage.',
        'شفافية كاملة حول ملفات الارتباط الضرورية لأمن الجلسات وتفضيلات اللغة والمظهر.'
      ),
      badge: t('Préférences & Sécurité Session', 'Preferences & Session Security', 'تفضيلات الجلسة والأمان'),
      seoTitle: t(
        'Cookies & Traceurs | TradeLink',
        'Cookies & Storage | TradeLink',
        'ملفات الارتباط | TradeLink'
      ),
      seoDescription: t(
        'Découvrez comment TradeLink utilise les cookies techniques HttpOnly, les jetons CSRF et les préférences locales de langue et de thème.',
        'Learn how TradeLink uses strictly necessary HttpOnly session cookies, CSRF protection tokens, and local language/theme preferences.',
        'تعرف على كيفية استخدام TradeLink لملفات الجلسة الآمنة ورموز الحماية وتفضيلات اللغة والمظهر.'
      ),
      sections: [
        {
          id: 'cookies-1-essential',
          kind: 'POLICY',
          order: 1,
          heading: t('1. Cookies strictement nécessaires (Session & CSRF)', '1. Strictly Necessary Cookies (Session & CSRF)', '1. ملفات الارتباط الضرورية للأمان'),
          body: t(
            'Ces cookies HttpOnly / SameSite garantissent votre authentification sécurisée, la protection contre les attaques CSRF et le maintien de votre session active. Ils ne peuvent pas être désactivés sans interrompre l’accès sécurisé.',
            'These HttpOnly / SameSite cookies secure authenticated sessions and protect against CSRF attacks. They cannot be disabled without interrupting authenticated access.',
            'تضمن هذه الملفات أمان جلسة الدخول والحماية من هجمات تزوير الطلبات ولا يمكن تعطيلها دون إيقاف الوصول الآمن.'
          ),
        },
        {
          id: 'cookies-2-prefs',
          kind: 'POLICY',
          order: 2,
          heading: t('2. Préférences d’affichage & langue (FR / EN / AR)', '2. Display & Language Preferences (FR / EN / AR)', '2. تفضيلات اللغة والمظهر'),
          body: t(
            'TradeLink mémorise votre choix de langue officielle (français, anglais ou arabe RTL) ainsi que le mode d’apparence (clair, sombre ou système) afin d’offrir une navigation cohérente.',
            'TradeLink stores your selected official language (French, English, or Arabic RTL) and visual theme mode (light, dark, or system) for consistent navigation.',
            'تحفظ المنصة تفضيلك للغة المعتمدة والمظهر الداكن أو الفاتح لتوفير تجربة استخدام متسقة.'
          ),
        },
        {
          id: 'cookies-3-noconsent-ads',
          kind: 'POLICY',
          order: 3,
          heading: t('3. Absence de traceurs publicitaires tiers', '3. Zero Third-Party Ad Tracking', '3. عدم استخدام متتبعات إعلانية خارجية'),
          body: t(
            'TradeLink ne revend aucune donnée de navigation et n’intègre aucun traceur publicitaire tiers sur ses parcours B2B.',
            'TradeLink never sells browsing data and deploys zero third-party advertising trackers across its B2B workflows.',
            'لا تبيع منصة TradeLink بيانات التصفح ولا تستخدم أي متتبعات إعلانية تابعة لجهات خارجية.'
          ),
        },
      ],
      updatedById: 'usr-admin-01',
      publishedById: 'usr-admin-01',
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
  ];
}
