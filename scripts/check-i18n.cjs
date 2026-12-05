#!/usr/bin/env node
// ============================================================================
// TRADELINK V6.2 — i18n Key Coverage Checker
// Verifies that all keys present in fr.json also exist in en.json and ar.json.
// Exit code 0 = all keys covered. Exit code 1 = missing keys found.
// Usage: node scripts/check-i18n.cjs
// ============================================================================

'use strict';

const fs = require('fs');
const path = require('path');

const localesDir = path.join(__dirname, '..', 'src', 'i18n', 'locales');

function flattenKeys(obj, prefix) {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys;
}

let fr, en, ar;
try {
  const readLocale = (locale) =>
    JSON.parse(fs.readFileSync(path.join(localesDir, `${locale}.json`), 'utf8').replace(/^\uFEFF/, ''));
  fr = readLocale('fr');
  en = readLocale('en');
  ar = readLocale('ar');
} catch (err) {
  console.error('❌ Failed to read locale files:', err.message);
  process.exit(1);
}

const frKeys = new Set(flattenKeys(fr, ''));
const enKeys = new Set(flattenKeys(en, ''));
const arKeys = new Set(flattenKeys(ar, ''));

let missingCount = 0;

console.log(`\nChecking ${frKeys.size} keys from fr.json...\n`);

for (const key of frKeys) {
  if (!enKeys.has(key)) {
    console.error(`[MISSING EN] ${key}`);
    missingCount++;
  }
  if (!arKeys.has(key)) {
    console.error(`[MISSING AR] ${key}`);
    missingCount++;
  }
}

// Warn about extra keys in EN or AR not in FR
for (const key of enKeys) {
  if (!frKeys.has(key)) {
    console.warn(`[EXTRA EN]   ${key}`);
  }
}
for (const key of arKeys) {
  if (!frKeys.has(key)) {
    console.warn(`[EXTRA AR]   ${key}`);
  }
}

if (missingCount > 0) {
  console.error(`\n❌ i18n check failed — ${missingCount} missing key(s) found.`);
  process.exit(1);
} else {
  console.log(`✅ i18n check passed — all ${frKeys.size} keys present in FR, EN, and AR.\n`);
  process.exit(0);
}
