/**
 * Smoke test for parseAIResponse — exercises all three repair paths promised in
 * ARCHITECTURE.md §7: clean parse, Layer A structural repair, Layer B partial
 * salvage (mode a), and Layer B full-text salvage (mode b).
 *
 * Run with: npx tsx scripts/smoke-parse.ts
 */
import { parseAIResponse } from '../src/utils/parseAIResponse';

type Case = { name: string; raw: string; expectItems: number; expectRepaired: boolean };

const cases: Case[] = [
  {
    name: 'clean parse',
    raw: JSON.stringify({
      senderCompany: 'Acme GmbH',
      senderVat: 'DE123456789',
      iban: 'DE89370400440532013000',
      bic: 'COBADEFF',
      receiverCompany: 'Buyer Inc',
      receiverAddress: '1 Main St',
      receiverVat: '',
      invoiceNumber: 'INV-1',
      issueDate: '2026-06-30',
      dueDate: '2026-07-30',
      currency: 'EUR',
      totalGrossAmount: 1191.2,
      items: [
        { description: 'Consultancy', quantity: 40, unitPrice: 25, vatRate: 19, totalAmount: 1190 },
        { description: 'Hosting', quantity: 1, unitPrice: 1, vatRate: 19, totalAmount: 1.19 },
      ],
    }),
    expectItems: 2,
    expectRepaired: false,
  },
  {
    name: 'Layer A — fenced + trailing commas',
    raw:
      '```json\n' +
      '{ "senderCompany": "Acme", "items": [ { "description": "X", "quantity": 1, ' +
      '"unitPrice": 10, "vatRate": 19, "totalAmount": 11.9, } , ], }\n' +
      '```',
    expectItems: 1,
    expectRepaired: true,
  },
  {
    name: 'Layer B (a) — items missing, partial salvage',
    raw: JSON.stringify({
      senderCompany: 'Acme',
      invoiceNumber: 'INV-2',
      // items key absent
    }),
    expectItems: 0,
    expectRepaired: true,
  },
  {
    name: 'Layer B (b) — catastrophic corruption, full-text salvage',
    raw:
      'Here is your invoice data: { "senderCompany": "Acme", "invoiceNumber": "INV-3" } ' +
      'and the items are: { "description": "Consultancy", "quantity": 40, "unitPrice": 25, ' +
      '"vatRate": 19, "totalAmount": 1190 } and then the response broke because of ]]}}} garbage',
    expectItems: 1,
    expectRepaired: true,
  },
];

let pass = 0;
let fail = 0;
for (const c of cases) {
  const result = parseAIResponse(c.raw);
  const itemsOk = result.data.items.length === c.expectItems;
  const repairedOk = result.repaired === c.expectRepaired;
  const ok = itemsOk && repairedOk;
  if (ok) pass++;
  else fail++;
  // eslint-disable-next-line no-console
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${c.name}\n` +
      `       items: got ${result.data.items.length}, want ${c.expectItems}\n` +
      `       repaired: got ${result.repaired}, want ${c.expectRepaired}\n` +
      `       layerB: ${result.layerBTrigger} · warnings: ${result.warnings.length}`,
  );
}

// eslint-disable-next-line no-console
console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
