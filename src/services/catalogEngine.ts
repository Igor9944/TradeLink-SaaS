// Vibe — TRADELINK V6.0 : Performance, Security & Reliability First.

import Decimal from 'decimal.js';
import type {
  ProductItem,
  ProductCategoryRecord,
  ProductCategoryAttribute,
  ProductVariant,
  ProductSpecification,
  ProductPriceTier,
  ProductTechnicalDocument,
  ProductStatus,
  CatalogProductType,
  CatalogVisibility,
  Locale,
  Icon3DName,
} from '../types';
import { getSecureRandomAlphanumeric } from './securityCrypto';
import { isFuzzyMatch, normalizeSearchText } from './globalSearchAndAnalyticsEngine';

Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

// ============================================================================
// RÉFÉRENTIEL INITIAL DES CATÉGORIES HIÉRARCHIQUES (Trilingue FR/EN/AR)
// ============================================================================

export const INITIAL_CATALOG_CATEGORIES: ProductCategoryRecord[] = [
  {
    id: 'cat-cold-chain',
    code: 'COLD_CHAIN',
    icon3d: 'cold-chain',
    imageUrl: '/images/categories/cold-chain.jpg',
    displayOrder: 1,
    isActive: true,
    allowedProductTypes: ['PRODUCT', 'SERVICE'],
    attributes: [
      {
        id: 'attr-cold-temp-range',
        key: 'temperatureRange',
        label: { fr: 'Plage thermique', en: 'Temperature range', ar: 'نطاق الحرارة', es: '' },
        type: 'RANGE',
        required: false,
        unit: '°C',
      },
      {
        id: 'attr-cold-atp',
        key: 'atpCertified',
        label: { fr: 'Certification ATP', en: 'ATP certified', ar: 'شهادة ATP', es: '' },
        type: 'BOOLEAN',
        required: false,
      },
      {
        id: 'attr-cold-certifications',
        key: 'certifications',
        label: { fr: 'Normes qualité', en: 'Quality standards', ar: 'معايير الجودة', es: '' },
        type: 'MULTI_SELECT',
        required: false,
        options: ['ISO 22000', 'HACCP', 'GLOBALG.A.P.', 'BIO_EU', 'HALAL'],
      },
    ],
    name: {
      fr: 'Chaîne du Froid & Agroalimentaire',
      en: 'Cold Chain & Agro-industry',
      ar: 'سلسلة التبريد والصناعات الغذائية',
      es: '',
    },
    description: {
      fr: 'Produits thermosensibles, denrées périssables et équipements frigorifiques certifiés ATP',
      en: 'Temperature-controlled products, perishables and ATP-certified cooling equipment',
      ar: 'المنتجات الحساسة للحرارة والسلع القابلة للتلف ومعدات التبريد المعتمدة',
      es: '',
    },
    subcategories: [
      {
        id: 'subcat-fruits-veg',
        code: 'FRUITS_VEGETABLES',
        parentCategoryId: 'cat-cold-chain',
        icon3d: 'pallet-load',
        displayOrder: 1,
        isActive: true,
        name: {
          fr: 'Fruits & Légumes Frais Export',
          en: 'Fresh Export Fruits & Vegetables',
          ar: 'فواكه وخضروات طازجة للتصدير',
          es: '',
        },
        description: {
          fr: 'Agrumes, primeurs, tomates cerises et dattes Medjool calibrées',
          en: 'Citrus, early produce, cherry tomatoes and graded Medjool dates',
          ar: 'حمضيات وخضروات موسمية وطماطم كرزية وتمور المجهول المصنفة',
          es: '',
        },
      },
      {
        id: 'subcat-seafood-frozen',
        code: 'SEAFOOD_FROZEN',
        parentCategoryId: 'cat-cold-chain',
        icon3d: 'sea-freight',
        displayOrder: 2,
        isActive: true,
        name: {
          fr: 'Produits de la Mer & Surgelés',
          en: 'Seafood & Frozen Fish',
          ar: 'المنتجات البحرية والأسماك المجمدة',
          es: '',
        },
        description: {
          fr: 'Poulpe, calamar, filets surgelés IQF sous -18°C',
          en: 'Octopus, squid, IQF frozen fillets at -18°C',
          ar: 'أخطبوط وحبار وشرائح أسماك مجمدة بتقنية IQF عند -18 درجة مئوية',
          es: '',
        },
      },
    ],
  },
  {
    id: 'cat-industrial',
    code: 'INDUSTRIAL_EQUIPMENT',
    icon3d: 'warehouse-robot',
    imageUrl: '/images/categories/machinery.jpg',
    displayOrder: 2,
    isActive: true,
    allowedProductTypes: ['PRODUCT', 'SERVICE'],
    attributes: [
      {
        id: 'attr-ind-power',
        key: 'powerKw',
        label: { fr: 'Puissance nominale', en: 'Rated power', ar: 'القدرة الاسمية', es: '' },
        type: 'MEASUREMENT',
        required: false,
        unit: 'kW',
      },
      {
        id: 'attr-ind-voltage',
        key: 'voltage',
        label: { fr: 'Tension électrique', en: 'Electrical voltage', ar: 'الجهد الكهربائي', es: '' },
        type: 'SELECT',
        required: false,
        options: ['230V Monophasé', '400V Triphasé', '690V Industriel', 'Hybride / Solaire'],
      },
      {
        id: 'attr-ind-warranty',
        key: 'warrantyMonths',
        label: { fr: 'Garantie constructeur', en: 'Manufacturer warranty', ar: 'ضمان المصنع', es: '' },
        type: 'NUMBER',
        required: false,
        unit: 'mois',
      },
    ],
    name: {
      fr: 'Équipements Industriels & Machines',
      en: 'Industrial Equipment & Machinery',
      ar: 'المعدات الصناعية والآلات',
      es: '',
    },
    description: {
      fr: 'Machines-outils, automates programmables et composants électromécaniques lourds',
      en: 'Machine tools, programmable automations and heavy electromechanical parts',
      ar: 'الآلات والأجهزة القابلة للبرمجة والمكونات الكهروميكانيكية الثقيلة',
      es: '',
    },
    subcategories: [
      {
        id: 'subcat-pumps-motors',
        code: 'PUMPS_MOTORS',
        parentCategoryId: 'cat-industrial',
        icon3d: 'forklift',
        displayOrder: 1,
        isActive: true,
        name: {
          fr: 'Pompes & Moteurs Triphasés',
          en: 'Pumps & Three-phase Motors',
          ar: 'المضخات والمحركات ثلاثية الطور',
          es: '',
        },
        description: {
          fr: 'Groupes motopompes, variateurs de vitesse et générateurs de secours',
          en: 'Motor pump units, speed variators and backup generators',
          ar: 'مجموعات المضخات ومحولات السرعة ومولدات الطوارئ',
          es: '',
        },
      },
    ],
  },
  {
    id: 'cat-pharma',
    code: 'PHARMA_HEALTH',
    icon3d: 'insured',
    imageUrl: '/images/categories/pharma.jpg',
    displayOrder: 3,
    isActive: true,
    allowedProductTypes: ['PRODUCT', 'SERVICE'],
    attributes: [
      {
        id: 'attr-pharma-grade',
        key: 'complianceStandard',
        label: { fr: 'Norme réglementaire', en: 'Regulatory standard', ar: 'المعيار التنظيمي', es: '' },
        type: 'SELECT',
        required: false,
        options: ['CE Médical', 'ISO 13485', 'EU GDP', 'FDA 510(k)'],
      },
      {
        id: 'attr-pharma-sterile',
        key: 'sterileLot',
        label: { fr: 'Lot stérile scellé', en: 'Sealed sterile batch', ar: 'دفعة معقمة مختومة', es: '' },
        type: 'BOOLEAN',
        required: false,
      },
      {
        id: 'attr-pharma-expiry',
        key: 'batchExpiryDate',
        label: { fr: 'Date limite d’utilisation lot', en: 'Batch expiration date', ar: 'تاريخ انتهاء الصلاحية', es: '' },
        type: 'DATE',
        required: false,
      },
    ],
    name: {
      fr: 'Pharmaceutique & Dispositifs Médicaux',
      en: 'Pharmaceuticals & Medical Devices',
      ar: 'المستحضرات الصيدلانية والأجهزة الطبية',
      es: '',
    },
    description: {
      fr: 'Produits de santé sous traçabilité thermique stricte certifiés ISO 13485 / GDP',
      en: 'Healthcare products under strict temperature logging ISO 13485 / GDP certified',
      ar: 'منتجات الرعاية الصحية الخاضعة للتتبع الحراري الصارم والمعتمدة',
      es: '',
    },
    subcategories: [
      {
        id: 'subcat-medical-consumables',
        code: 'MED_CONSUMABLES',
        parentCategoryId: 'cat-pharma',
        icon3d: 'checklist',
        displayOrder: 1,
        isActive: true,
        name: {
          fr: 'Consommables Médicaux Stériles',
          en: 'Sterile Medical Consumables',
          ar: 'مستلزمات طبية معقمة',
          es: '',
        },
        description: {
          fr: 'Gants nitrile, seringues, kits de perfusion et pansements chirurgicaux',
          en: 'Nitrile gloves, syringes, infusion kits and surgical dressings',
          ar: 'قفازات نيتريل ومحاقن ومجموعات حقن وضمادات جراحية',
          es: '',
        },
      },
    ],
  },
  {
    id: 'cat-textile',
    code: 'TEXTILE_RAW',
    icon3d: 'pallet-load',
    imageUrl: '/images/categories/textile.jpg',
    displayOrder: 4,
    isActive: true,
    allowedProductTypes: ['PRODUCT', 'SERVICE'],
    attributes: [
      {
        id: 'attr-textile-composition',
        key: 'fiberComposition',
        label: { fr: 'Composition fibre', en: 'Fiber composition', ar: 'تركيب الألياف', es: '' },
        type: 'TEXT',
        required: false,
      },
      {
        id: 'attr-textile-grammage',
        key: 'fabricWeightGsm',
        label: { fr: 'Grammage tissu', en: 'Fabric weight', ar: 'وزن القماش', es: '' },
        type: 'MEASUREMENT',
        required: false,
        unit: 'g/m²',
      },
      {
        id: 'attr-textile-oeko',
        key: 'oekoTexStandard100',
        label: { fr: 'Certifié OEKO-TEX 100', en: 'OEKO-TEX 100 certified', ar: 'معتمد OEKO-TEX 100', es: '' },
        type: 'BOOLEAN',
        required: false,
      },
    ],
    name: {
      fr: 'Textile, Cuir & Matières Premières',
      en: 'Textiles, Leather & Raw Materials',
      ar: 'المنسوجات والجلود والمواد الخام',
      es: '',
    },
    description: {
      fr: 'Fils de coton peigné, rouleaux denim, cuir tanné végétal et fibres synthétiques',
      en: 'Combed cotton yarn, denim rolls, vegetable tanned leather and synthetic fibers',
      ar: 'خيوط قطنية ممشطة ولفائف الدنيم والجلود المدبوغة والألياف الاصطناعية',
      es: '',
    },
  },
];

