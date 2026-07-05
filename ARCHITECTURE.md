# ARCHITECTURE.md — Obsidian Ledger

> **A Production-Grade, Local-First Document OCR & Smart Invoice Parser**
> Built on Chrome's Built-in Prompt API (Gemini Nano Multimodal Vision).

| | |
| :--- | :--- |
| **Project** | Obsidian Ledger |
| **Role** | Lead Frontend Architect & Principal Engineer |
| **Date** | 2026-07-05 |
| **Phase** | Phase 1 — Architecture Blueprint (Pending Phase 2 go-ahead) |
| **Status** | Blueprint complete. Awaits sign-off before any code is written. |

---

## Executive Summary

Obsidian Ledger is a strictly local-first invoice ingestion tool. A user drops a scanned
invoice onto the workspace; the image is pre-processed, fed to the on-device Gemini Nano
multimodal model via the **Chrome Prompt API**, and the extracted data populates a
bespoke editorial form where every value carries an explicit **provenance** state —
AI-inferred, user-verified, calculated, or unverified. Zero inference traffic leaves the
browser. The visual language rejects the generic SaaS aesthetic in favour of an
**Editorial Minimalist × Neo-Brutalist** system: obsidian canvas, chalk text, Toxic Lime
accents, sharp corners, crisp borders.

This document is the binding contract for Phases 2–5. It locks the directory structure,
the service-layer signatures, the prompt strategy, the data schema, the JSON-repair
pipeline, the image pre-processing spec, the design tokens, the state machines, and the
resilience strategy.

> **Phase 1 boundary.** Per the execution workflow, this phase produces *only* this
> document. No `package.json`, no `src/`, no config files, no code. Build scaffolding
> begins in Phase 2 after approval.

---

## §1. Tech Stack & Exact Pins

| Layer | Choice | Pin / Note |
| :--- | :--- | :--- |
| UI framework | React | 19.x (Strict Mode) |
| Language | TypeScript | 5.x — `any` is **strictly forbidden** |
| Build tool | Vite | latest 5.x / 6.x |
| Styling | Tailwind CSS | **v4** — CSS-first, no `tailwind.config.js` |
| Prompt API typings | `@types/dom-chromium-ai` | latest (provides `LanguageModel`, `AISession`, etc.) |
| Icons | `lucide-react` | used **sparingly** — typographic labels, micro-text, and bespoke SVG preferred per the anti-icon directive |
| Testing | Vitest | Phase 5 |
| Runtime | Secure context required | `localhost` or `https://` — enforced at boot |
| Node | LTS | documented in README (Phase 2) |

**Local-first mandate.** Zero network calls for inference. No telemetry, no remote model
backends, no polyfill with cloud backends (Gemini/OpenAI/Firebase). The only permitted
fallback when the API is absent is a bespoke **"Chrome AI Environment Requirements"**
screen — not a remote inference shim.

---

## §2. Directory Structure

```
src/
├── assets/                 # Static assets (logo marks, sample invoice, bespoke SVGs)
├── components/
│   ├── layout/             # Shell, Workspace grid, Status rail
│   ├── document/           # Custom Canvas/Viewer, Upload zone, preprocessing metrics
│   └── form/               # Editorial structured fields, Provenance badges, Line-items grid
├── hooks/
│   ├── useChromeAI.ts      # Availability, session lifecycle, queueing, inference
│   └── useInvoiceStore.ts  # Form data + per-field provenance + line-item math
├── services/
│   └── chromeAI.service.ts # Isolated wrapper around the LanguageModel global
├── types/
│   └── invoice.types.ts    # Strict TS interfaces, provenance union, state enums
└── utils/
    ├── imageHelpers.ts     # Downscale + compress before inference (token guard)
    └── parseAIResponse.ts  # Two-layer JSON repair + schema salvage
```

Each folder has a single, strict responsibility. Components are pure presentation;
hooks orchestrate state; services isolate the API; types are rigid; utils are
deterministic and side-effect-free where possible.

---

## §3. Chrome Prompt API Surface — The Corrected Contract

