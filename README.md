# Obsidian Ledger

> Simple invoice extractor using Chrome built-in AI

**Obsidian Ledger** is a strictly local-first invoice ingestion tool. Drop a
scanned invoice onto the workspace and the on-device **Gemini Nano** multimodal
model — exposed through Chrome's experimental `LanguageModel` Prompt API —
extracts sender, receiver, meta, and every line item into a structured,
fully editable form. **No inference traffic ever leaves your browser.** No API
keys. No third-party SaaS fees. No telemetry.

The interface rejects the generic SaaS aesthetic in favour of a rigid
**Neo-Brutalist / Editorial Minimalist** system: an obsidian canvas, chalk
text, a single sharp **Toxic Lime** (`#C6FF00`) accent, sharp corners, and
crisp solid borders — powered natively by **Tailwind CSS v4 `@theme`**.

<img width="1271" height="692" alt="front_pic" src="https://github.com/user-attachments/assets/c7a1b7ec-a845-45f1-b51b-8e4521b1c701" />

---

## Table of Contents

- [Core Features](#core-features)
- [Attribution](#attribution)
- [Requirements](#requirements)
- [Setup & Chrome Flags](#setup--chrome-flags)
- [Usage](#usage)
- [Testing](#testing)
- [License](#license)

---

## Core Features

- **100% Local Multimodal Inference.** Runs entirely on-device via Chrome's
  experimental top-level `LanguageModel` global with multimodal
  (`expectedInputs: [{ type: 'image' }]`) sessions. Zero network calls for
  inference, complete data privacy, no per-scan cost.
- **Resilient 2-Layer JSON Repair Pipeline.** LLMs hallucinate, especially
  nested arrays. **Layer A** performs structural fixes — strips ```` ```json ````
  fences, extracts the first `{ … }` brace span, removes trailing commas. If
  that fails, **Layer B** fires in two trigger modes: (a) *partial salvage*
  when `items[]` is missing within a parsed object, and (b) *full-text salvage*
  when `JSON.parse` crashes outright from catastrophic string corruption —
  scanning the raw unparsed text to recover invoice items and scalar fields.
- **Overridable Derived Mathematical Domino Chain.** Subtotal → VAT total →
  Grand total form a strict dependency chain. Each derived total is
  auto-computed but **manually overridable** — so you can reconcile a supplier's
  rounding error against the printed document. The store tracks an *effective
  value* (`override ?? computed`) per field; downstream formulas read the
  effective upstream value, so overriding Subtotal instantly flows through to
  Grand Total. A `↺ revert` action restores programmatic propagation.
- **Five-State Per-Field Provenance.** Every field carries an explicit state —
  `● AI·INFERRED` (lime), `≡ CALC` (derived, lime-underlined), `○ UNVERIFIED`
  (signal-red, missing required), or clean chalk for user-verified/untouched.
  On scan, AI-inferred fields flash Toxic Lime for 300 ms (`ease-out`) before
  settling — a deliberate "data just arrived" signal.
- **Rigid Neo-Brutalist Design System.** Obsidian `#0A0A0B` / chalk `#F5F5F2`
  / Toxic Lime `#C6FF00`, `rounded-none` everywhere, no soft shadows,
  separation via crisp solid borders. Typography pairs **Fraunces** (display
  serif), **IBM Plex Sans** (forms), and **IBM Plex Mono** (all numeric data,
  tabular figures). All tokens injected natively via Tailwind v4 `@theme` — no
  `tailwind.config.js`.
- **Interactive Drag-to-Pan Image Viewer.** A 60 fps canvas viewer with zoom
  (25–400%), rotation (90° steps), and **click-and-drag panning** when zoomed
  beyond 100%. The transform composes `translate(x,y) scale(z) rotate(r)` so
  pan, zoom, and rotation stack without fighting each other; panning disables
  the transform transition for raw 1:1 pointer fidelity.
- **Smart Input Focus & Keyboard Flow.** The line-items grid maintains natural
  Tab order across columns; adding a new line auto-focuses its Description
  input so the grid never leaps under your cursor.
- **Single-Click Clipboard JSON Export.** A `💾 EXPORT TO CLIPBOARD` affordance
  serializes the effective form data (including derived totals honoring the
  domino chain) to the system clipboard as JSON — the cleanest handoff to
  accounting systems or spreadsheets.
- **Robust Verification.** **60 / 60 automated tests pass** under Vitest with a
  Happy DOM headless environment, including a full `LanguageModel` mock
  framework (deterministic fixtures for clean parses, garbled JSON, partial
  array failures, catastrophic crashes, quota errors, and missing-API states).

---

## Attribution

Obsidian Ledger is **inspired by and heavily based on the official Google
Chrome Built-in AI examples** — in particular the 
[local-ai-smart-invoice](https://github.com/GoogleChromeLabs/web-ai-demos/tree/main/local-ai-smart-invoice) 
demo. The multimodal session pattern, the invoice schema, and the `LanguageModel` /
`responseConstraint` usage all derive from that reference work and the
[Chrome Prompt API documentation](https://developer.chrome.com/docs/ai/prompt-api).

---

## Requirements

- **Chrome 148+** (Prompt API web stable). Desktop only: Windows 10/11,
  macOS 13+, Linux, or Chromebook Plus.
- **Hardware:** ≥ 22 GB free storage; a GPU with > 4 GB VRAM, *or* a CPU with
  ≥ 16 GB RAM and ≥ 4 cores. Multimodal (image) input requires a GPU.
- **Node.js LTS** to build and develop.

---

## Setup & Chrome Flags

Enable the experimental flags so the Gemini Nano model hydrates on first use:

1. Open `chrome://flags/#optimization-guide-on-device-model` → **Enabled**.
2. Open `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` →
   **Enabled** (required for image input).
3. (If the model does not download automatically) Open
   `chrome://flags/#component-updater-use-alternative-component-data` →
   **Enabled**, then relaunch Chrome.
4. Verify the model is ready at
   [`chrome://on-device-internals`](chrome://on-device-internals/) — the Event
   Logs tab should show the Prompt API as available.

Then, from the project root:

```bash
npm install      # install dependencies
npm run dev      # start the Vite dev server (http://localhost:3000)
npm test         # run the 60-test Vitest suite (Happy DOM headless)
```

> **Note:** The Prompt API requires a **secure context**. `localhost` qualifies,
> so the dev server works out of the box. For any other host, serve over HTTPS.

---

## Usage

1. Launch the dev server and open the app in Chrome 148+.
2. Drag a scanned invoice image onto the left pane (or click to browse).
3. The image is pre-processed (downscaled to ≤ 1024 px, re-encoded WebP) and
   fed to the on-device model. Watch the status rail for model hydration
   progress if this is the first run.
4. Extracted data populates the right-hand **Data Control Desk** with
   per-field provenance badges. Edit any field; override a derived total to
   match the printed document; revert with `↺` when done.
5. Click **`💾 EXPORT TO CLIPBOARD`** to copy the effective JSON.

---

## Testing

The suite covers the service layer (error mapping, Blob→ImageBitmap bridging,
session teardown), the two-layer JSON repair pipeline (all trigger modes), the
invoice store (provenance transitions, domino-chain math, override/revert),
the drag-to-pan viewer, and the clipboard export affordance — all against a
deterministic `LanguageModel` + `navigator.clipboard` mock framework.

```bash
npm test         # run once
npm run test -- --watch   # watch mode
```

**Result: 60 / 60 passing.**

---

## License

Released under the **MIT License**.

```
MIT License

Copyright (c) 2026 Obsidian Ledger contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

# Obsidian Ledger

> Egyszerű számlakinyerő Chrome beépített AI használatával

Az **Obsidian Ledger** egy szigorúan helyi-first (local-first) számlafeldolgozó
eszköz. Dobj egy beolvasott számlát a munkaterületre, és a beépített
**Gemini Nano** multimodális modell — amelyet a Chrome kísérleti `LanguageModel`
Prompt API-ja ér el — kinyeri a küldőt, a címzettet, a metaadatokat és minden
tételsort egy strukturált, teljesen szerkeszthető űrlapba. **Egyetlen
következtetési adat sem hagyja el a böngésződet.** Nincs API-kulcs, nincs
harmadik féltől származó SaaS-díj, nincs telemetria.

A felület elutasítja az általános SaaS-esztétikát, és egy merev
**Neo-Brutalista / Szerkesztői Minimalista** rendszert használ: obszidián
vászon, kréta szöveg, egyetlen éles **Toxic Lime** (`#C6FF00`) akcentus, éles
sarkok és ropogos tömör szegélyek — mindezt natívan a **Tailwind CSS v4
`@theme`** hajtja.

---

## Tartalom

- [Főbb funkciók](#főbb-funkciók)
- [Köszönetnyilvánítás](#köszönetnyilvánítás)
- [Követelmények](#követelmények)
- [Beállítás és Chrome zászlók](#beállítás-és-chrome-zászlók)
- [Használat](#használat-1)
- [Tesztelés](#tesztelés-1)
- [Licensz](#licensz-1)

---

## Főbb funkciók

- **100%-ban helyi multimodális következtetés.** Teljes egészében a készüléken
  fut, a Chrome kísérleti top-level `LanguageModel` globálisán keresztül,
  multimodális (`expectedInputs: [{ type: 'image' }]`) munkamenetekkel. Nulla
  hálózati hívás a következtetéshez, teljes adatvédelem, nincs számlánkénti
  költség.
- **Rugalmassá tett 2-rétegű JSON-javító csővezeték.** Az LLM-ek
  hallucinálnak, különösen a beágyazott tömböknél. Az **A réteg** strukturált
  javításokat végez — eltávolítja a ```` ```json ```` kereteket, kinyeri az
  első `{ … }` kapcsoszárójeles szakaszt, eltávolítja a felesleges
  záróvesszőket. Ha ez elbukik, a **B réteg** két trigger-módban lép életbe:
  (a) *részleges mentés*, ha a `items[]` hiányzik egy feldolgozott
  objektumból, és (b) *teljes szöveges mentés*, ha a `JSON.parse` egyenesen
  elhalálozik egy katastrofális szövegsérülés miatt — a nyers feldolgozatlan
  szöveget pásztázva nyeri vissza a tételeket és a skalár mezőket.
- **Felülbírálható származtatott matematikai dominó-lánc.** Részösszeg → ÁFA
  összeg → Végösszeg szigorú függőségi láncot alkot. Minden származtatott
  összeg automatikusan számított, de **kézzel felülbírálható** — így
  egyeztetheted egy szállító kerekítési hibáját a nyomtatott dokumentummal. A
  store *effektív értéket* (`felülbírálás ?? számított`) tart számon mezőnként;
  a lefelé mutató képletek a fenti effektív értéket olvassák, így a
  Részösszeg felülbírálása azonnal áthúzódik a Végösszegre. A `↺ revert`
  művelet visszaállítja a programozott terjedést.
- **Ötállapotú mezőnkénti provenance (származás).** Minden mező explicit
  állapotot hordoz — `● AI·INFERRED` (lime), `≡ CALC` (származtatott,
  lime-aláhúzott), `○ UNVERIFIED` (szignál-piros, hiányzó kötelező), vagy tiszta
  kréta a felhasználó által megerősített/érintetlen mezőkhöz. Beolvasáskor az
  AI-tól érkező mezők 300 ms-ra Toxic Lime villanást kapnak (`ease-out`), mielőtt
  megnyugodnának — egy tudatos "az adat most érkezett" jelzés.
- **Merev Neo-Brutalista design-rendszer.** Obszidián `#0A0A0B` / kréta
  `#F5F5F2` / Toxic Lime `#C6FF00`, mindenhol `rounded-none`, nincsenek lágy
  árnyékok, a elválasztás ropogos tömör szegélyekkel történik. A tipográfia a
  **Fraunces** (display serif), az **IBM Plex Sans** (űrlapok) és az **IBM Plex
  Mono** (minden numerikus adat, tabuláros számjegyek) párosítása. Minden token
  natívan a Tailwind v4 `@theme`-en keresztül van befecskendezve — nincs
  `tailwind.config.js`.
- **Interaktív húzással-pásztázható képnézegető.** Egy 60 fps vásznos
  nézegető zoommal (25–400%), forgatással (90°-os lépések), és
  **kattintás-húzás pásztázással** 100% feletti zoomnál. A transzformáció
  `translate(x,y) scale(z) rotate(r)` összetételéből épül fel, így a pásztázás,
  a zoom és a forgatás egymástól függetlenül működik; a pásztázás a transzformációs
  átmenetet kikapcsolja a nyers 1:1 pontfidelitás érdekében.
- **Okos beviteli fókusz és billentyűzet-áramlás.** A tételrács természetes Tab
  sorrendet tart fenn az oszlopok között; egy új tétel hozzáadásakor a Description
  beviteli mező automatikusan fókuszba kerül, így a rács sosem ugrik a kurzod alá.
- **Egykattintásos vágólap JSON-export.** A `💾 EXPORT TO CLIPBOARD` művelet a
  hatékony űrlapadatokat (a dominó-láncot tiszteletben tartó származtatott
  összegekkel együtt) JSON-ként a vágólapra szerializálja — a legtisztább
  átadás a könyvelőrendszerek vagy táblázatok felé.
- **Robusztus ellenőrzés.** **60 / 60 automatizált teszt sikeres** Vitest alatt
  Happy DOM headless környezetben, beleértve egy teljes `LanguageModel` mock
  keretrendszert (determinisztikus fixtúrák tiszta feldolgozásokhoz, hibás
  JSON-hoz, részleges tömbszörési hibákhoz, katastrofális összeomlásokhoz,
  kvótahibákhoz és hiányzó-API állapotokhoz).

---

## Köszönetnyilvánítás

Az Obsidian Ledger **a hivatalos Google Chrome Beépített AI példák által
inspirált és azokra jelentős mértékben támaszkodik** — különösen a
[local-ai-smart-invoice](https://github.com/GoogleChromeLabs/web-ai-demos/tree/main/local-ai-smart-invoice)
demójára. A multimodális munkamenet-minta, a számla-séma és a `LanguageModel` /
`responseConstraint` használat mind ebből a referenciamunkából és a
[Chrome Prompt API dokumentációjából](https://developer.chrome.com/docs/ai/prompt-api)
származik.

---

## Követelmények

- **Chrome 148+** (Prompt API web-stabil). Csak asztali: Windows 10/11,
  macOS 13+, Linux vagy Chromebook Plus.
- **Hardver:** ≥ 22 GB szabad tárhely; > 4 GB VRAM-mal rendelkező GPU, *vagy*
  ≥ 16 GB RAM-mal és ≥ 4 maggal rendelkező CPU. A multimodális (kép) bemenet
  GPU-t igényel.
- **Node.js LTS** a építéshez és fejlesztéshez.

---

## Beállítás és Chrome zászlók

Engedélyezd a kísérleti zászlókat, hogy a Gemini Nano modell első használatkor
hidratálódjon:

1. Nyisd meg a `chrome://flags/#optimization-guide-on-device-model` címet →
   **Enabled**.
2. Nyisd meg a `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`
   címet → **Enabled** (szükséges a képbevitelhez).
3. (Ha a modell nem töltődik le automatikusan) Nyisd meg a
   `chrome://flags/#component-updater-use-alternative-component-data` címet →
   **Enabled**, majd indítsd újra a Chrome-ot.
4. Ellenőrizd, hogy a modell kész-e a
   [`chrome://on-device-internals`](chrome://on-device-internals/) címen — az
   Eseménynaplók fülnek a Prompt API-t elérhetőként kell mutatnia.

Ezután a projekt gyökérkönyvtárából:

```bash
npm install      # függőségek telepítése
npm run dev      # Vite fejlesztői szerver indítása (http://localhost:3000)
npm test         # a 60 tesztes Vitest csomag futtatása (Happy DOM headless)
```

> **Megjegyzés:** A Prompt API **biztonságos kontextust** igényel. A `localhost`
> megfelel, így a fejlesztői szerver alapból működik. Bármely más gazdagép
> esetén szolgálj ki HTTPS-en keresztül.

---

## Használat

1. Indítsd el a fejlesztői szervert, és nyisd meg az alkalmazást Chrome 148+-ban.
2. Húzz egy beolvasott számlaképet a bal ablaktáblára (vagy kattints a
   tallózáshoz).
3. A kép előfeldolgozásra kerül (≤ 1024 px-re kicsinyítve, WebP-ként
   újrakódolva), és a beépített modellhez kerül. Ha ez az első futás, figyeld a
   státuszsávot a modell-hidratálás előrehaladásáért.
4. A kinyert adatok feltöltik a jobb oldali **Data Control Desk**-et
   mezőnkénti provenance-jelölőkkel. Szerkessz bármely mezőt; írd felül egy
   származtatott összeget a nyomtatott dokumentumhoz; végezz a `↺` gombbal,
   ha kész vagy.
5. Kattints a **`💾 EXPORT TO CLIPBOARD`** gombra a hatékony JSON másolásához.

---

## Tesztelés

A csomag lefedi a szolgáltatási réteget (hibaleképezés, Blob→ImageBitmap
híd, munkamenet-lebontás), a 2-rétegű JSON-javító csővezetéket (minden
trigger-mód), az invoice-store-t (provenance-átmenetek, dominó-lánc matematika,
felülbírálás/visszaállítás), a húzással-pásztázható nézegetőt és a
vágólap-export műveletet — mindezt egy determinisztikus `LanguageModel` +
`navigator.clipboard` mock keretrendszerrel szemben.

```bash
npm test                 # egyszeri futtatás
npm run test -- --watch  # figyelő mód
```

**Eredmény: 60 / 60 sikeres.**

---

## Licensz

**MIT Licensz** alatt került kiadásra.

```
MIT License

Copyright (c) 2026 Obsidian Ledger contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
