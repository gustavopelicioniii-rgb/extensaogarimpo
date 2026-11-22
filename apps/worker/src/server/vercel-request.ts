/** Retira parâmetros internos do rewrite antes de validar filtros públicos. */
export function restoreVercelRequest(request:Request):Request {
 const url=new URL(request.url),path=url.searchParams.get("__garimpo_path");
 if(!path)return request;
 // Caminhos fora de /api (MCP e OAuth) chegam com a barra inicial; os demais são /api/<caminho>.
 url.pathname=path==="/mcp"||/^\/(\.well-known|oauth)\/[\w./-]*$/.test(path)?path:"/api/"+path;
 url.searchParams.delete("__garimpo_path");
 // A Vercel acrescenta também o nome da captura :path* na query.
 url.searchParams.delete("path");
 return new Request(url,request);
}