> **Decision (logged in §14).** The original specification referenced the deprecated
> `window.ai` namespace and `capabilities().available` tri-state
> (`readily` / `after-download` / `no`). Every reference document in `/docs` is
> emphatic that **this surface is dead**. Obsidian Ledger bypasses it entirely and
> targets the modern API.

### 3.1 The modern surface

- The **top-level `LanguageModel` global** (NOT `window.ai`).
- **`LanguageModel.availability(options)`** returns the four-state enum:
  `'available'` · `'downloadable'` · `'downloading'` · `'unavailable'`.
- The legacy `capabilities()` and the `readily`/`after-download`/`no` tri-state are
  **not used**.

### 3.2 Bootstrap flow

1. Boot in a secure context (`window.isSecureContext`). If not secure, surface the
   requirements screen (same component as the missing-API case).
2. Probe `typeof LanguageModel !== 'undefined'`.
3. If present, call `await LanguageModel.availability({ expectedInputs: [{ type: 'image' }] })`.
4. Drive `aiStatus` from the result (see §11). `downloadable`/`downloading` engage the
   model-hydration UI with a deterministic progress bar fed by the `monitor` callback.

### 3.3 Multimodal session creation

```ts
const session = await LanguageModel.create({
  expectedInputs: [{ type: 'image' }],
  initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }],
  monitor(m) {
    m.addEventListener('downloadprogress', (e) => {
      // normalized fraction — see note
      const fraction = e.total > 0 ? e.loaded / e.total : e.loaded;
    });
  },
});
const response = await session.prompt([
  { type: 'text',  value: USER_PROMPT },
  { type: 'image', value: imageBitmap }, // ImageBitmap, NOT a Blob — see §4.2
]);
session.destroy(); // always, in finally
```

### 3.4 Prompt-shape validation rules (enforced by the service layer)

Drawn from the authoritative rules in `/docs`:

1. `system` messages are valid **only** in `initialPrompts` and must precede any
   non-system message. A `system` role in `prompt()`/`append()`/`measureContextUsage()`
   throws `NotSupportedError`.
2. `prefix: true` is valid only on the final `assistant` message.
3. `assistant` messages must be text-only.
4. Message arrays must be non-empty.
5. **Image content must use `ImageBitmapSource` or `BufferSource`** — never a raw `Blob`.
6. Adjacent text content items are canonicalised together.

---

## §4. Service Layer — `chromeAI.service.ts` Contract

Isolates every `LanguageModel` interaction behind a typed, logged boundary. No `any`.
The presentation layer never touches the global directly.

### 4.1 Public signatures

```ts
/** Returns the LanguageModel global if present, else undefined. */
function getLanguageModelAPI(): typeof LanguageModel | undefined;

/** Probes availability for a multimodal (image) session. */
async function checkAvailability(): Promise<AvailabilityState>;

/**
 * Creates a multimodal invoice-parsing session with the system prompt bound and
 * a download-progress monitor wired.
 */
async function createInvoiceSession(opts: {
  onDownloadProgress?: (fraction: number) => void;
}): Promise<SessionHandle>;

/**
 * Runs inference.
 *
 * NOTE — type contract (Correction #1): the preprocessed payload arrives as a Blob
 * from utils/imageHelpers. A Blob is NOT a valid LanguageModel image input. This
 * function MUST first transform the Blob into an ImageBitmap via the native
 * createImageBitmap(blob) wrapper, then pass the ImageBitmap into the prompt payload.
 *
 * @param preprocessed  output of utils/imageHelpers.preprocessForInference (a Blob)
 * @param onProgress    optional download-progress callback (forwarded to monitor)
 */
async function extractInvoice(
  preprocessed: PreprocessedImage,
  onProgress?: (fraction: number) => void,
): Promise<RawAIResponse>;
```

### 4.2 Blob → ImageBitmap transformation (Correction #1)

```ts
// inside extractInvoice, before prompt():
const bitmap: ImageBitmap = await createImageBitmap(preprocessed.blob);
// ... bitmap is what enters the { type: 'image', value: bitmap } content item
// bitmap.close() after the prompt resolves/rejects, to free GPU memory.
```

