import type { MutableEntitlements } from "./entitlements";

/**
 * What you sell. A product is a price + the entitlements it grants.
 * Bundling "skin + ad-free forever" is just listing both entitlements.
 */
export interface Product {
  id: string;
  name: string;
  description: string;
  priceDisplay: string;     // display only; real price lives in Stripe
  stripePriceId?: string;   // fill in when payments go live
  grants: string[];
}

export const CATALOG: Product[] = [
  {
    id: "supporter_midnight",
    name: "Midnight Supporter Pack",
    description: "Midnight skin + no ads, forever.",
    priceDisplay: "$4.99",
    grants: ["skin:midnight", "ads:removed"],
  },
];

/**
 * Payment provider boundary. Today: a dev stub that grants instantly.
 * Later: StripeCheckout redirects to Stripe; your webhook writes the grants
 * to the database; the client re-syncs entitlements on return.
 * (Native app-store builds must use Apple/Google in-app purchase instead.)
 */
export interface PaymentProvider {
  purchase(product: Product): Promise<"completed" | "cancelled" | "pending">;
}

export class DevPaymentProvider implements PaymentProvider {
  constructor(private ent: MutableEntitlements) {}
  async purchase(product: Product) {
    this.ent.grant(product.grants);
    return "completed" as const;
  }
}
