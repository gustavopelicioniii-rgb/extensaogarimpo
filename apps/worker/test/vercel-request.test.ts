import {expect,it} from "vitest";
import {restoreVercelRequest} from "../src/server/vercel-request";
it("restaura caminho e preserva filtros sem expor a captura do rewrite aos schemas estritos",()=>{
 const request=restoreVercelRequest(new Request("https://example.com/api/garimpo?__garimpo_path=opportunities&path=opportunities&language=en&days=60"));
 const url=new URL(request.url);expect(url.pathname).toBe("/api/opportunities");expect([...url.searchParams]).toEqual([["language","en"],["days","60"]]);
});
it("preserva método, credenciais e corpo para escritas autenticadas",async()=>{
 const request=restoreVercelRequest(new Request("https://example.com/api/garimpo?__garimpo_path=library%2Fbrief&path=library%2Fbrief",{method:"POST",headers:{authorization:"Basic fake","content-type":"application/json"},body:JSON.stringify({collection:"Carros"})}));
 expect(new URL(request.url).pathname).toBe("/api/library/brief");expect(request.method).toBe("POST");expect(request.headers.get("authorization")).toBe("Basic fake");expect(await request.json()).toEqual({collection:"Carros"});
});
it("trata MCP e deixa requisições sem rewrite intactas",()=>{
 expect(new URL(restoreVercelRequest(new Request("https://example.com/api/garimpo?__garimpo_path=%2Fmcp")).url).pathname).toBe("/mcp");
 const original=new Request("http://localhost/api/research/videos?days=60");expect(restoreVercelRequest(original)).toBe(original);
});
it("encaminha descoberta e endpoints do OAuth sem prefixo /api",()=>{
 expect(new URL(restoreVercelRequest(new Request("https://example.com/api/garimpo?__garimpo_path=%2F.well-known%2Foauth-protected-resource%2Fmcp")).url).pathname).toBe("/.well-known/oauth-protected-resource/mcp");
 expect(new URL(restoreVercelRequest(new Request("https://example.com/api/garimpo?__garimpo_path=%2Foauth%2Ftoken")).url).pathname).toBe("/oauth/token");
 expect(new URL(restoreVercelRequest(new Request("https://example.com/api/garimpo?__garimpo_path=%2F..%2Fetc")).url).pathname).toBe("/api/etc");
});