`createImageBitmap` is the native, zero-dependency bridge from the Canvas-reencoded
`Blob` (produced by `imageHelpers`) to the `ImageBitmapSource` the Prompt API demands.
The `ImageBitmap` is explicitly `close()`d in the `finally` block to prevent GPU/heap
leaks across repeated scans.

### 4.3 Error model (typed, thrown by the service)

| Error | When |
| :--- | :--- |
| `ModelUnavailableError` | `LanguageModel` global absent, or `availability()==='unavailable'` |
| `DownloadAbortedError` | model download failed or was purged mid-session |
| `MalformedResponseError` | response could not be salvaged by either repair layer |
| `QuotaExceededError` | `contextWindow` exceeded — surfaced as a hint to re-preprocess smaller |
| `InsecureContextError` | not running on `localhost`/`https` |

Every error carries a structured `{ code, message, recoverable }` payload for the UI.

### 4.4 Logging

All `LanguageModel` calls emit structured `console` logs (timing, availability state,
response byte length, repair-layer outcome). Gated behind a `DEBUG_AI` flag.

---

## §5. Image Pre-processing — `utils/imageHelpers.ts` (Token-Exhaustion Guard)

> **Amendment #1.** Raw 4K scans will exhaust Gemini Nano's context window and throw
> `QuotaExceededError`. Every image is pre-processed *before* it reaches the service
> layer.

### 5.1 Signature

```ts
async function preprocessForInference(file: File): Promise<PreprocessedImage>;
```

### 5.2 Algorithm

1. Validate `file.type.startsWith('image/')`.
2. Decode into a bitmap via `createImageBitmap(file)` (source).
3. Compute the scale factor so **`max(width, height) ≤ 1024`**, preserving aspect
   ratio. Images already within the box pass through unscaled.
4. Draw onto an **`OffscreenCanvas`** (with `HTMLCanvasElement` fallback for browsers
   lacking OffscreenCanvas).
5. Re-encode to **WebP** (quality ~0.85) via `canvas.toBlob('image/webp', 0.85)`,
   with **JPEG** fallback if WebP encode yields nothing.
6. Return `{ blob, width, height, originalSize, compressedSize, format }`.

### 5.3 Surfaced metrics

UI micro-indicator under the viewer:
`IMG 4032×3024 → 1024×768 · 4.2MB→180KB · WEBP`

Pre-processing runs **before** enqueueing to the AI pipeline, so even a queued payload
is already small.

---

## §6. Prompt Engineering Strategy

### 6.1 System prompt (deliberately short)

```
You are an expert invoice parser. Extract all data from scanned images into
structured JSON. Reply with ONLY valid JSON, nothing else.
```

### 6.2 Multimodal user prompt — exact JSON-key contract

```
Given this scanned invoice image, extract data into JSON.

Return a JSON object with exactly these keys:
- "senderCompany": company that SENT/issued the invoice
- "senderVat": sender VAT/tax ID (if any)
- "iban": bank IBAN (if any)
- "bic": bank BIC/SWIFT (if any)
- "receiverCompany": company/person BILLED TO
- "receiverAddress": billing address
- "receiverVat": receiver VAT ID (if any)
- "invoiceNumber": invoice number
- "issueDate": issue date
- "dueDate": due/payment date
- "currency": ISO 4217 currency code (e.g. "EUR")
- "totalGrossAmount": grand total as a number
- "items": array of objects, one for EACH AND EVERY line item found on the invoice.
  Each object MUST have exactly:
  {"description" (string), "quantity" (number), "unitPrice" (number),
   "vatRate" (number), "totalAmount" (number)}

CRITICAL: You MUST extract ALL items listed on the invoice. Do not skip any line
items. Do not hallucinate.

Use "" for missing string fields, 0 for missing numbers. JSON only, no text.
```

### 6.3 Structured-output upgrade over the reference app

The reference `local-ai-smart-invoice` relies on natural-language formatting alone.
Obsidian Ledger additionally passes a **JSON Schema via `responseConstraint`** with
`omitResponseConstraintInput: true` (avoids re-sending the schema in context each turn).
This is a known gap in the sample app, corrected here.

