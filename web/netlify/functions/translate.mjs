// Netlify 用（/api/translate）
import { handleTranslate } from "../../lib/handler.mjs";

export default (request) => handleTranslate(request);

export const config = { path: "/api/translate" };
