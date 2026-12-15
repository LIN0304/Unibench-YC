import { route } from "../../billing/runtime.js";

// Vercel Node function: POST /api/billing/rotate-key
export const POST = route((service, request) => service.handleRotateKey(request));
