/**
 * Tests for the two-layer JSON repair pipeline (ARCHITECTURE.md §7 + §12.2).
 *
 * Covers the four canonical scenarios the mock framework is built to feed:
 *   1. Clean parse                — happy path, nothing fires.
 *   2. Layer A structural repair   — fences + trailing commas.
 *   3. Layer B (a) partial salvage — items[] absent, scalars parsed OK.
 *   4. Layer B (b) full-text salvage — catastrophic corruption (JSON.parse crashes).
 *
 * Plus the never-throws contract and coercion safety guarantees.
 */

import { describe, it, expect } from 'vitest';
import {
  parseAIResponse,
  createEmptyFormData,
  createEmptyInvoiceItem,
} from './parseAIResponse';
import { FIXTURES } from '@/test/chromeAIMock';

describe('parseAIResponse', () => {
  // -------------------------------------------------------------------------
  // Scenario 1 — clean parse
  // -------------------------------------------------------------------------
  describe('happy path — clean parse', () => {
    it('parses a well-formed JSON object with no repair', () => {
      const result = parseAIResponse(FIXTURES.cleanInvoice);

      expect(result.repaired).toBe(false);
      expect(result.layerBTrigger).toBe('none');
      expect(result.recoveredItemCount).toBe(0);
      expect(result.warnings).toHaveLength(0);

      expect(result.data.senderCompany).toBe('Acme GmbH');
      expect(result.data.senderVat).toBe('DE123456789');
      expect(result.data.iban).toBe('DE89370400440532013000');
      expect(result.data.invoiceNumber).toBe('INV-1');
      expect(result.data.currency).toBe('EUR');
      expect(result.data.totalGrossAmount).toBe(1191.2);
    });

    it('preserves every line item from a clean parse', () => {
      const result = parseAIResponse(FIXTURES.cleanInvoice);
      expect(result.data.items).toHaveLength(2);
      expect(result.data.items[0].description).toBe('Consultancy');
      expect(result.data.items[0].quantity).toBe(40);
      expect(result.data.items[0].unitPrice).toBe(25);
      expect(result.data.items[0].vatRate).toBe(19);
      expect(result.data.items[0].totalAmount).toBe(1190);
    });

    it('assigns a stable id to every recovered item', () => {
      const result = parseAIResponse(FIXTURES.cleanInvoice);
      for (const item of result.data.items) {
        expect(typeof item.id).toBe('string');
        expect(item.id.length).toBeGreaterThan(0);
      }
      const ids = result.data.items.map((i) => i.id);
      expect(new Set(ids).size).toBe(ids.length); // unique
    });
  });

  // -------------------------------------------------------------------------
  // Scenario 2 — Layer A structural repair
  // -------------------------------------------------------------------------
  describe('Layer A — structural repair', () => {
    it('strips ```json fences and trailing commas, sets repaired=true', () => {
      const result = parseAIResponse(FIXTURES.garbledFenced);

      expect(result.repaired).toBe(true);
      expect(result.layerBTrigger).toBe('none'); // Layer B did not fire
      expect(result.data.senderCompany).toBe('Acme');
      expect(result.data.items).toHaveLength(1);
      expect(result.data.items[0].description).toBe('X');
      expect(result.data.items[0].totalAmount).toBe(11.9);
    });

    it('extracts the first {...} brace span from surrounding chatter', () => {
      const raw =
        'Sure, here is the JSON you asked for:\n' +
        '{ "senderCompany": "Braced Co", "invoiceNumber": "B-1", "items": [] }\n' +
        'Let me know if you need anything else.';
      const result = parseAIResponse(raw);

      expect(result.repaired).toBe(true);
      expect(result.data.senderCompany).toBe('Braced Co');
      expect(result.data.invoiceNumber).toBe('B-1');
    });

    it('removes trailing commas inside nested arrays', () => {
      const raw =
        '{ "senderCompany": "X", "items": [' +
        '{ "description": "A", "quantity": 1, "unitPrice": 5, "vatRate": 19, "totalAmount": 5.95, },' +
        '{ "description": "B", "quantity": 2, "unitPrice": 3, "vatRate": 19, "totalAmount": 7.14, },' +
        '] }';
      const result = parseAIResponse(raw);
      expect(result.data.items).toHaveLength(2);
    });
  });

  // -------------------------------------------------------------------------
  // Scenario 3 — Layer B (a) partial salvage
  // -------------------------------------------------------------------------
  describe('Layer B (a) — partial salvage', () => {
    it('fires when items[] is missing but JSON parsed cleanly', () => {
      const result = parseAIResponse(FIXTURES.partialNoItems);

      expect(result.repaired).toBe(true);
      expect(result.layerBTrigger).toBe('partial');
      // Scalars survived Layer A.
      expect(result.data.senderCompany).toBe('Acme');
      expect(result.data.invoiceNumber).toBe('INV-2');
      // No items were embedded in the text, so the salvager recovers 0.
      expect(result.data.items).toHaveLength(0);
      expect(result.warnings.length).toBeGreaterThan(0);
    });

    it('salvages an item-shaped sibling object when items[] is absent', () => {
      // Layer A parses this cleanly (items key absent → partial trigger), but
      // the salvager scans the parsed body and recovers the item-shaped object
      // nested under "rawItem".
      const raw = JSON.stringify({
        senderCompany: 'Salvage Co',
        invoiceNumber: 'S-1',
        rawItem: {
          description: 'Saved',
          quantity: 2,
          unitPrice: 10,
          vatRate: 19,
          totalAmount: 23.8,
        },
      });

      const result = parseAIResponse(raw);
      expect(result.layerBTrigger).toBe('partial');
      expect(result.data.items).toHaveLength(1);
      expect(result.data.items[0].description).toBe('Saved');
      expect(result.data.items[0].totalAmount).toBe(23.8);
    });
  });

  // -------------------------------------------------------------------------
  // Scenario 4 — Layer B (b) full-text salvage (the catastrophic crash case)
  // -------------------------------------------------------------------------
  describe('Layer B (b) — catastrophic corruption, full-text salvage', () => {
    const result = parseAIResponse(FIXTURES.catastrophicCorrupt);

    it('marks repaired=true and trigger=full-text', () => {
      expect(result.repaired).toBe(true);
      expect(result.layerBTrigger).toBe('full-text');
    });

    it('still recovers scalar fields from the wreckage via regex', () => {
      expect(result.data.senderCompany).toBe('Acme');
      expect(result.data.invoiceNumber).toBe('INV-3');
    });

    it('recovers the embedded line item via the regex salvager', () => {
      expect(result.data.items).toHaveLength(1);
      const [item] = result.data.items;
      expect(item.description).toBe('Consultancy');
      expect(item.quantity).toBe(40);
      expect(item.unitPrice).toBe(25);
      expect(item.vatRate).toBe(19);
      expect(item.totalAmount).toBe(1190);
    });

    it('reports a non-zero recoveredItemCount and a warning', () => {
      expect(result.recoveredItemCount).toBe(1);
      expect(result.warnings.some((w) => /salvage/i.test(w))).toBe(true);
    });

    it('never throws even on totally unparseable garbage', () => {
      expect(() => parseAIResponse(')))not json at all%%%')).not.toThrow();
      const r = parseAIResponse(')))not json at all%%%');
      expect(r.repaired).toBe(true);
      expect(r.layerBTrigger).toBe('full-text');
      // Returns a complete empty shape, never partial.
      expect(r.data.senderCompany).toBe('');
      expect(r.data.items).toEqual([]);
    });

    it('handles empty string input without throwing', () => {
      const r = parseAIResponse(FIXTURES.empty);
      expect(r.repaired).toBe(true);
      expect(r.layerBTrigger).toBe('full-text');
      expect(r.data).toEqual(createEmptyFormData());
    });
  });

  // -------------------------------------------------------------------------
  // Coercion safety — ARCHITECTURE.md §7 "always returns a complete shape"
  // -------------------------------------------------------------------------
  describe('coercion safety', () => {
    it('coerces string numbers into numeric fields', () => {
      const raw = JSON.stringify({
        senderCompany: 'Num Co',
        totalGrossAmount: '1234.56',
        items: [
          {
            description: 'StrItem',
            quantity: '3',
            unitPrice: '10.50',
            vatRate: '19',
            totalAmount: '37.485',
          },
        ],
      });
      const result = parseAIResponse(raw);
      expect(result.data.totalGrossAmount).toBe(1234.56);
      expect(result.data.items[0].quantity).toBe(3);
      expect(result.data.items[0].unitPrice).toBe(10.5);
      expect(result.data.items[0].totalAmount).toBe(37.485);
    });

    it('falls back to defaults for non-numeric junk', () => {
      const raw = JSON.stringify({
        senderCompany: 'Junk Co',
        totalGrossAmount: 'abc',
        items: [
          {
            description: 'J',
            quantity: 'xyz',
            unitPrice: null,
            vatRate: {},
            totalAmount: [],
          },
        ],
      });
      const result = parseAIResponse(raw);
      expect(result.data.totalGrossAmount).toBe(0);
      expect(result.data.items[0].quantity).toBe(0);
      expect(result.data.items[0].unitPrice).toBe(0);
      expect(result.data.items[0].vatRate).toBe(0);
      expect(result.data.items[0].totalAmount).toBe(0);
    });

    it('normalizes currency to a 3-letter uppercase code, defaulting to EUR', () => {
      const r1 = parseAIResponse(JSON.stringify({ senderCompany: 'X', currency: 'eur' }));
      expect(r1.data.currency).toBe('EUR');

      const r2 = parseAIResponse(JSON.stringify({ senderCompany: 'X', currency: '' }));
      expect(r2.data.currency).toBe('EUR');
    });

    it('drops items that are not objects', () => {
      const raw = JSON.stringify({
        senderCompany: 'X',
        items: ['not-an-item', 42, null, { description: 'ok', totalAmount: 5 }],
      });
      const result = parseAIResponse(raw);
      // Only the one valid object survives; the partial-salvage path also runs
      // because the coerced array was pruned, but here it should still keep 1.
      expect(result.data.items.some((i) => i.description === 'ok')).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Factory helpers
  // -------------------------------------------------------------------------
  describe('factory helpers', () => {
    it('createEmptyFormData returns the canonical empty shape', () => {
      const empty = createEmptyFormData();
      expect(empty.items).toEqual([]);
      expect(empty.currency).toBe('EUR');
      expect(empty.totalGrossAmount).toBe(0);
      expect(empty.senderCompany).toBe('');
    });

    it('createEmptyInvoiceItem returns a VAT-19 item with a fresh id', () => {
      const item = createEmptyInvoiceItem();
      expect(item.vatRate).toBe(19);
      expect(item.quantity).toBe(1);
      expect(typeof item.id).toBe('string');
    });
  });
});
