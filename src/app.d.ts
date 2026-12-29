// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
declare global {
  namespace App {
    interface Locals {
      /** Set by a load that fails for now: the CDN must not keep the answer (#405). */
      uncached?: boolean;
      prismic: {
        client: PrismicClient;
        previewData: { ref: string } | null;
      };
    }
    interface PageState {
      /** The live payment page's review step (P1-139): shallow, so Stripe's fields stay mounted. */
      checkoutStep?: "review";
    }
  }
}

export {};
