import { api, getToken } from "./api";
import { addLocalGuestItem } from "./local";

/** Add a local product to the cart: server cart when signed in, otherwise the browser guest cart. */
export async function addLocalToCart(o: { product: any; variant?: any; quantity?: number }) {
  const qty = o.quantity ?? 1;
  if (getToken()) {
    await api.post("/cart/items", { product_id: o.product.id, variant_id: o.variant?.id ?? null, quantity: qty });
  } else {
    addLocalGuestItem({ product: o.product, variant: o.variant, quantity: qty });
  }
  window.dispatchEvent(new CustomEvent("wasla-cart-changed"));
}
