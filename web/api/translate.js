// Vercel 用（/api/translate）
import { handleTranslate } from "../lib/handler.mjs";

export function GET(request) {
  return handleTranslate(request);
}
