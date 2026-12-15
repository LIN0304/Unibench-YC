import { route } from "../../billing/runtime.js";

// Vercel Node function: POST /api/billing/checkout
export const POST = route((service, request) => service.handleCheckout(request));
