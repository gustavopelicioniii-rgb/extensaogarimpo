# Criação: histórico de thumbs e contrato de render

> Referência histórica. O Garimpo não expõe mais as rotas da fila de renderização.

Este módulo registra referências e pedidos no banco existente. Não gera imagens, não chama
OpenAI/Claude, não contrata worker e não conecta um storage automaticamente. O estúdio local
continua separado. `cloudRender` permanece **false**, inclusive quando há variáveis configuradas:
esta implementação não verifica contratação, deployment, upload nem funcionamento de um worker.

## Integração no servidor hospedeiro

Export: `registerCreationRoutes(app, db, clock)` em `apps/worker/src/server/creation.ts`.
`clock` tem tipo `() => Date`. Aplicar a migration
`supabase/migrations/20261124000008_creation_history.sql` pelo fluxo de migrations do projeto.

As rotas estão registradas em `app.ts`, **depois da proteção do
painel e antes do fallback da SPA**. Este trabalho não altera esse arquivo, `production.ts`, UI
ou ferramentas MCP. As rotas são publicadas junto com a API do Garimpo. Não montar o módulo em
um servidor anônimo: a autorização do proprietário vem do middleware existente do Garimpo.

Os endpoints de worker exigem autenticação adicional. Com Basic do painel, enviar ambos:
`Authorization: Basic ...` e `X-Garimpo-Render-Token: ...`. Um host dedicado já protegido pode
usar `Authorization: Bearer ...` para o token de worker. Token MCP, CRON e senha do painel não
substituem `GARIMPO_RENDER_WORKER_TOKEN`. Não há bypass da autenticação global do host.

As três tabelas têm RLS habilitado sem políticas públicas. Usar a conexão backend já existente;
não dar acesso anônimo/service role ao navegador. A durabilidade depende do banco persistente
do host: Supabase/Postgres ou PGlite em disco persistente. PGlite em memória/arquivos efêmeros
não transforma um deployment serverless em fila durável.

## Configuração declarativa

Nenhuma credencial é devolvida em `/api/creation/status`. Configure no ambiente privado do host:

- `GARIMPO_RENDER_MODE`: `queue-only` por padrão, `disabled` para impedir novos pedidos ou
  `worker` para habilitar claim. Modo worker exige token válido e ao menos um prefixo de storage.
- `GARIMPO_RENDER_WORKER_TOKEN`: segredo separado com 32–256 caracteres `A-Z a-z 0-9 _ -`.
  Gerar localmente com `node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"`.
  Guardar em secret manager/ambiente, nunca no payload ou no chat. Rotacionar interrompe workers
  antigos; hashes de leases também são protegidos por esse token.
- `GARIMPO_RENDER_STORAGE_PUBLIC_PREFIXES`: prefixos HTTPS públicos, separados por vírgula,
  com caminho e `/` final. Para o Supabase já usado no projeto, pode apontar para um bucket
  **que você realmente criou e configurou como público**:
  `https://ikkkqbaqfufzqpifbdfq.supabase.co/storage/v1/object/public/garimpo-media/`.
  Essa configuração não cria o bucket. O nome acima é uma convenção sugerida, não um recurso
  existente confirmado. Também aceita outro storage/CDN público sob seu controle.
- `GARIMPO_RENDER_MAX_COST_USD`: teto **por job**, padrão `0`, máximo `1000`, até seis casas
  decimais. Não é saldo do provedor nem orçamento diário. Não configurar valor positivo sem
  um adaptador que faça preflight financeiro e controle de custo antes da execução.
- `GARIMPO_RENDER_LEASE_SECONDS`: 30–600, padrão 120.
- `GARIMPO_RENDER_JOB_TIMEOUT_SECONDS`: 60–86400, padrão 3600 por tentativa.
- `GARIMPO_RENDER_MAX_ATTEMPTS`: 1–5, padrão 3 para jobs gratuitos. Jobs com `maxCostUsd > 0`
  sempre têm uma única tentativa; lease perdido termina como `lease_expired_cost_unknown`.

Variáveis inválidas fazem enqueue/claim falhar fechado. Status mostra nomes das variáveis
inválidas, sem valores. Alterar modo para `disabled` impede enqueue/claim; um worker ainda pode
concluir/renovar um lease vigente para não abandonar a execução em andamento.