### 6.4 Anti-hallucination constraints (from `/docs`)

- **Never** ask the model for character offsets (`startIndex`/`endIndex`) — it
  hallucinates them; compute indexes out of band if ever needed.
- Do not enforce output length in tokens via the prompt.
- Treat every LLM output as untrusted; it passes through the two-layer repair pipeline
  (§7) before touching the store.

---

## §7. JSON-Repair Pipeline — `utils/parseAIResponse.ts` (Two-Layer, Two-Trigger)

> **Amendment #5 + Constraint #2.** Local Gemini Nano frequently struggles with nested
> `items[]` arrays under hardware stress, even with `responseConstraint`. A secondary
> regex salvager rescues partial output. **Crucially, the regex salvager is not gated
> only on a successful-but-incomplete parse — it also runs as a total failback when
> Layer A's `JSON.parse` crashes outright from catastrophic LLM string corruption.**

```ts
function parseAIResponse(raw: string): ParsedAIResponse;
// returns { data, repaired, recoveredItemCount, warnings, layerBTrigger }
// NEVER throws — degrades gracefully.
```

### Layer A — structural repair

1. `raw.trim()`
2. Strip ```` ```json ```` fences: `match(/```(?:json)?\s*([\s\S]*?)```/)`.
3. If the result does not start with `{`, extract the first `{…}` brace span:
   `match(/\{[\s\S]*\}/)`.
4. Strip trailing commas: `replace(/,\s*([}\]])/g, '$1')`.
5. `JSON.parse`.
   - **On success** → inspect `items`; if missing / not an array / empty,
     invoke **Layer B in trigger mode (a) — post-parse partial salvage**.
   - **On failure (catastrophic corruption)** → invoke **Layer B in trigger mode (b) —
     post-crash full-text salvage**, scanning the *raw unparsed* text string directly.

### Layer B — regex salvager (two trigger modes)

Trigger mode **(a) — post-parse partial salvage:**
The top-level object parsed fine, but `items` is absent or malformed. Run the regex
engine over the serialized object (or the original raw) to recover item-shaped content.

Trigger mode **(b) — post-crash full-text salvage:**
`JSON.parse` threw. Run the *same* regex engine directly over the raw unparsed text
string — no assumptions about JSON structure. Recover whatever item-shaped objects can
be found, and recover any scalar top-level fields (sender, receiver, invoice meta) that
appear as `"key": "value"` pairs in the wreckage.

The regex engine itself:

1. Scan for repeated object patterns bearing the keys `description`, `quantity`,
   `unitPrice`, `vatRate`, `totalAmount`.
2. For each match, normalise into an `InvoiceItem` with safe defaults (`""` for missing
   strings, `0` for missing numbers).
3. Scalar fields recovered in mode (b) populate the matching `InvoiceFormData` keys
   with the same safe-default coercion.
4. If zero items are recovered, return `items: []` and push a `warnings[]` entry
   flagging partial failure (this drives `missing`/`unverified` UI states).

### Output contract

```ts
type ParsedAIResponse = {
  data: InvoiceFormData;          // always a complete shape, never partial
  repaired: boolean;              // true if Layer A or B touched the output
  recoveredItemCount: number;     // items salvaged by Layer B (0 if none needed)
  layerBTrigger: 'none' | 'partial' | 'full-text';  // which mode fired
  warnings: string[];             // human-readable, surfaced as micro-text
};
```

---

## §8. Data Schema & Provenance Taxonomy

### 8.1 Types (`types/invoice.types.ts`)

```ts
interface InvoiceItem {
  id: string;                 // crypto.randomUUID(), React key
  description: string;
  quantity: number | string;
  unitPrice: number | string;
  vatRate: number | string;
  totalAmount: number | string;
}

