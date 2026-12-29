import ShopHeader from "$lib/components/shop/ShopHeader.svelte";
import type { LayoutLoad } from "./$types";

// Handed to the root layout, which draws it above <main> (#404). Passed as
// data, not imported there, so only the shop's pages download the cart.
export const load: LayoutLoad = ({ data }) => ({ ...data, shopHeader: ShopHeader });