## Status e histórico de thumbs

`GET /api/creation/status` retorna `capabilities`, `configuration`, `limits`, `persistence` e
`missingDependencies`. Recursos reais: `thumbnailHistory`, `renderQueue`, `workerContract`.
`providerExecution` e `cloudRender` são false. `workerDeploymentVerified` e
`storageUploadVerified` também são false; não usar presença de variáveis como selo de conexão.

`POST /api/thumbnail-versions` salva uma referência existente, retorna 201:

```json
{
  "projectId": 42,
  "videoId": "example1234",
  "variant": "A",
  "url": "https://i.ytimg.com/vi/example1234/hqdefault.jpg",
  "brief": "Composição com o carro em primeiro plano",
  "prompt": "Luz de fim de tarde e espaço para título",
  "provider": "manual",
  "model": "reference",
  "status": "ready"
}
```

O projeto 42 é exemplo de contrato: selecionar um ID real da base. Pelo menos `projectId` ou
`videoId` é obrigatório. Projeto deve existir; vídeo deve existir em `videos` ou nos favoritos.
`brief` ou `prompt` é obrigatório. `parentId` opcional é UUID de versão do mesmo contexto exato
(mesmo projeto e vídeo). Versões são imutáveis; para outra composição criar um filho com novo
`variant`. Status aceitos: `draft`, `ready`, `failed`, `archived`. Provider/model são metadados
de origem, não autorização para executar esse provedor. A resposta sempre traz `generated:false`.

URLs aceitas: thumbs conhecidas de `i.ytimg.com`, avatares `yt3.ggpht.com`/
`yt3.googleusercontent.com` e prefixos de storage aprovados. Não há base64, upload binário,
URLs assinadas, credenciais em URL, query string, fragmento, IP, host local ou caminhos escapando
do prefixo. Outros CDNs exigem importar a imagem para seu storage aprovado. Nenhum fetch é feito
pelo módulo. Para prefixos personalizados o administrador deve garantir DNS público, acesso
público, tipo de conteúdo e ausência de redirects; validá-los também no adaptador de download.

`GET /api/thumbnail-versions?projectId=42&videoId=example1234&limit=50` lista versões persistidas,
mais recentes primeiro (limite 1–100). Filtros são opcionais e combinados.

`DELETE /api/thumbnail-versions/:id` remove **apenas o registro**, sem apagar objeto remoto.
Retorna 409 se uma versão filha ou qualquer job ainda o referencia. Remover filhos e jobs
explicitamente antes do pai. FKs protegem também contra exclusão concorrente ao enqueue.
O banco impede excluir projeto que ainda tenha histórico/jobs: limpar as referências primeiro.

## Enqueue e consulta de render

`POST /api/render-jobs` retorna 202 com `job`, `replayed:false`, `executionAvailable:false`.
Esse último campo indica que o servidor não garante executor remoto disponível.

```json
{
  "projectId": 42,
  "refs": [
    { "kind": "thumbnail-version", "id": "01938fb7-3c5f-4c0e-927c-d393ed35a184" },
    { "kind": "scene-media", "id": "scene-1" }
  ],
  "budget": { "currency": "USD", "maxCostUsd": 0, "estimatedCostUsd": 0 },
  "idempotencyKey": "pedido-local-20261118-001"
}
```

IDs são exemplos; usar versões/cenas reais do projeto. `refs` aceita até 200 IDs únicos ou lista
vazia (por exemplo, composição somente de cartelas). Uma versão deve estar `ready` e pertencer
ao projeto. `scene-media` resolve exclusivamente `media.downloadUrl` da cena existente, já no
storage público aprovado. Uploads locais não viram referências remotas automaticamente.
Importar/subir a mídia e atualizar o projeto faz parte do adaptador futuro, não deste módulo.

O `payload` persistido contém **apenas `{projectId, refs}`**. Orçamento, revisão, estado e chaves
de idempotência ficam em campos separados do job. Não aceita comandos, nomes de módulos,
chaves, URLs avulsas ou objetos de configurações arbitrários. A revisão do projeto é fixada no
enqueue. Se título/roteiro/settings/cenas mudarem, criar novo job; não renderizar revisão obsoleta.

