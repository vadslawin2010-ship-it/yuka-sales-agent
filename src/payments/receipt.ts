/**
 * Builds the 54-FZ receipt for YooKassa from the same numbers as the payment,
 * so receipt total always equals payment amount.
 * Demo business: sole proprietor on simplified tax ("доходы"), no VAT, service, full payment.
 */
export interface ReceiptItemInput {
  description: string;
  unitRub: number;
  quantity: number;
}

export const TAX_PROFILE = {
  tax_system_code: 2, // УСН «доходы»
  vat_code: 1, // без НДС
  payment_subject: "service",
  payment_mode: "full_payment",
} as const;

export function buildReceipt(email: string, items: ReceiptItemInput[]) {
  return {
    customer: { email },
    items: items.map((i) => ({
      description: i.description.slice(0, 128),
      amount: { value: rub(i.unitRub), currency: "RUB" },
      vat_code: TAX_PROFILE.vat_code,
      quantity: i.quantity,
      measure: "piece",
      payment_subject: TAX_PROFILE.payment_subject,
      payment_mode: TAX_PROFILE.payment_mode,
    })),
    internet: true,
    tax_system_code: TAX_PROFILE.tax_system_code,
  };
}

export function receiptTotal(items: ReceiptItemInput[]): number {
  return items.reduce((s, i) => s + i.unitRub * i.quantity, 0);
}

export const rub = (v: number) => v.toFixed(2);