// ============================================================================
// MOTEUR CENTRAL DU CATALOGUE B2B (CentralCatalogEngine)
// ============================================================================

export interface CatalogFilterCriteria {
  search?: string;
  categoryId?: string;
  subcategoryId?: string;
  productType?: CatalogProductType;
  visibility?: CatalogVisibility;
  originCountry?: string;
  supplierId?: string;
  minPrice?: string;
  maxPrice?: string;
  currency?: string;
  inStockOnly?: boolean;
  maxMoq?: number;
  incoterm?: string;
  status?: ProductStatus;
  createdFrom?: string;
  createdTo?: string;
  updatedFrom?: string;
  updatedTo?: string;
  attributes?: Record<string, string>;
  sortBy?: 'RELEVANCE' | 'PRICE_ASC' | 'PRICE_DESC' | 'NEWEST' | 'NAME_ASC' | 'AVAILABILITY_DESC';
  page?: number;
  limit?: number;
}

export interface CatalogSearchResult {
  products: ProductItem[];
  total: number;
  page: number;
  totalPages: number;
  facets: {
    categoriesCount: Record<string, number>;
    countriesCount: Record<string, number>;
    statusesCount?: Record<string, number>;
    productTypesCount?: Record<string, number>;
    minPriceDetected: string;
    maxPriceDetected: string;
  };
}

export interface ProductComparisonMatrix {
  products: ProductItem[];
  attributes: {
    key: string;
    label: string;
    valuesByProductId: Record<string, string>;
  }[];
}

export interface BulkImportResult {
  totalProcessed: number;
  successfulImports: number;
  failedImports: number;
  importedProducts: ProductItem[];
  errors: { row: number; sku?: string; error: string }[];
}

export class CentralCatalogEngine {
  private categories: Map<string, ProductCategoryRecord> = new Map();
  private products: Map<string, ProductItem> = new Map();
  private clientFavorites: Map<string, Set<string>> = new Map(); // userId -> Set<productId>

  constructor(
    initialCategories: ProductCategoryRecord[] = INITIAL_CATALOG_CATEGORIES,
    initialProducts: ProductItem[] = []
  ) {
    for (const cat of initialCategories) {
      this.categories.set(cat.id, structuredClone(cat));
      if (cat.subcategories) {
        for (const sub of cat.subcategories) {
          this.categories.set(sub.id, structuredClone(sub));
        }
      }
    }
    for (const prod of initialProducts) {
      this.products.set(prod.id, structuredClone(prod));
    }
  }

  public resetEngine(
    initialCategories: ProductCategoryRecord[] = INITIAL_CATALOG_CATEGORIES,
    initialProducts: ProductItem[] = []
  ): void {
    this.categories.clear();
    this.products.clear();
    this.clientFavorites.clear();
    for (const cat of initialCategories) {
      this.categories.set(cat.id, structuredClone(cat));
      if (cat.subcategories) {
        for (const sub of cat.subcategories) {
          this.categories.set(sub.id, structuredClone(sub));
        }
      }
    }
    for (const prod of initialProducts) {
      this.products.set(prod.id, structuredClone(prod));
    }
  }

  public syncProducts(products: ProductItem[], overwriteExisting = false): void {
    for (const p of products) {
      if (overwriteExisting || !this.products.has(p.id)) {
        this.products.set(p.id, structuredClone(p));
      }
    }
  }

