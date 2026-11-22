import { cloudApp } from "./cloud";
import { restoreVercelRequest } from "./vercel-request";

let app: ReturnType<typeof cloudApp> | undefined;
export default {
  async fetch(request: Request) {
    request = restoreVercelRequest(request);
    try {
      app ??= cloudApp();
      return await (await app).fetch(request);
    } catch {
      return new Response("Garimpo indisponível. Confira a configuração do servidor.", { status: 503 });
    }
  },
};
