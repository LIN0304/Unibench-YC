import { route } from "../../billing/runtime.js";

// Vercel Node function: POST /api/billing/webhook
export const POST = route((service, request) => service.handleWebhook(request));