interface InvoiceFormData {
  // Sender
  senderCompany: string;
  senderVat: string;
  iban: string;
  bic: string;
  // Receiver
  receiverCompany: string;
  receiverAddress: string;
  receiverVat: string;
  // Invoice Meta (spec adds currency + totalGrossAmount beyond the reference app)
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  currency: string;           // ISO 4217, e.g. "EUR"
  totalGrossAmount: number | string;
  // Line items
  items: InvoiceItem[];
}
```

### 8.2 `FieldProvenance` — five-state taxonomy

> **Designed fresh.** The reference app has no per-field verification state; this
> taxonomy is original to Obsidian Ledger. **Amendment #2** added the `derived` state;
> **Correction #2** makes `derived` overridable; **Constraint #1** specifies the
> downstream dependency-chain semantics.

```ts
type FieldProvenance =
  | 'ai'        // value came from the model           → "● AI·INFERRED"
  | 'user'      // user confirmed/typed/overrode       → clean chalk, no badge
  | 'derived'   // auto-calculated total               → chalk text + lime underline + "≡ CALC"
  | 'missing'   // required field, model returned none → "○ UNVERIFIED" (warning)
  | 'none';     // untouched / not applicable
```

#### 8.2.1 Derived-field override & dependency-chain semantics (Correction #2 + Constraint #1)

`derived` fields (subtotal, VAT-total, grand-total, per-line `totalAmount`) are
auto-computed by default. **However**, physical supplier invoices frequently contain
rounding or arithmetic discrepancies that the user must reconcile against the legal
document. Therefore:

- A `derived` field **is manually editable**.
- When the user edits a `derived` field, its provenance transitions `derived → user`
  ("Verified"), and the **automatic recalculation link for that specific field is
  severed for the session**. The field no longer tracks its inputs.
- A small "↺ revert to calculated" affordance restores the `derived` link on demand.

**Calculated dependency chain — the domino effect (Constraint #1):**
The derived fields form a strict mathematical chain. The canonical order is:

```
per-line totalAmount = quantity × unitPrice × (1 + vatRate/100)
subtotal             = Σ (quantity × unitPrice)            [net of VAT]
vatTotal             = Σ (quantity × unitPrice × vatRate/100)
grandTotal           = subtotal + vatTotal
```

The store maintains an **effective value** per derived field, defined as:

> `effective(field) = lastUserOverride(field) ?? computed(field)`

**Downstream formulas consume effective values upstream, not raw computed values.**
Concretely:

- If the user overrides `subtotal` (e.g. to match a supplier's printed net), then
  `grandTotal` recomputes as `effective(subtotal) + effective(vatTotal)` — i.e. it uses
  the user's overridden subtotal, **not** the programmatically generated Σ.
- If the user overrides `vatTotal`, the same rule applies: `grandTotal` uses
  `effective(vatTotal)`.
- If the user overrides `grandTotal` itself, it simply freezes (it is terminal in the
  chain — nothing depends on it).
- Overriding a per-line `totalAmount` does **not** reshape `subtotal`/`vatTotal`
  (those roll up from `quantity × unitPrice`); it only freezes that line's display
  total. (A separate "↺ revert" restores the line's formula.)
- The "↺ revert to calculated" affordance on any overridden field clears its override,
  restoring programmatic propagation from that point downward.

This guarantees the on-screen totals always agree with whatever effective values the
user has reconciled, eliminating silent drift between displayed numbers and the chain.

### 8.3 Provenance application on scan

When a scan completes, every field populated by the model is set to `ai`; every
required field the model left empty is set to `missing`; computed totals start as
`derived`.

---

## §9. Design System — Editorial Minimalist × Neo-Brutalist

### 9.1 Aesthetic mandate

Reject the generic SaaS look. **No Inter/Geist, no gray/white bento grids, no
`rounded-xl` cards with soft shadows, no Lucide icon soup.** High typographic contrast,
high-contrast colour blocking, crisp solid borders, sharp corners.

### 9.2 Palette (hex, dark-first)

| Token | Hex | Use |
| :--- | :--- | :--- |
| obsidian | `#0A0A0B` | base canvas |
| surface | `#121214` | panels |
| raised | `#1A1A1E` | elevated inputs / viewer chrome |
| border | `#2A2A2F` | default 1px borders |
| border-strong | `#3A3A42` | emphasis 2px borders, section dividers |
| chalk | `#F5F5F2` | primary text |
| chalk-dim | `#A8A8A0` | labels, secondary text |
| chalk-muted | `#6B6B66` | placeholders, micro-text |
| **lime** | **`#C6FF00`** | **Toxic Lime — brand accent (sparingly)** |
| signal | `#FF3B30` | hard errors only (rare) |

