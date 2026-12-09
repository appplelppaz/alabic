// Netlify 用（/api/search）
import { handleSearch } from "../../lib/handler.mjs";

export default (request) => handleSearch(request);

export const config = { path: "/api/search" };
