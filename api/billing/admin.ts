import { route } from "../../billing/runtime.js";

// Vercel Node function: POST /api/billing/admin
export const POST = route((service, request) => service.handleAdmin(request));