Budget é obrigatório, USD e até seis casas decimais: `0 <= estimatedCostUsd <= maxCostUsd <= teto`.
O banco armazena custos em micros de USD, sem somas imprecisas de centavos. Esse teto é contrato
de admissão e validação de custo declarado, **não** trava na cobrança de um fornecedor externo.
Nenhum fornecedor é acionado pelo servidor. O adaptador deve recusar execução antes de exceder
o teto e incluir todos os custos declarados (render, upload etc.). Cobrança real exige conciliação
com o provedor, fora desta fase.

A chave de idempotência tem 16–100 caracteres alfanuméricos/`_`/`-`. Repetir o mesmo pedido
devolve 200 com o mesmo job; reaproveitar a chave com conteúdo diferente devolve 409. Pedidos
simultâneos usam unicidade no banco, sem depender de memória da função serverless.

- `GET /api/render-jobs?projectId=42&status=queued&limit=50`: filtros opcionais, limite 1–100.
- `GET /api/render-jobs/:id`: consulta sem token/hash de lease.
- `POST /api/render-jobs/:id/cancel` com `{}`: cancela somente `queued`.
- `DELETE /api/render-jobs/:id`: remove histórico/ref dos jobs que não estejam `leased`.
  Não apaga MP4 do storage. Não pode ser usado para abandonar lease em execução.

Estados: `queued -> leased -> succeeded | failed`; `queued -> cancelled`. Lease gratuito vencido
pode ser retomado, dentro de `maxAttempts`. Esgotamento vira `failed/attempts_exhausted`.
Reconciliação de expiração/mudança de projeto ocorre em claim autenticado, não num timer fictício.

## Protocolo do worker

Todas as rotas seguintes validam o token dedicado antes de consultar/alterar a fila.

1. `POST /api/render-jobs/claim`, corpo `{"workerId":"meu-worker-1"}`. SQL com `FOR UPDATE SKIP LOCKED`
   assume um único job por chamada. Sem trabalho: 200 `{"job":null}`. Com trabalho: `job` e
   `lease:{token,expiresAt,heartbeatAfterSeconds}`. O token de lease só aparece nessa resposta;
   o banco guarda SHA-256. Não logar nem repassar ao navegador.
2. Incluir `X-Garimpo-Render-Lease: <token recebido>` nas chamadas daquele job.
   `GET /api/render-jobs/:id/input` fornece manifesto da revisão atual: campos conhecidos de
   projeto/cenas e URLs das refs autorizadas. Não exporta settings brutos, caminhos locais,
   áudio/música arbitrários nem mídias que não foram selecionadas.
3. `POST /api/render-jobs/:id/heartbeat` com `{}` renova lease antes do vencimento, sem ultrapassar
   `attemptDeadlineAt`. Um lease vencido/substituído não pode ser renovado ou finalizar o job.
4. O adaptador chama o renderer local com esse manifesto e arquivos baixados com limites de
   tamanho/timeout e validação de host/IP/redirect. Não executar texto de prompt/roteiro como
   comando de shell. Música, TTS, arquivos locais, licenças e recursos não presentes no manifesto
   precisam de integração explícita; não presumir suporte.
5. Storage adapter publica MP4 em `<prefixo aprovado>renders/<jobId>/<nome>.mp4`, sem assinatura
   na URL persistida. Validar upload e `content-type` no próprio adaptador. O callback não faz
   inspeção remota do arquivo: `mediaVerified:false` permanece explícito.
6. `POST /api/render-jobs/:id/callback` com uma das estruturas abaixo.

```json
{
  "status": "succeeded",
  "costUsd": 0,
  "mediaUrl": "https://seu-storage-publico/renders/UUID-DO-JOB/result.mp4",
  "mimeType": "video/mp4",
  "bytes": 1234567
}
```

A URL acima mostra a forma do contrato, não é aceita sem prefixo configurado, UUID real e upload
real. URL de outro job, bucket privado, query/assinatura, IP, traversal ou arquivo não MP4 falha.

```json
{ "status": "failed", "costUsd": 0, "errorCode": "storage_failed" }
```

