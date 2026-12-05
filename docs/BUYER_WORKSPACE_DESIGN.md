# Buyer workspace integration design

## Intent

Make the existing B2B buyer workspace a dependable place to discover suppliers,
request and negotiate quotes, place orders, follow payments and deliveries, and
communicate with partners. The current UI is already extensive, but several
commercial actions and dashboard values are local simulations rather than
server-backed data.

## Goals

- Use the existing authenticated API contracts for buyer-owned commercial data.
- Treat server responses as authoritative; surface loading, empty, and error
  states instead of fabricated success or demo values.
- Preserve backend ownership, organization, role, and payment-state checks.
- Connect buyer messaging, notifications, and support to their existing
  services where their contracts support the requested operation.
- Complete buyer navigation, including favorites and a compact mobile
  navigation, while preserving the current visual system and locales.

## Non-goals and constraints

- Do not add a parallel identity, permission, payment, document, or
  verification system, or introduce a database migration unless an existing
  contract proves insufficient.
- The current RFQ API accepts one supplier per request. Keep that behavior
  until the backend supports multi-recipient requests.
- A buyer may initiate payment, but must never confirm it or display it as
  successful without an authoritative server state.
- Do not add buyer-created Room Live meetings where the existing role policy
  permits only invited/authorized participation.
- Do not expand this task into a redesign of other workspaces.

## Approaches considered

1. **Integrate the existing workspace (chosen).** Replace local-only buyer
   operations with existing secured APIs and use server data for the affected
   screens. This minimizes UX churn and prioritizes data isolation and real
   commercial behavior.
2. **Rebuild the buyer workspace.** A new page architecture could simplify
   component boundaries, but would duplicate existing screens and increase
   regression risk before the API gaps are closed.
3. **Polish the existing UI without backend integration.** This is faster but
   would retain misleading payment, order, and RFQ success states, so it does
   not meet the requirements.

## Implementation direction

- Add a typed buyer API layer using the shared request helper and existing
  endpoints for orders, quotes, invoices, payments, notifications, messaging,
  and support.
- Load buyer data from authenticated endpoints and update visible state only
  after successful server mutations. Use the cart validation endpoint for
  price/tax totals; create orders through the order API; initiate payment
  through the payment API. Do not mark an invoice paid from the browser.
- Make RFQ creation require a real selected supplier and send the request to
  the quote API. Keep quote acceptance, negotiation, conversion, cancellation,
  and disputes on their matching server operations.
- Treat checkout as two recoverable server operations: create the order once
  with an idempotency key, then initiate payment for that order. Payment
  initiation creates a `PENDING` payment and may return a provider checkout
  URL, QR data, or transfer instructions; the buyer UI must not confirm it.
  If initiation fails after order creation, keep the unpaid order and allow a
  retry against that same order.
- Use quote API state transitions rather than local state. Conversion accepts
  `RESPONDED`, `NEGOTIATING`, or `ACCEPTED` quotes; the buyer action should
  record acceptance before conversion and surface conversion failures without
  losing the accepted quote.
- Rely on server session/organization ownership filtering for buyer records;
  do not infer an active organization from a client-supplied ID. This task does
  not introduce an organization switcher.
- Remove fabricated dashboard activity and account/company values. Derive
  metrics and recent activity from the buyer's accessible records.
- Reuse existing catalog favorites, messaging, support, company-management,
  and invoice components where their ownership and permissions fit the buyer.
- Fetch messaging, notifications, and support data when entering their views
  and refresh after mutations. The current frontend exposes no real-time
  subscription transport, so do not simulate live updates.
- Load buyer shipments, tracking events, and incidents through the existing
  logistics API; only show GPS traces and delivery proofs returned for
  shipments the current actor is allowed to access. Report incidents through
  the server rather than the local application context.
- Use the Room Live V2 dashboard for buyer meetings and invitations. Buyers can
  accept or decline their own invitations and join authorized meetings, but do
  not see seeded demo rooms or client-side meeting creation.
- Add buyer routes/navigation for missing functions only where the existing
  data contracts make them real. Make mobile navigation adapt to the existing
  client destinations and retain FR/EN/AR and RTL behavior.

## Verification

Add focused regression coverage for server-backed buyer mutations and
non-success payment states. Run the commercial, invoice/billing, messaging,
notification, support, i18n, and frontend build/type checks relevant to the
changed code. Report any unrelated baseline failures separately.

## Known follow-up

- Several inherited buyer sections still contain hard-coded French copy; the
  added translations cover the newly integrated views, but do not yet provide
  full FR/EN/AR parity across the entire buyer workspace.
- Verification here is build-, lint-, and API-suite-based; no browser-driven
  end-to-end session has been run.
- The repository-wide TypeScript check still reports existing diagnostics in
  other modules. The final check reported no diagnostics in the changed buyer
  workspace files.
