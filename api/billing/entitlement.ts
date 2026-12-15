import { route } from "../../billing/runtime.js";

// Vercel Node function: GET /api/billing/entitlement
export const GET = route((service, request) => service.handleEntitlement(request));
