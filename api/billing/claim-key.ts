import { route } from "../../billing/runtime.js";

// Vercel Node function: POST /api/billing/claim-key
export const POST = route((service, request) => service.handleClaimKey(request));
