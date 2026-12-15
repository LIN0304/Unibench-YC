import { route } from "../../billing/runtime.js";

// Vercel Node function: POST /api/billing/portal
export const POST = route((service, request) => service.handlePortal(request));