**Lime discipline.** Lime is reserved for: primary actions, the `ai` provenance dot,
focus rings, active borders, and the `derived` underline. Everything else is chalk on
obsidian. Signal red appears only on hard errors.

### 9.3 Typography

| Face | Role | Notes |
| :--- | :--- | :--- |
| **Fraunces** (variable serif) | display headings, section titles, wordmark | 48–72px, dramatic editorial contrast |
| **IBM Plex Sans** (300–600) | body, forms, labels, buttons | 13–14px body |
| **IBM Plex Mono** (400/500) | **all numeric invoice data**, status codes, micro-text indicators | tabular figures for alignment |

### 9.4 Tailwind v4 CSS-first configuration (Amendment #3)

> **No `tailwind.config.js` is generated.** Tailwind v4 configures themes entirely
> inside the global CSS file. All tokens are injected via native `@theme` in
> `src/index.css`:

```css
@import "tailwindcss";

@theme {
  /* palette */
  --color-obsidian: #0A0A0B;
  --color-surface: #121214;
  --color-raised: #1A1A1E;
  --color-border: #2A2A2F;
  --color-border-strong: #3A3A42;
  --color-chalk: #F5F5F2;
  --color-chalk-dim: #A8A8A0;
  --color-chalk-muted: #6B6B66;
  --color-lime: #C6FF00;
  --color-signal: #FF3B30;

  /* typography */
  --font-display: "Fraunces", serif;
  --font-sans: "IBM Plex Sans", sans-serif;
  --font-mono: "IBM Plex Mono", monospace;

  /* geometry — sharp corners enforced globally */
  --radius-default: 0;
}
```

Fonts loaded via Google Fonts `@import` at the top of `index.css`
(Fraunces opsz/wght axes, IBM Plex Sans 300–600, IBM Plex Mono 400/500).

### 9.5 Geometry & component rules

- `rounded-none` everywhere — sharp corners mandated.
- Structural separation via **crisp solid borders** (`border-t`, `border-l`,
  high-contrast colours), **not** fuzzy `box-shadow`. A rare, deliberate hard offset
  shadow is permitted only when explicitly justified.
- Section headers: uppercase, tracked, mono micro-text (e.g. `S E N D E R`), underlined
  with `border-strong`.

### 9.6 Provenance visuals

| State | Treatment |
| :--- | :--- |
| `ai` | lime dot prefix, `● AI·INFERRED` micro-tag (mono) |
| `user` | clean chalk text, no badge |
| `derived` | chalk text + lime underline + `≡ CALC` micro-tag; editable; "↺ revert" affordance |
| `missing` | signal-red bordered field, `○ UNVERIFIED` micro-tag |
| `none` | neutral |

---

## §10. Workspace Layout

Fixed-height split screen (`h-screen w-full overflow-hidden`). Top status rail (AI
availability + OCR pipeline state + model-hydration progress). **Left pane:** drag-drop
zone → custom image viewer (zoom / rotate) + preprocessing metrics. **Right pane:** Data
Control Desk — grouped *Sender · Receiver · Invoice Meta · Line Items* with wide-spaced
mono-numeric table and per-field provenance.