Falhas aceitas: `render_failed`, `storage_failed`, `budget_exceeded`, `input_unavailable`.
Não enviar stack trace, resposta do provedor, URL privada ou mensagem arbitrária. O callback
é atômico e idempotente para o mesmo corpo/lease, mesmo após o término do prazo se já foi
confirmado. Outro resultado ou lease antigo recebe 409. `costUsd` não pode exceder o orçamento.
Se a resposta se perder, repetir **o callback**, não o render/upload. Resultado declarado pelo
worker não equivale a receita, cobrança ou disponibilidade de mídia verificadas externamente.

## Cliente opcional no computador/worker existente

`scripts/cloud-worker.mjs` implementa claim, manifesto, heartbeat, abort/deadline, callback e
retry de callback. Não contém renderer nem storage adapter. Antes de assumir qualquer job exige
um módulo ESM local real, por caminho absoluto, com estes exports:

```ts
export function preflight(): Promise<void>;
export function render(args: {
  job: RenderJobContract;
  input: { projectId: number; projectRevision: string; project: object; refs: object[] };
  signal: AbortSignal;
}): Promise<{ filePath: string; costUsd: number }>;
export function publish(args: {
  jobId: string; filePath: string; signal: AbortSignal;
}): Promise<{ url: string; bytes: number }>;
```

São assinaturas, não um adaptador fornecido. `RenderJobContract` é exportado pelo módulo de
rotas. `filePath` deve ser absoluto e apontar para MP4 real; o cliente confere tamanho, existência,
orçamento declarado e tamanho informado pelo upload. `render.costUsd` deve contabilizar o custo
total conhecido/autorizado do pipeline, incluindo storage. Se isso não puder ser determinado,
usar apenas infraestrutura local/gratuita com teto zero ou implementar conciliação antes de
habilitar orçamento positivo. Adaptadores devem obedecer `signal` e interromper subprocessos e
uploads; o cliente aborta em heartbeat perdido, shutdown ou deadline. Não instalar módulo remoto
ou executar comando indicado no payload. O caminho vem somente da configuração privada do operador.

Ambiente do cliente: `GARIMPO_RENDER_BASE_URL` (origem do Garimpo, sem path/credenciais),
`GARIMPO_RENDER_WORKER_TOKEN`, `GARIMPO_RENDER_ADAPTER_MODULE` (caminho absoluto ESM) e
`GARIMPO_RENDER_WORKER_ID` opcional. Se o painel tiver Basic, usar `GARIMPO_WEB_PASSWORD`.
HTTPS é obrigatório exceto em localhost/loopback. Requisições não seguem redirects com segredos.

Com ambiente e adaptador realmente configurados:

```powershell
node --env-file=.env scripts/cloud-worker.mjs --check
node --env-file=.env scripts/cloud-worker.mjs --once
node --env-file=.env scripts/cloud-worker.mjs --poll
```

`--check` faz preflight do adaptador e lê status, sem claim/render. `--once` processa no máximo um
job; `--poll` é loop explícito a cada 5 s quando não há trabalho. Nenhum desses comandos foi
ativado contra um serviço/conta real nesta entrega. O cliente falha sem adaptador; não simula
upload nem retorna sucesso só por haver configuração. Se um job com possível custo perder o
resultado ou a cobrança ficar desconhecida, revisar manualmente, sem execução automática repetida.

## O que ainda precisa ser conectado

- Registro das rotas pelo responsável por `app.ts` e aplicação coordenada da migration no banco.
- Armazenamento realmente persistente e permissões do bucket/CDN existente, com upload adapter
  que guarde credenciais fora do banco/payload/status.
- Renderer adapter para o estúdio atual, incluindo resolução dos assets licenciados e suporte
  explícito aos recursos de áudio/legendas necessários. O contrato restrito não importa todo
  o estado local do estúdio por convenção.
- Processo ativo em uma máquina existente ou worker contratado posteriormente, monitoramento
  e teste de MP4 ponta a ponta. Vercel hospeda API/fila; não substitui esse processo de render.
- Conciliar custo real do provedor antes de qualquer execução com gasto. O modo padrão e os
  testes desta fase não fazem chamadas pagas, uploads externos nem contratação/deployment.

## Verificação local

`npm test -- apps/worker/test/creation.test.ts --hookTimeout=45000 --maxWorkers=2` cobre persistência,
URLs/segredos, FKs, custos, idempotência/claims simultâneos, expiração, heartbeat e callback.
Testes usam banco isolado em memória e referências sintéticas; não chamam provedores.


