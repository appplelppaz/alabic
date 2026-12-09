// Vercel 用（/api/search）
import { handleSearch } from "../lib/handler.mjs";

export function GET(request) {
  return handleSearch(request);
}