### 10.1 ASCII layout mockup

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  OBSIDIAN LEDGER                              ● MODEL READY · CHROME 148+    │  ← Fraunces wordmark, mono status
├──────────────────────────────┬──────────────────────────────────────────────┤
│                              │  S E N D E R                                  │
│                              │  ───────────                                  │
│       ┌──────────────┐       │  Company   [Acme GmbH________]  ● AI·INFERRED │
│       │              │       │  VAT ID    [DE123456789______]  ● AI·INFERRED │
│       │   [ IMAGE    │       │  IBAN      [DE89 ...__________]  ● AI·INFERRED │
│       │    VIEWER ]  │       │  BIC       [COBADEFF__________]  ○ UNVERIFIED  │
│       │              │       ├──────────────────────────────────────────────┤
│       │              │       │  R E C E I V E R                              │
│       └──────────────┘       │  ──────────────                                │
│   ◤ ROTATE   ⊕ ⊖ ZOOM   ⟲   │  Company   [____________________] ○ UNVERIFIED │
│                              │  Address   [____________________] ● AI·INFERRED│
│   IMG 4032×3024 → 1024×768   │  VAT ID    [____________________] ○ UNVERIFIED │
│   4.2MB → 180KB · WEBP       ├──────────────────────────────────────────────┤
│                              │  I N V O I C E   M E T A                      │
│   ┌─ DRAG NEW DOCUMENT ─┐    │  ──────────────────────────                   │
│   └─────────────────────┘    │  Number [INV-2026-0042] Issue [2026-06-30]     │
│                              │  Due    [2026-07-30]    Currency [EUR ▾]       │
│                              │  Gross Total   €1,191.20      ≡ CALC  ──────── │  ← derived: chalk + lime underline
│                              ├──────────────────────────────────────────────┤
│                              │  L I N E   I T E M S                          │
│                              │  DESC        QTY  PRICE   VAT%   TOTAL         │  ← mono, wide-spaced
│                              │  Consultancy  40  €25.00  19%  €1,190.00       │
│                              │  Hosting       1  €1.00   19%  €1.19            │
│                              │  ─────────────────────────────────────────── │
│                              │  SUBTOTAL   €1,001.00   ≡ CALC                  │
│                              │  VAT TOTAL  €190.20     ≡ CALC                  │
│                              │  GRAND      €1,191.20   ≡ CALC  ━━━━━━━━━━━━━ │
└──────────────────────────────┴──────────────────────────────────────────────┘
```

---

## §11. State Management

### 11.1 `useChromeAI` state machine

```
aiStatus: 'checking' | 'unavailable' | 'available' | 'downloading'
        | 'queued_inference' | 'inferring' | 'error'
ocrStatus: 'idle' | 'preprocessing' | 'ocr' | 'ai' | 'success' | 'error'
```

#### 11.1.1 Inference queueing (Amendment #4)

If a user drops a document while `availability()==='downloading'`, the flow is:

1. `preprocessing` → run `imageHelpers.preprocessForInference(file)` immediately
   (so the buffered payload is already small).
2. Enter **`queued_inference`** with the preprocessed payload buffered.
3. UI shows `⏸ QUEUED · MODEL 64%…` (lime, mono) — distinct from active inference.
4. On `downloadprogress` completion (or an `availability()` polling flip to
   `available`), auto-dequeue → `inferring`.
5. A second drop while queued **replaces** the buffer (single-slot queue keeps the
   mental model simple; a FIFO may be revisited in Phase 4).
6. Cancel path: destroys the buffer and returns to `idle`.

#### 11.1.2 Queue memory-leak guard (Correction #3)

If the model download fails (`aiStatus → 'error'`) while a payload is buffered in
`queued_inference`:

- The buffered preprocessed image payload is **explicitly destroyed** (`null`ed out,
  and any held `ImageBitmap`/object-URL revoked).
- `ocrStatus` is **reset to `idle'`**.
- The user is surfaced the bespoke requirements/error screen.
- This prevents stale execution hooks, dangling bitmaps, and leaked object URLs across
  the download-failure boundary.

### 11.2 `useInvoiceStore`

- Form data + **per-field provenance** (a parallel map keyed by field path).
- Line-item math: per-line `totalAmount = qty × price × (1 + vatRate/100)` →
  `derived`; subtotal, VAT-total, grand-total → `derived`.
- Totals respect the override + dependency-chain semantics in §8.2.1 (an overridden
  field freezes; downstream formulas consume `effective()` values upstream;
  non-overridden totals recompute on input change).
- Success message auto-clears after 5000 ms; errors persist until the next action.

---

## §12. Resilience & Testing Strategy (Phase 5 Preview)

### 12.1 Error boundaries