  /**
   * Résout le prix unitaire B2B applicable selon la quantité commandée (paliers dégressifs) et la variante éventuelle
   */
  public resolveTieredUnitPrice(
    product: ProductItem,
    quantity: number,
    variantId?: string
  ): {
    unitPrice: string;
    appliedTier?: ProductPriceTier;
    appliedVariant?: ProductVariant;
  } {
    let baseDec = new Decimal(product.unitPrice || '0.00');
    let appliedTier: ProductPriceTier | undefined;

    if (Array.isArray(product.priceTiers) && product.priceTiers.length > 0) {
      const sortedTiers = [...product.priceTiers].sort((a, b) => b.minQuantity - a.minQuantity);
      for (const tier of sortedTiers) {
        const meetsMin = quantity >= tier.minQuantity;
        const meetsMax = tier.maxQuantity === undefined || quantity <= tier.maxQuantity;
        if (meetsMin && meetsMax) {
          appliedTier = tier;
          if (tier.unitPrice) {
            baseDec = new Decimal(tier.unitPrice);
          } else if (tier.discountPct) {
            const disc = new Decimal(tier.discountPct).dividedBy(100);
            baseDec = baseDec.minus(baseDec.times(disc));
          }
          break;
        }
      }
    }

    let appliedVariant: ProductVariant | undefined;
    if (variantId && Array.isArray(product.variants)) {
      appliedVariant = product.variants.find((v) => v.id === variantId || v.sku === variantId);
      if (appliedVariant && appliedVariant.priceDelta) {
        const deltaStr = appliedVariant.priceDelta.replace(/^\+/, '');
        baseDec = baseDec.plus(new Decimal(deltaStr || '0.00'));
      }
    }

    return {
      unitPrice: Decimal.max(0, baseDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      appliedTier,
      appliedVariant,
    };
  }

  public getProductById(id: string): ProductItem | null {
    const prod = this.products.get(id);
    return prod ? structuredClone(prod) : null;
  }

  public getAllProducts(): ProductItem[] {
    return Array.from(this.products.values()).map((p) => structuredClone(p));
  }

  // ==========================================================================
  // 1. GESTION DES CATÉGORIES
  // ==========================================================================

  public listCategories(includeInactive = false): ProductCategoryRecord[] {
    const rootCategories: ProductCategoryRecord[] = [];
    for (const cat of this.categories.values()) {
      if (!cat.parentCategoryId) {
        if (!cat.isActive && !includeInactive) continue;
        const copy = structuredClone(cat);
        // Attacher les sous-catégories
        copy.subcategories = Array.from(this.categories.values())
          .filter((sub) => sub.parentCategoryId === cat.id)
          .filter((sub) => (includeInactive ? true : sub.isActive))
          .sort((a, b) => a.displayOrder - b.displayOrder);
        rootCategories.push(copy);
      }
    }
    return rootCategories.sort((a, b) => a.displayOrder - b.displayOrder);
  }

  public getCategoryById(id: string): ProductCategoryRecord | null {
    const cat = this.categories.get(id);
    return cat ? structuredClone(cat) : null;
  }

  public createCategory(params: {
    code: string;
    slug?: string;
    name: Record<Locale, string>;
    description: Record<Locale, string>;
    parentCategoryId?: string;
    icon3d?: Icon3DName;
    imageUrl?: string;
    displayOrder?: number;
    isActive?: boolean;
    allowedProductTypes?: CatalogProductType[];
    attributes?: ProductCategoryAttribute[];
    seoMetadata?: Record<string, string>;
  }): ProductCategoryRecord {
    const code = params.code.trim().toUpperCase();
    if (!code) {
      const err = new Error('CATEGORY_CODE_REQUIRED');
      (err as any).statusCode = 400;
      throw err;
    }
    if (Array.from(this.categories.values()).some((category) => category.code.toUpperCase() === code)) {
      const err = new Error('CATEGORY_CODE_ALREADY_EXISTS');
      (err as any).statusCode = 409;
      throw err;
    }
    if (params.parentCategoryId && !this.categories.has(params.parentCategoryId)) {
      const err = new Error('PARENT_CATEGORY_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    const generatedSlug = (params.slug || params.name.fr)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const slug = generatedSlug || code.toLowerCase();
    if (Array.from(this.categories.values()).some((category) => category.slug === slug)) {
      const err = new Error('CATEGORY_SLUG_ALREADY_EXISTS');
      (err as any).statusCode = 409;
      throw err;
    }

    const id = `cat-${code.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${getSecureRandomAlphanumeric(6).toLowerCase()}`;
    const record: ProductCategoryRecord = {
      id,
      code,
      slug,
      name: params.name,
      description: params.description,
      parentCategoryId: params.parentCategoryId,
      icon3d: params.icon3d || 'pallet-load',
      imageUrl: params.imageUrl,
      displayOrder: params.displayOrder ?? this.categories.size + 1,
      isActive: params.isActive ?? true,
      allowedProductTypes: params.allowedProductTypes,
      attributes: params.attributes ? structuredClone(params.attributes) : [],
      seoMetadata: params.seoMetadata ? structuredClone(params.seoMetadata) : undefined,
    };

    this.categories.set(id, record);
    return structuredClone(record);
  }

  public updateCategory(
    id: string,
    updates: Partial<ProductCategoryRecord>
  ): ProductCategoryRecord {
    const existing = this.categories.get(id);
    if (!existing) {
      const err = new Error('CATEGORY_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    if (updates.code && Array.from(this.categories.values()).some(
      (category) => category.id !== id && category.code.toUpperCase() === updates.code!.toUpperCase()
    )) {
      const err = new Error('CATEGORY_CODE_ALREADY_EXISTS');
      (err as any).statusCode = 409;
      throw err;
    }
    if (updates.slug && Array.from(this.categories.values()).some(
      (category) => category.id !== id && category.slug === updates.slug
    )) {
      const err = new Error('CATEGORY_SLUG_ALREADY_EXISTS');
      (err as any).statusCode = 409;
      throw err;
    }
    if (updates.parentCategoryId) {
      if (!this.categories.has(updates.parentCategoryId)) {
        const err = new Error('PARENT_CATEGORY_NOT_FOUND');
        (err as any).statusCode = 404;
        throw err;
      }
      let parentId: string | undefined = updates.parentCategoryId;
      while (parentId) {
        if (parentId === id) {
          const err = new Error('CATEGORY_HIERARCHY_CYCLE');
          (err as any).statusCode = 400;
          throw err;
        }
        parentId = this.categories.get(parentId)?.parentCategoryId;
      }
    }

    const updated: ProductCategoryRecord = {
      ...existing,
      ...updates,
      id: existing.id,
    };

    this.categories.set(id, updated);
    return structuredClone(updated);
  }

  public deleteCategory(id: string): { success: boolean; message: string } {
    const existing = this.categories.get(id);
    if (!existing) {
      const err = new Error('CATEGORY_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    // 1. Contrôle : Interdire la suppression si des sous-catégories y sont rattachées
    const hasSubcategories = Array.from(this.categories.values()).some(
      (c) => c.parentCategoryId === id
    );
    if (hasSubcategories) {
      const err = new Error('CANNOT_DELETE_CATEGORY_WITH_CHILDREN');
      (err as any).statusCode = 400;
      throw err;
    }

    // 2. Contrôle : Interdire la suppression si des produits y sont rattachés
    const hasLinkedProducts = Array.from(this.products.values()).some(
      (p) => p.categoryId === id || p.subcategoryId === id || p.category === existing.code
    );
    if (hasLinkedProducts) {
      const err = new Error('CANNOT_DELETE_CATEGORY_WITH_LINKED_PRODUCTS');
      (err as any).statusCode = 400;
      throw err;
    }

    this.categories.delete(id);
    return { success: true, message: `Catégorie ${id} supprimée avec succès.` };
  }

  public archiveCategory(id: string): ProductCategoryRecord {
    const existing = this.categories.get(id);
    if (!existing) {
      const err = new Error('CATEGORY_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }
    const archived = { ...existing, isActive: false };
    this.categories.set(id, archived);
    return structuredClone(archived);
  }

  public restoreCategory(id: string): ProductCategoryRecord {
    const existing = this.categories.get(id);
    if (!existing) {
      const err = new Error('CATEGORY_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }
    const restored = { ...existing, isActive: true };
    this.categories.set(id, restored);
    return structuredClone(restored);
  }

  // ==========================================================================
  // 2. GESTION DES PRODUITS (CRUD, MODÉRATION, SÉCURITÉ)
  // ==========================================================================

  public createProduct(params: {
    sku: string;
    supplierId: string;
    supplierName: string;
    supplierCountry?: string;
    category: string;
    categoryId?: string;
    subcategory?: string;
    subcategoryId?: string;
    name: Record<Locale, string>;
    description: Record<Locale, string>;
    unitPrice: string;
    currency: string;
    taxRate?: string;
    unit: string;
    stockAvailable: number;
    minOrderQuantity?: number;
    minStockAlert?: number;
    icon3d?: Icon3DName;
    photos?: string[];
    gallery?: string[];
    specifications?: ProductSpecification[];
    variants?: ProductVariant[];
    priceTiers?: ProductPriceTier[];
    technicalDocuments?: ProductTechnicalDocument[];
    originCountry: string;
    incoterm: string;
    leadTimeDays: number;
    productType?: ProductItem['productType'];
    shortDescription?: ProductItem['shortDescription'];
    brand?: string;
    manufacturer?: string;
    tags?: string[];
    attributes?: ProductItem['attributes'];
    visibility?: ProductItem['visibility'];
    expiresAt?: string;
    requireAdminReview?: boolean;
    originalLanguage?: Locale;
  }): ProductItem {
    // 1. Unicité du SKU
    const existingSku = Array.from(this.products.values()).find(
      (p) => p.sku.toUpperCase() === params.sku.toUpperCase()
    );
    if (existingSku) {
      const err = new Error('SKU_ALREADY_EXISTS');
      (err as any).statusCode = 400;
      throw err;
    }

    // 2. Validation prix et stock
    if (new Decimal(params.unitPrice).isNegative()) {
      const err = new Error('INVALID_NEGATIVE_PRICE');
      (err as any).statusCode = 400;
      throw err;
    }
    if (params.stockAvailable < 0) {
      const err = new Error('INVALID_NEGATIVE_STOCK');
      (err as any).statusCode = 400;
      throw err;
    }

    // 2bis. Validation stricte des valeurs d'attributs typés fournies
    const targetCategory = params.categoryId ? this.categories.get(params.categoryId) : undefined;
    if (targetCategory && params.attributes && Object.keys(params.attributes).length > 0) {
      this.validateProvidedAttributes(targetCategory, params.attributes);
    }

    const id = `prod-${Date.now()}-${getSecureRandomAlphanumeric(5)}`;
    const now = new Date().toISOString();

    // Keep supplier-provided translations intact; translated text must be explicitly reviewed.
    const originalLang = params.originalLanguage || 'fr';
    const translatedName = { ...params.name };
    const translatedDesc = { ...params.description };

    const productRecord: ProductItem = {
      id,
      sku: params.sku.toUpperCase(),
      productType: params.productType || 'PRODUCT',
      supplierId: params.supplierId,
      supplierName: params.supplierName,
      supplierCountry: params.supplierCountry || params.originCountry,
      category: params.category,
      categoryId: params.categoryId,
      subcategory: params.subcategory,
      subcategoryId: params.subcategoryId,
      name: translatedName,
      shortDescription: params.shortDescription,
      description: translatedDesc,
      brand: params.brand,
      manufacturer: params.manufacturer,
      tags: params.tags || [],
      attributes: params.attributes || {},
      visibility: params.visibility || 'PUBLIC',
      unitPrice: new Decimal(params.unitPrice).toFixed(2),
      currency: params.currency || 'EUR',
      taxRate: params.taxRate || '0.20',
      unit: params.unit || 'Palette',
      stockAvailable: params.stockAvailable,
      stockReserved: 0,
      minStockAlert: params.minStockAlert || 10,
      minOrderQuantity: params.minOrderQuantity || 1,
      icon3d: params.icon3d || 'pallet-load',
      photos: params.photos || (params.gallery && params.gallery.length > 0 ? [params.gallery[0]] : []),
      gallery: params.gallery || params.photos || [],
      specifications: params.specifications || [],
      variants: params.variants || [],
      priceTiers: params.priceTiers || [],
      technicalDocuments: params.technicalDocuments || [],
      originCountry: params.originCountry,
      incoterm: params.incoterm || 'FOB',
      leadTimeDays: params.leadTimeDays || 3,
      isPublished: false,
      status: 'DRAFT',
      originalLanguage: originalLang,
      isAutoTranslated: false,
      createdAt: now,
      updatedAt: now,
      expiresAt: params.expiresAt,
    };

    this.products.set(id, productRecord);
    return structuredClone(productRecord);
  }

  private validateProvidedAttributes(
    category: ProductCategoryRecord,
    attributes: Record<string, string | number | boolean | string[]>
  ): void {
    if (!category.attributes || category.attributes.length === 0) return;
    const byKey = new Map(category.attributes.map((attr) => [attr.key, attr]));
    for (const [key, value] of Object.entries(attributes)) {
      const def = byKey.get(key);
      if (!def || value === undefined || value === null || value === '') continue;
      const valid = this.isAttributeValueValid(def, value);
      if (!valid) {
        const err = new Error(`INVALID_PRODUCT_ATTRIBUTE_VALUE:${key}`);
        (err as any).statusCode = 400;
        throw err;
      }
    }
  }

  private isAttributeValueValid(
    definition: ProductCategoryAttribute,
    value: string | number | boolean | string[]
  ): boolean {
    if (definition.type === 'NUMBER' || definition.type === 'MEASUREMENT') {
      return typeof value !== 'boolean' && !Array.isArray(value) && Number.isFinite(Number(value));
    }
    if (definition.type === 'SELECT') {
      return !definition.options?.length || definition.options.includes(String(value));
    }
    if (definition.type === 'MULTI_SELECT') {
      return Array.isArray(value) && value.every((option) => !definition.options?.length || definition.options.includes(option));
    }
    if (definition.type === 'BOOLEAN') {
      return typeof value === 'boolean';
    }
    if (definition.type === 'TEXT') {
      return typeof value === 'string' && value.trim().length > 0;
    }
    if (definition.type === 'RANGE') {
      return typeof value === 'string' && /^\s*-?\d+(?:\.\d+)?\s*(?:-|–|to)\s*-?\d+(?:\.\d+)?\s*$/i.test(value);
    }
    if (definition.type === 'DATE') {
      return !Number.isNaN(Date.parse(String(value)));
    }
    return true;
  }

  public updateProduct(
    id: string,
    actorId: string,
    actorRole: string,
    updates: Partial<ProductItem>
  ): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    // Sécurité Anti-IDOR : seul le fournisseur propriétaire ou l'Admin peut modifier
    if (actorRole !== 'ADMIN' && existing.supplierId !== actorId) {
      const err = new Error('FORBIDDEN_IDOR_PRODUCT_OWNERSHIP');
      (err as any).statusCode = 403;
      throw err;
    }

    if (actorRole !== 'ADMIN' && ['ARCHIVED', 'SUSPENDED', 'EXPIRED'].includes(existing.status || '')) {
      const err = new Error('PRODUCT_STATUS_REQUIRES_ADMIN_ACTION');
      (err as any).statusCode = 409;
      throw err;
    }

    const safeUpdates = { ...updates };
    delete safeUpdates.id;
    delete safeUpdates.supplierId;
    delete safeUpdates.supplierName;
    delete safeUpdates.organizationId;
    delete safeUpdates.status;
    delete safeUpdates.isPublished;
    delete safeUpdates.createdAt;
    delete safeUpdates.publishedAt;

    // Si le SKU est mis à jour, vérifier l'unicité
    if (safeUpdates.sku && safeUpdates.sku.toUpperCase() !== existing.sku) {
      const dup = Array.from(this.products.values()).find(
        (p) => p.sku.toUpperCase() === safeUpdates.sku!.toUpperCase() && p.id !== id
      );
      if (dup) {
        const err = new Error('SKU_ALREADY_EXISTS');
        (err as any).statusCode = 400;
        throw err;
      }
    }

    const sensitiveKeys: Array<keyof ProductItem> = [
      'sku', 'productType', 'category', 'categoryId', 'subcategory', 'subcategoryId',
      'name', 'shortDescription', 'description', 'brand', 'manufacturer', 'originCountry',
      'specifications', 'attributes', 'photos', 'gallery', 'technicalDocuments', 'tags',
    ];
    const hasProductChanges = Object.keys(safeUpdates).length > 0;
    const hasSensitiveChanges = sensitiveKeys.some((key) => key in safeUpdates);
    const currentStatus = existing.status || (existing.isPublished ? 'PUBLISHED' : 'DRAFT');
    let nextStatus = currentStatus;
    if (actorRole === 'FOURNISSEUR' && currentStatus === 'PUBLISHED' && hasSensitiveChanges) {
      nextStatus = 'DRAFT';
    } else if (actorRole === 'FOURNISSEUR' && currentStatus === 'PENDING_REVIEW' && hasProductChanges) {
      nextStatus = 'DRAFT';
    } else if (actorRole === 'FOURNISSEUR' && ['REJECTED', 'INCOMPLETE'].includes(currentStatus)) {
      nextStatus = 'DRAFT';
    }

    const targetCategoryId = safeUpdates.categoryId || existing.categoryId;
    const targetCategory = targetCategoryId ? this.categories.get(targetCategoryId) : undefined;
    if (targetCategory && safeUpdates.attributes) {
      this.validateProvidedAttributes(targetCategory, safeUpdates.attributes);
    }

    const updated: ProductItem = {
      ...existing,
      ...safeUpdates,
      id: existing.id,
      supplierId: existing.supplierId, // Immuable
      supplierName: existing.supplierName,
      organizationId: existing.organizationId,
      status: nextStatus,
      isPublished: nextStatus === 'PUBLISHED',
      updatedAt: new Date().toISOString(),
    };

    this.products.set(id, updated);
    return structuredClone(updated);
  }

  public getProductSubmissionIssues(product: ProductItem): string[] {
    const issues: string[] = [];
    if (!product.sku.trim()) issues.push('sku');
    if (!product.categoryId || !this.categories.has(product.categoryId)) issues.push('categoryId');
    if (!product.name.fr?.trim()) issues.push('name.fr');
    if (!product.name.en?.trim()) issues.push('name.en');
    if (!product.name.ar?.trim()) issues.push('name.ar');
    if (!product.description.fr?.trim()) issues.push('description.fr');
    if (!product.description.en?.trim()) issues.push('description.en');
    if (!product.description.ar?.trim()) issues.push('description.ar');
    if (!product.unit?.trim()) issues.push('unit');
    if (!product.currency?.trim()) issues.push('currency');
    if (!product.originCountry?.trim()) issues.push('originCountry');
    if (!product.incoterm?.trim()) issues.push('incoterm');
    if (!Number.isFinite(product.leadTimeDays) || product.leadTimeDays < 0) issues.push('leadTimeDays');
    if (!Number.isFinite(Number(product.unitPrice)) || Number(product.unitPrice) < 0) issues.push('unitPrice');

    const category = product.categoryId ? this.categories.get(product.categoryId) : undefined;
    if (category && !category.isActive) issues.push('categoryId.inactive');
    if (category?.allowedProductTypes?.length && !category.allowedProductTypes.includes(product.productType || 'PRODUCT')) {
      issues.push('productType.notAllowed');
    }
    if (category?.attributes) {
      for (const definition of category.attributes) {
        const dependencyValue = definition.dependsOn
          ? product.attributes?.[definition.dependsOn.attributeId]
          : undefined;
        if (definition.dependsOn && String(dependencyValue) !== definition.dependsOn.value) continue;
        if (!definition.required) continue;
        const value = product.attributes?.[definition.key];
        if (value === undefined || value === null || value === '') {
          issues.push(`attributes.${definition.key}`);
          continue;
        }
        if (definition.type === 'NUMBER' && !Number.isFinite(Number(value))) {
          issues.push(`attributes.${definition.key}`);
        } else if (definition.type === 'SELECT' && (!definition.options || !definition.options.includes(String(value)))) {
          issues.push(`attributes.${definition.key}`);
        } else if (
          definition.type === 'MULTI_SELECT' &&
          (!Array.isArray(value) || value.some((option) => !definition.options?.includes(option)))
        ) {
          issues.push(`attributes.${definition.key}`);
        } else if (definition.type === 'BOOLEAN' && typeof value !== 'boolean') {
          issues.push(`attributes.${definition.key}`);
        } else if (definition.type === 'TEXT' && (typeof value !== 'string' || !value.trim())) {
          issues.push(`attributes.${definition.key}`);
        } else if (definition.type === 'MEASUREMENT' && !Number.isFinite(Number(value))) {
          issues.push(`attributes.${definition.key}`);
        } else if (
          definition.type === 'RANGE' &&
          (typeof value !== 'string' || !/^\s*-?\d+(?:\.\d+)?\s*(?:-|–|to)\s*-?\d+(?:\.\d+)?\s*$/i.test(value))
        ) {
          issues.push(`attributes.${definition.key}`);
        } else if (definition.type === 'DATE' && Number.isNaN(Date.parse(String(value)))) {
          issues.push(`attributes.${definition.key}`);
        }
      }
    }
    return [...new Set(issues)];
  }

  public submitProduct(id: string, actorId: string, actorRole: string): {
    product: ProductItem;
    missingFields: string[];
  } {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }
    if (actorRole !== 'ADMIN' && existing.supplierId !== actorId) {
      const err = new Error('FORBIDDEN_IDOR_PRODUCT_OWNERSHIP');
      (err as any).statusCode = 403;
      throw err;
    }
    if (!['DRAFT', 'INCOMPLETE', 'REJECTED'].includes(existing.status || '')) {
      const err = new Error('INVALID_PRODUCT_SUBMISSION_TRANSITION');
      (err as any).statusCode = 409;
      throw err;
    }
    const missingFields = this.getProductSubmissionIssues(existing);
    existing.status = missingFields.length ? 'INCOMPLETE' : 'PENDING_REVIEW';
    existing.isPublished = false;
    if (!missingFields.length) existing.adminRejectionReason = undefined;
    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return { product: structuredClone(existing), missingFields };
  }

  public updateStockAndPriceQuick(
    id: string,
    actorId: string,
    actorRole: string,
    params: { stockAvailable?: number; unitPrice?: string }
  ): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    if (actorRole !== 'ADMIN' && existing.supplierId !== actorId) {
      const err = new Error('FORBIDDEN_IDOR_PRODUCT_OWNERSHIP');
      (err as any).statusCode = 403;
      throw err;
    }

    if (params.stockAvailable !== undefined) {
      if (params.stockAvailable < 0) {
        const err = new Error('INVALID_NEGATIVE_STOCK');
        (err as any).statusCode = 400;
        throw err;
      }
      existing.stockAvailable = params.stockAvailable;
    }

    if (params.unitPrice !== undefined) {
      if (new Decimal(params.unitPrice).isNegative()) {
        const err = new Error('INVALID_NEGATIVE_PRICE');
        (err as any).statusCode = 400;
        throw err;
      }
      existing.unitPrice = new Decimal(params.unitPrice).toFixed(2);
    }

    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  public updateProductStockQuantities(
    id: string,
    quantities: {
      stockAvailable?: number;
      stockReserved?: number;
      stockOrdered?: number;
      stockShipped?: number;
    }
  ): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    if (quantities.stockAvailable !== undefined) {
      if (quantities.stockAvailable < 0) {
        const err = new Error('INVALID_NEGATIVE_STOCK');
        (err as any).statusCode = 400;
        throw err;
      }
      existing.stockAvailable = quantities.stockAvailable;
    }
    if (quantities.stockReserved !== undefined) {
      if (quantities.stockReserved < 0) {
        const err = new Error('INVALID_NEGATIVE_STOCK_RESERVED');
        (err as any).statusCode = 400;
        throw err;
      }
      existing.stockReserved = quantities.stockReserved;
    }
    if (quantities.stockOrdered !== undefined) {
      existing.stockOrdered = Math.max(0, quantities.stockOrdered);
    }
    if (quantities.stockShipped !== undefined) {
      existing.stockShipped = Math.max(0, quantities.stockShipped);
    }

    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  public archiveProduct(id: string, actorId: string, actorRole: string): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }
    if (actorRole !== 'ADMIN' && existing.supplierId !== actorId) {
      const err = new Error('FORBIDDEN_IDOR_PRODUCT_OWNERSHIP');
      (err as any).statusCode = 403;
      throw err;
    }
    existing.status = 'ARCHIVED';
    existing.isPublished = false;
    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  public deleteProduct(id: string, actorId: string, actorRole: string): { success: boolean; message: string } {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    if (actorRole !== 'ADMIN' && existing.supplierId !== actorId) {
      const err = new Error('FORBIDDEN_IDOR_PRODUCT_OWNERSHIP');
      (err as any).statusCode = 403;
      throw err;
    }

    this.products.delete(id);
    return { success: true, message: `Produit ${id} supprimé avec succès.` };
  }

  // ==========================================================================
  // 3. WORKFLOW DE MODÉRATION & SIGNALEMENT (ADMIN)
  // ==========================================================================

  public moderateProductPublication(
    id: string,
    action: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES',
    reason?: string
  ): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    if (action === 'APPROVE') {
      if (existing.status !== 'PENDING_REVIEW') {
        const err = new Error('INVALID_PRODUCT_APPROVAL_TRANSITION');
        (err as any).statusCode = 409;
        throw err;
      }
      existing.status = 'PUBLISHED';
      existing.isPublished = true;
      existing.adminRejectionReason = undefined;
      existing.publishedAt = new Date().toISOString();
    } else {
      if (!reason?.trim()) {
        const err = new Error('REJECTION_REASON_MANDATORY');
        (err as any).statusCode = 400;
        throw err;
      }
      if (existing.status !== 'PENDING_REVIEW') {
        const err = new Error('INVALID_PRODUCT_REJECTION_TRANSITION');
        (err as any).statusCode = 409;
        throw err;
      }
      existing.status = 'REJECTED';
      existing.isPublished = false;
      existing.adminRejectionReason = reason;
    }

    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  public reportProduct(id: string, reason: string): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    existing.isReported = true;
    existing.reportReason = reason;
    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  public suspendProduct(id: string, reason: string): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }

    if (existing.status !== 'PUBLISHED') {
      const err = new Error('INVALID_PRODUCT_SUSPENSION_TRANSITION');
      (err as any).statusCode = 409;
      throw err;
    }
    existing.status = 'SUSPENDED';
    existing.isPublished = false;
    existing.adminRejectionReason = reason;
    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  public restoreArchivedProduct(id: string, actorId: string, actorRole: string): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }
    if (actorRole !== 'ADMIN' && existing.supplierId !== actorId) {
      const err = new Error('FORBIDDEN_IDOR_PRODUCT_OWNERSHIP');
      (err as any).statusCode = 403;
      throw err;
    }
    if (existing.status !== 'ARCHIVED') {
      const err = new Error('INVALID_PRODUCT_RESTORE_TRANSITION');
      (err as any).statusCode = 409;
      throw err;
    }
    existing.status = 'DRAFT';
    existing.isPublished = false;
    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  public reactivateSuspendedProduct(id: string): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }
    if (existing.status !== 'SUSPENDED') {
      const err = new Error('INVALID_PRODUCT_REACTIVATION_TRANSITION');
      (err as any).statusCode = 409;
      throw err;
    }
    existing.status = 'PUBLISHED';
    existing.isPublished = true;
    existing.publishedAt = new Date().toISOString();
    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  public syncExpiredProducts(nowMs = Date.now()): ProductItem[] {
    const expiredNow: ProductItem[] = [];
    for (const [id, prod] of this.products.entries()) {
      const st = prod.status || (prod.isPublished ? 'PUBLISHED' : 'DRAFT');
      if (st === 'PUBLISHED' && prod.expiresAt) {
        const exp = Date.parse(prod.expiresAt);
        if (Number.isFinite(exp) && exp <= nowMs) {
          prod.status = 'EXPIRED';
          prod.isPublished = false;
          prod.updatedAt = new Date(nowMs).toISOString();
          this.products.set(id, prod);
          expiredNow.push(structuredClone(prod));
        }
      }
    }
    return expiredNow;
  }

  public renewProduct(
    id: string,
    actorId: string,
    actorRole: string,
    newExpiresAt?: string
  ): ProductItem {
    const existing = this.products.get(id);
    if (!existing) {
      const err = new Error('PRODUCT_NOT_FOUND');
      (err as any).statusCode = 404;
      throw err;
    }
    if (actorRole !== 'ADMIN' && existing.supplierId !== actorId) {
      const err = new Error('FORBIDDEN_IDOR_PRODUCT_OWNERSHIP');
      (err as any).statusCode = 403;
      throw err;
    }
    const currentStatus = existing.status || (existing.isPublished ? 'PUBLISHED' : 'DRAFT');
    if (currentStatus !== 'EXPIRED') {
      const err = new Error('INVALID_PRODUCT_RENEWAL_TRANSITION');
      (err as any).statusCode = 409;
      throw err;
    }
    const resolvedExpiresAt =
      newExpiresAt || new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString();
    const parsedExp = Date.parse(resolvedExpiresAt);
    if (!Number.isFinite(parsedExp) || parsedExp <= Date.now()) {
      const err = new Error('INVALID_FUTURE_EXPIRATION_DATE');
      (err as any).statusCode = 400;
      throw err;
    }

    const issues = this.getProductSubmissionIssues(existing);
    existing.expiresAt = new Date(parsedExp).toISOString();
    if (actorRole === 'ADMIN' && issues.length === 0) {
      existing.status = 'PUBLISHED';
      existing.isPublished = true;
      existing.publishedAt = new Date().toISOString();
    } else {
      existing.status = issues.length > 0 ? 'INCOMPLETE' : 'PENDING_REVIEW';
      existing.isPublished = false;
    }
    existing.updatedAt = new Date().toISOString();
    this.products.set(id, existing);
    return structuredClone(existing);
  }

  // ==========================================================================
  // 4. MOTEUR DE RECHERCHE & FILTRES CLIENT / B2B
  // ==========================================================================

  private computeSearchRelevance(p: ProductItem, rawQuery: string): number {
    const q = normalizeSearchText(rawQuery);
    if (!q) return 0;

    const skuNorm = normalizeSearchText(p.sku);
    if (skuNorm === q) return 100;
    if (skuNorm.includes(q)) return 85;

    const names = [p.name.fr, p.name.en, p.name.ar].filter(Boolean) as string[];
    const descs = [
      p.shortDescription?.fr, p.shortDescription?.en, p.shortDescription?.ar,
      p.description.fr, p.description.en, p.description.ar,
    ].filter(Boolean) as string[];

    for (const n of names) {
      const normN = normalizeSearchText(n);
      if (normN.startsWith(q)) return 80;
      if (normN.includes(q)) return 65;
    }

    const secondaryFields = [
      ...descs,
      p.supplierName,
      p.brand || '',
      p.manufacturer || '',
      ...(p.tags || []),
      ...(p.specifications?.map((s) => `${s.key} ${s.value}`) || []),
      ...Object.values(p.attributes || {}).map((v) => (Array.isArray(v) ? v.join(' ') : String(v))),
    ];
    for (const field of secondaryFields) {
      if (normalizeSearchText(field).includes(q)) return 50;
    }

    const fuzzyTargets = [...names, p.sku, p.supplierName, ...(p.tags || [])];
    if (fuzzyTargets.some((target) => isFuzzyMatch(rawQuery, target))) {
      return 25;
    }
    return 0;
  }

  public searchProducts(
    criteria: CatalogFilterCriteria,
    userRole = 'CLIENT',
    userId?: string
  ): CatalogSearchResult {
    this.syncExpiredProducts();
    let list = Array.from(this.products.values());
    const now = Date.now();
    const statusOf = (product: ProductItem): ProductStatus =>
      product.status || (product.isPublished ? 'PUBLISHED' : 'DRAFT');
    const isPubliclyVisible = (product: ProductItem) =>
      statusOf(product) === 'PUBLISHED' &&
      product.isPublished !== false &&
      product.visibility !== 'PRIVATE' &&
      (!product.expiresAt || Date.parse(product.expiresAt) > now) &&
      (!product.categoryId || this.categories.get(product.categoryId)?.isActive === true) &&
      (!product.subcategoryId || this.categories.get(product.subcategoryId)?.isActive === true);

    if (userRole === 'ADMIN') {
      list = list.slice();
    } else if (userRole === 'FOURNISSEUR' && userId) {
      list = list.filter((product) =>
        product.supplierId === userId || isPubliclyVisible(product)
      );
    } else {
      list = list.filter(isPubliclyVisible);
    }

    if (criteria.productType) {
      list = list.filter((product) => (product.productType || 'PRODUCT') === criteria.productType);
    }
    if (criteria.visibility) {
      list = list.filter((product) => (product.visibility || 'PUBLIC') === criteria.visibility);
    }

    // 2. Recherche Textuelle + Tolérance aux fautes de frappe (Levenshtein) & Score de Pertinence
    const relevanceById = new Map<string, number>();
    if (criteria.search?.trim()) {
      const rawQuery = criteria.search.trim();
      list = list.filter((p) => {
        const score = this.computeSearchRelevance(p, rawQuery);
        if (score > 0) {
          relevanceById.set(p.id, score);
          return true;
        }
        return false;
      });
    }

    // 3. Filtre Catégorie & Sous-Catégorie
    if (criteria.categoryId) {
      const category = this.categories.get(criteria.categoryId);
      list = list.filter((p) =>
        p.categoryId === criteria.categoryId || Boolean(category && p.category === category.code)
      );
    }
    if (criteria.subcategoryId) {
      const subcategory = this.categories.get(criteria.subcategoryId);
      list = list.filter((p) =>
        p.subcategoryId === criteria.subcategoryId || Boolean(subcategory && p.subcategory === subcategory.code)
      );
    }

    // 4. Filtre Origine
    if (criteria.originCountry) {
      list = list.filter((p) => p.originCountry.toUpperCase() === criteria.originCountry!.toUpperCase());
    }

    // 5. Filtre Prix Min & Max
    if (criteria.minPrice) {
      const minD = new Decimal(criteria.minPrice);
      list = list.filter((p) => new Decimal(p.unitPrice).gte(minD));
    }
    if (criteria.maxPrice) {
      const maxD = new Decimal(criteria.maxPrice);
      list = list.filter((p) => new Decimal(p.unitPrice).lte(maxD));
    }

    // 6. Filtre Disponibilité en Stock
    if (criteria.inStockOnly) {
      list = list.filter((p) => p.stockAvailable > 0);
    }

    // 7. Filtre MOQ Max
    if (criteria.maxMoq !== undefined) {
      list = list.filter((p) => (p.minOrderQuantity || 1) <= criteria.maxMoq!);
    }

    // 8. Filtre Incoterm
    if (criteria.incoterm) {
      list = list.filter((p) => p.incoterm.toUpperCase() === criteria.incoterm!.toUpperCase());
    }

    // 9. Filtre Fournisseur spécifique
    if (criteria.supplierId) {
      list = list.filter((p) => p.supplierId === criteria.supplierId);
    }

    // 10. Filtre Statut spécifique
    if (criteria.status) {
      list = list.filter((p) => statusOf(p) === criteria.status);
    }
    if (criteria.createdFrom) {
      const from = Date.parse(criteria.createdFrom);
      if (Number.isFinite(from)) list = list.filter((p) => Date.parse(p.createdAt || '') >= from);
    }
    if (criteria.createdTo) {
      const to = Date.parse(criteria.createdTo);
      if (Number.isFinite(to)) list = list.filter((p) => Date.parse(p.createdAt || '') <= to);
    }
    if (criteria.updatedFrom) {
      const from = Date.parse(criteria.updatedFrom);
      if (Number.isFinite(from)) list = list.filter((p) => Date.parse(p.updatedAt || p.createdAt || '') >= from);
    }
    if (criteria.updatedTo) {
      const to = Date.parse(criteria.updatedTo);
      if (Number.isFinite(to)) list = list.filter((p) => Date.parse(p.updatedAt || p.createdAt || '') <= to);
    }
    if (criteria.attributes && Object.keys(criteria.attributes).length > 0) {
      list = list.filter((product) =>
        Object.entries(criteria.attributes || {}).every(([key, expected]) => {
          const value = product.attributes?.[key];
          return Array.isArray(value)
            ? value.some((entry) => entry.toLowerCase() === expected.toLowerCase())
            : String(value ?? '').toLowerCase() === expected.toLowerCase();
        })
      );
    }

    // Calcul des Facettes sur les résultats filtrés
    const categoriesCount: Record<string, number> = {};
    const countriesCount: Record<string, number> = {};
    const statusesCount: Record<string, number> = {};
    const productTypesCount: Record<string, number> = {};
    let minPriceVal = list.length > 0 ? list[0].unitPrice : '0.00';
    let maxPriceVal = list.length > 0 ? list[0].unitPrice : '0.00';

    for (const p of list) {
      categoriesCount[p.category] = (categoriesCount[p.category] || 0) + 1;
      countriesCount[p.originCountry] = (countriesCount[p.originCountry] || 0) + 1;
      const st = statusOf(p);
      statusesCount[st] = (statusesCount[st] || 0) + 1;
      const pt = p.productType || 'PRODUCT';
      productTypesCount[pt] = (productTypesCount[pt] || 0) + 1;
      if (new Decimal(p.unitPrice).lt(minPriceVal)) minPriceVal = p.unitPrice;
      if (new Decimal(p.unitPrice).gt(maxPriceVal)) maxPriceVal = p.unitPrice;
    }

    // 11. Tri
    switch (criteria.sortBy) {
      case 'RELEVANCE':
        list.sort((a, b) => {
          const scoreDiff = (relevanceById.get(b.id) || 0) - (relevanceById.get(a.id) || 0);
          if (scoreDiff !== 0) return scoreDiff;
          return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        });
        break;
      case 'PRICE_ASC':
        list.sort((a, b) => new Decimal(a.unitPrice).minus(b.unitPrice).toNumber());
        break;
      case 'PRICE_DESC':
        list.sort((a, b) => new Decimal(b.unitPrice).minus(a.unitPrice).toNumber());
        break;
      case 'AVAILABILITY_DESC':
        list.sort((a, b) => b.stockAvailable - a.stockAvailable);
        break;
      case 'NAME_ASC':
        list.sort((a, b) => (a.name.fr || '').localeCompare(b.name.fr || ''));
        break;
      case 'NEWEST':
      default:
        list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        break;
    }

    // 12. Pagination
    const total = list.length;
    const page = Math.max(1, criteria.page || 1);
    const limit = Math.max(1, criteria.limit || 20);
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paginated = list.slice(startIndex, startIndex + limit);

    return {
      products: paginated.map((p) => structuredClone(p)),
      total,
      page,
      totalPages,
      facets: {
        categoriesCount,
        countriesCount,
        statusesCount,
        productTypesCount,
        minPriceDetected: minPriceVal,
        maxPriceDetected: maxPriceVal,
      },
    };
  }

  // ==========================================================================
  // 5. COMPARATEUR B2B & FAVORIS (WISHLIST)
  // ==========================================================================

  public compareProducts(productIds: string[]): ProductComparisonMatrix {
    if (productIds.length > 4) {
      const err = new Error('COMPARATOR_MAX_4_PRODUCTS');
      (err as any).statusCode = 400;
      throw err;
    }

    const matchedProducts: ProductItem[] = [];
    for (const pid of productIds) {
      const p = this.products.get(pid);
      if (p) matchedProducts.push(structuredClone(p));
    }

    // Collecter les clés d'attributs communs et spécifiques
    const standardAttributes = [
      { key: 'unitPrice', label: 'Prix Unitaire' },
      { key: 'currency', label: 'Devise' },
      { key: 'minOrderQuantity', label: 'Quantité Minimale (MOQ)' },
      { key: 'unit', label: 'Unité de Vente' },
      { key: 'stockAvailable', label: 'Stock Disponible' },
      { key: 'incoterm', label: 'Incoterm' },
      { key: 'originCountry', label: 'Pays d’Origine' },
      { key: 'leadTimeDays', label: 'Délai d’Expédition (Jours)' },
      { key: 'supplierName', label: 'Fournisseur' },
    ];

    const attributes = standardAttributes.map((attr) => {
      const valuesByProductId: Record<string, string> = {};
      for (const p of matchedProducts) {
        valuesByProductId[p.id] = String((p as any)[attr.key] ?? '—');
      }
      return {
        key: attr.key,
        label: attr.label,
        valuesByProductId,
      };
    });

    return {
      products: matchedProducts,
      attributes,
    };
  }

  public toggleFavorite(userId: string, productId: string): { isFavorite: boolean; totalFavorites: number } {
    let favs = this.clientFavorites.get(userId);
    if (!favs) {
      favs = new Set();
      this.clientFavorites.set(userId, favs);
    }

    let isFav = false;
    if (favs.has(productId)) {
      favs.delete(productId);
      isFav = false;
    } else {
      favs.add(productId);
      isFav = true;
    }

    return { isFavorite: isFav, totalFavorites: favs.size };
  }

  public listFavorites(userId: string): ProductItem[] {
    const favs = this.clientFavorites.get(userId);
    if (!favs) return [];
    const list: ProductItem[] = [];
    for (const pid of favs) {
      const p = this.products.get(pid);
      if (p && p.isPublished) list.push(structuredClone(p));
    }
    return list;
  }

  // ==========================================================================
  // 6. IMPORTATION PAR LOT (BULK IMPORT CSV / JSON)
  // ==========================================================================

  public importProductsBulk(
    items: Partial<ProductItem>[],
    supplierId: string,
    supplierName: string
  ): BulkImportResult {
    const importedProducts: ProductItem[] = [];
    const errors: { row: number; sku?: string; error: string }[] = [];

    let rowIdx = 0;
    for (const item of items) {
      rowIdx++;
      try {
        if (!item.sku?.trim()) {
          errors.push({ row: rowIdx, error: 'SKU_OBLIGATOIRE' });
          continue;
        }

        if (
          !item.category ||
          !item.categoryId ||
          !this.categories.has(item.categoryId) ||
          !item.name?.fr?.trim() ||
          !item.name?.en?.trim() ||
          !item.name?.ar?.trim() ||
          !item.description?.fr?.trim() ||
          !item.description?.en?.trim() ||
          !item.description?.ar?.trim() ||
          item.unitPrice === undefined ||
          !item.currency ||
          !item.unit ||
          !item.originCountry ||
          !item.incoterm ||
          item.leadTimeDays === undefined ||
          item.stockAvailable === undefined
        ) {
          errors.push({ row: rowIdx, sku: item.sku, error: 'CHAMPS_CATALOGUE_OBLIGATOIRES_MANQUANTS' });
          continue;
        }
        const category = this.categories.get(item.categoryId);
        const subcategory = item.subcategoryId ? this.categories.get(item.subcategoryId) : undefined;
        if (
          !category?.isActive ||
          category.parentCategoryId ||
          item.category.toUpperCase() !== category.code.toUpperCase() ||
          (item.subcategoryId && (!subcategory?.isActive || subcategory.parentCategoryId !== category.id))
        ) {
          errors.push({ row: rowIdx, sku: item.sku, error: 'REFERENCE_CATEGORIE_INVALIDE' });
          continue;
        }

        const created = this.createProduct({
          sku: item.sku,
          supplierId: item.supplierId || supplierId,
          supplierName: item.supplierName || supplierName,
          category: item.category,
          categoryId: item.categoryId,
          subcategory: item.subcategory,
          subcategoryId: item.subcategoryId,
          name: item.name,
          description: item.description,
          unitPrice: String(item.unitPrice),
          currency: item.currency,
          unit: item.unit,
          stockAvailable: Number(item.stockAvailable ?? 0),
          minOrderQuantity: item.minOrderQuantity,
          originCountry: item.originCountry,
          incoterm: item.incoterm,
          leadTimeDays: item.leadTimeDays,
          productType: item.productType,
          shortDescription: item.shortDescription,
          brand: item.brand,
          manufacturer: item.manufacturer,
          tags: item.tags,
          attributes: item.attributes,
          specifications: item.specifications,
          variants: item.variants,
          priceTiers: item.priceTiers,
          technicalDocuments: item.technicalDocuments,
          visibility: item.visibility,
          expiresAt: item.expiresAt,
          originalLanguage: item.originalLanguage,
        });

        importedProducts.push(created);
      } catch (err: any) {
        errors.push({ row: rowIdx, sku: item.sku, error: err?.message || 'ERREUR_LIGNE_INVALIDE' });
      }
    }

    return {
      totalProcessed: items.length,
      successfulImports: importedProducts.length,
      failedImports: errors.length,
      importedProducts,
      errors,
    };
  }

  // ==========================================================================
  // 7. STATISTIQUES GLOBALES DU CATALOGUE (ADMIN)
  // ==========================================================================

  public getCatalogStatistics() {
    const all = Array.from(this.products.values());
    const totalReferences = all.length;
    const publishedCount = all.filter((p) => p.status === 'PUBLISHED').length;
    const pendingReviewCount = all.filter((p) => p.status === 'PENDING_REVIEW').length;
    const outOfStockCount = all.filter((p) => p.stockAvailable === 0).length;
    const reportedCount = all.filter((p) => p.isReported).length;

    let totalStockValueEur = new Decimal(0);
    const supplierRefCounts: Record<string, { name: string; count: number; stockValue: Decimal }> = {};

    for (const p of all) {
      const lineVal = new Decimal(p.unitPrice).times(p.stockAvailable);
      totalStockValueEur = totalStockValueEur.plus(lineVal);

      if (!supplierRefCounts[p.supplierId]) {
        supplierRefCounts[p.supplierId] = {
          name: p.supplierName,
          count: 0,
          stockValue: new Decimal(0),
        };
      }
      supplierRefCounts[p.supplierId].count++;
      supplierRefCounts[p.supplierId].stockValue = supplierRefCounts[p.supplierId].stockValue.plus(lineVal);
    }

    return {
      totalReferences,
      publishedCount,
      pendingReviewCount,
      outOfStockCount,
      reportedCount,
      totalStockValueEur: totalStockValueEur.toFixed(2),
      supplierStats: Object.entries(supplierRefCounts).map(([supId, data]) => ({
        supplierId: supId,
        supplierName: data.name,
        referencesCount: data.count,
        stockValueEur: data.stockValue.toFixed(2),
      })),
    };
  }
}

// Instance globale par défaut
export const defaultCatalogEngine = new CentralCatalogEngine();