React Error Boundaries wrap (a) the app shell and (b) the AI processing pipeline
independently, so a parsing failure never blanks the workspace.

### 12.2 Mock framework

A robust `LanguageModel` mocking suite (standard headless environments lack the global).
Wrappers inject deterministic fixtures covering:

- Clean parse (happy path).
- Garbled JSON (exercises Layer A).
- Catastrophic corruption (exercises Layer B trigger mode (b) — full-text salvage).
- Partial / nested-array failure (exercises Layer B trigger mode (a) — partial salvage).
- Download failure (exercises the queue memory-leak guard, Correction #3).
- Missing API (exercises the requirements screen).
- `QuotaExceededError` (exercises the pre-processing feedback loop).

### 12.3 Requirements screen

When `LanguageModel` is absent, `availability()==='unavailable'`, or the context is
insecure, the app shows a bespoke **"Chrome AI Environment Requirements"** screen —
styled in the same editorial system (not a generic 404), listing the Chrome 148+
requirement, the `chrome://flags` toggles, and the secure-context constraint.

---

## §13. Phased Roadmap

| Phase | Scope | Entry condition |
| :--- | :--- | :--- |
| **1** | This blueprint (`ARCHITECTURE.md`) | — (complete) |
| **2** | Types, `chromeAI.service.ts`, `imageHelpers.ts`, `parseAIResponse.ts` | Phase 1 approval |
| **3** | Bespoke UI workspace (shell, viewer, Data Control Desk, provenance badges) | Phase 2 review |
| **4** | Integration: `useChromeAI` + `useInvoiceStore` bound to UI; auto-fill + micro-interactions | Phase 3 review |
| **5** | Mock framework, error boundaries, requirements screen, hardening | Phase 4 review |

---

## §14. Decisions Log

Spec-vs-docs divergences resolved during Phase 1:

| # | Decision | Rationale |
| :--- | :--- | :--- |
| (a) | **Bypass `window.ai` / `capabilities()` → top-level `LanguageModel` + `availability()`** | Every doc in `/docs` declares the legacy surface dead. Flagged for explicit acknowledgment; user confirmed. |
| (b) | **Override the reference app's SaaS aesthetic with the editorial/brutalist system** | The anti-SaaS UX directive in the spec is explicit. Locked palette: obsidian + Toxic Lime `#C6FF00`; type: Fraunces + IBM Plex. |

Architect amendments integrated:

| # | Amendment | Section |
| :--- | :--- | :--- |
| 1 | Image pre-processing / token-exhaustion guard | §5, §2 |
| 2 | `derived` provenance state | §8.2 |
| 3 | Tailwind v4 CSS-first `@theme` (no `tailwind.config.js`) | §9.4 |
| 4 | `queued_inference` race handling | §11.1.1 |
| 5 | Two-layer JSON repair with regex failback for `items[]` | §7 |

Final-audit corrections integrated:

| # | Correction | Section |
| :--- | :--- | :--- |
| 1 | `extractInvoice` transforms preprocessed `Blob` → `ImageBitmap` via `createImageBitmap(blob)` before the prompt payload | §4.2 |
| 2 | `derived` fields are manually overridable; override transitions `derived → user` and severs the recalc link for the session | §8.2.1 |
| 3 | Queue memory-leak guard: on `aiStatus:'error'`, the buffered payload is `null`ed / revoked and `ocrStatus` reset to `idle` | §11.1.2 |

Operational constraints integrated (this round):

| # | Constraint | Section |
| :--- | :--- | :--- |
| 1 | **Calculated dependency chain (domino effect).** Downstream `derived` fields recompute from the user-overridden **effective value** upstream, not the original computed value. `effective(field) = lastUserOverride(field) ?? computed(field)`. | §8.2.1 |
| 2 | **Layer B as total failback.** The regex salvager runs not only on partial-`items` salvage (mode a) but also as a full-text salvage (mode b) when `JSON.parse` crashes outright from catastrophic corruption. | §7 |

---

**Phase 1 deliverable complete.** This document is the binding contract for the build.
Awaiting the Phase 2 command to begin scaffolding. No code, configs, or `src/` files
have been created.
