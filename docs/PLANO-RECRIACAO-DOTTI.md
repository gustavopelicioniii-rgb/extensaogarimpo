# Plano de engenharia reversa e recriação — Dotti Finder (uso pessoal)

> Data da análise: 12/11/2026 · Alvo: https://dottifinder.com · Método: workflow da skill
> `reverse-engineer-anything` (morluto/rea) aplicado manualmente — checklist de perguntas,
> ledger de achados separando **OBSERVADO**, **INFERIDO** e **DESCONHECIDO**.

## 0. Escopo e limites (leia antes)

- A análise usou **só material público**: páginas abertas, HTML, cabeçalhos HTTP, JS/CSS servidos
  em `/static/`, `robots.txt`, `sitemap.xml` e um endpoint público (`/api/extensao/versao`).
  Não houve login, não houve chamada a APIs autenticadas, não houve extração da extensão.
- A própria skill rea diz que é para software que você possui ou está autorizado a examinar.
  Por isso o servidor MCP do REA **não foi instalado nem apontado para o painel logado** do Dotti.
  A recriação abaixo é **clean-room**: reimplementa o comportamento, não copia código, marca,
  textos, imagens nem a base de dados deles.
- Para uso pessoal: não use o nome "Dotti", os selos/artes nem os textos do site.

---

## 1. O que o Dotti Finder é

Pesquisa de canais **"sem rosto" (faceless/dark)** do YouTube. Acha canais crescendo, mede
cada um diariamente, agrupa em ~1.640 nichos/subnichos e mostra quais vídeos passaram muito do
normal do canal ("outlier"). Três superfícies:

| Superfície | O que faz |
|---|---|
| **Painel web (Niche Finder)** | Ranking TOP 10 diário, canais lendários (Raro/Épico/Lendário), "Parecidos com os Meus", Vídeos em Alta, canais novos, pastas, notas, filtros por nicho/idade/duração/idioma |
| **Extensão Chrome (MV3)** v2.68.0 | Sobrepõe métricas no próprio YouTube (29 funções — lista na seção 3) |
| **Servidor MCP** `POST /mcp` | 31 ferramentas para Claude/ChatGPT (descobrir, canal, YouTube ao vivo, títulos, base, conta) |

Planos: Grátis / Lite / Pro; pagamento via Kiwify; preços só após cadastro (DESCONHECIDO).

---

## 2. Ledger técnico

| # | Achado | Tipo | Evidência |
|---|---|---|---|
| T1 | Hospedado na **Railway**, edge `gru1` (São Paulo) | OBSERVADO | Headers `Server: railway-hikari`, `x-railway-edge: gru1` |
| T2 | HTML **renderizado no servidor** com templates (linhas em branco de blocos de template removidos), sem framework SPA | OBSERVADO / INFERIDO | HTML de `/` e `/entrar`; nenhum `_next`, `__nuxt`, React root |
| T3 | Front em **JS puro, sem bundler**: `app.js` (315 KB), `contas.js`, `planos.js`, `esqueleto.js`, ~40 CSS separados com cache-busting `?v=<hash12>` | OBSERVADO | Tags `<script>`/`<link>` |
| T4 | Linguagem do backend (Python/Jinja? Node?) | DESCONHECIDO | Padrão de template sugere Jinja2, não confirmado |
| T5 | Banco **Supabase**, e-mail **Resend**, backup **Cloudflare R2**, IA **OpenRouter**, login **Google OAuth** + e-mail/senha, pagamento **Kiwify** | OBSERVADO (declarado) | Política de privacidade |
| T6 | CSP forte com nonce + `strict-dynamic`, HSTS preload, `report-uri /api/csp/relato`; iframe permitido só em `dottistudios.com` | OBSERVADO | Header CSP |
| T7 | Sem analytics de terceiros | OBSERVADO (declarado) | Política; nenhum script externo no HTML |
| T8 | MCP em **Streamable HTTP** (`allow: POST`) | OBSERVADO | `GET /mcp` → 405 |
| T9 | Cookies de sessão: `sessao`, `acesso`, `cracha`, `pc_aparelho`, `dotti_volta` | OBSERVADO (declarado) | Política |
| T10 | Desde 02/10/2026 não aceita mais chave própria da YouTube API do usuário | OBSERVADO | Site |

### 2.1 Superfície de API interna (extraída dos JS públicos — rotas, não respostas)

```
Auth        /api/entrar, /api/entrar/google(/volta|/pronto), /api/cadastrar, /api/sair,
            /api/senha/(pedir|trocar), /api/confirmar(/pedir), /api/entrar/ligar/(pedir|conferir)
Usuário     /api/eu, /api/eu/(base|assinar|marca|modelar|origem|partilha|pedido|semeou)
Canais      /api/channels?…, /api/channels/{id}/refresh?videos=, /api/channels/{id}/historico,
            /api/channels/nichos, /api/channels/quem, /api/channels/marca, /api/canal/{id}, /api/canal/notas
Vídeos      /api/videos?…, /api/temas/videos?nicho=, /api/temas/corrigir
Descoberta  /api/descoberta/(visoes|filtros), /api/janela/nichos, /api/nichos/…, /api/semente
Acervo      /api/acervo/(hoje|entraram|listas|visoes)
Regras      /api/regras, /api/regras/recalcular, /api/regras/restaurar, /api/padroes, /api/presets
Jobs        /api/agenda, /api/agenda/rodar, /api/agenda/descrever, /api/lingua/fila
Captura     /api/capture, /api/capture/pendente/…        ← dados enviados pela extensão
Títulos/IA  /api/titulos/fonte, /api/ideias(/minhas), /api/dica
Admin       /api/contas/{id}/(papel|bloquear|validade|sessoes|2fa/zerar), /api/papeis, /api/permissoes,
            /api/selos/…, /api/promocao, /api/stats, /api/meta, /api/config
Extensão    /api/extensao/versao?funcoes=1 (público), /api/porta
```

### 2.2 Modelo de dados inferido (nomes de campos usados no `app.js`)

- **Canal**: `channel_id, title, handle, avatar_url, banner_url, subs, video_count, total_views,
  idade_dias, median_views, tipo_canal, tema, subtema, nicho, nicho_auto, selo, saude,
  potencial_mes, monetizado, foi_novo_em, adicionado_por, pasta_id, resumo_ia, psicologia`
- **Vídeo**: `video_id, title, views, published_at, duration_sec, is_short, thumb, outlier, vph,
  hero_outlier, hero_views`
- **Outros**: pastas, notas, votos, ideias, regras de pontuação (recalculáveis), agenda de jobs,
  fila de idiomas, capturas da extensão, contas/papéis/selos.

### 2.3 Como as métricas provavelmente funcionam

| Métrica | Fórmula provável | Tipo |
|---|---|---|
| **Outlier** | `views do vídeo ÷ median_views` dos vídeos do canal (ex.: 10×, 60×) | INFERIDO (forte: campo `median_views` + texto "vezes o normal do canal") |
| **Views/hora (VPH)** | `Δviews ÷ Δhoras` entre dois snapshots ("medida e não estimada") | INFERIDO |
| **Idade do canal** | hoje − data do 1º vídeo (ou `publishedAt` do canal) | INFERIDO |
| **Selo Raro/Épico/Lendário** | faixas de outlier × tamanho do canal (canal pequeno + vídeo enorme) | INFERIDO; limiares DESCONHECIDOS |
| **Fase do nicho** (nascendo/lotado) | nº de canais novos entrando × idade média × saturação | INFERIDO |
| **Monetizado** | sinais públicos da página (botão Membros, anúncios) — "provável" | INFERIDO |
| **Sem rosto** (`tipo_canal`) | classificação + rotulagem humana gamificada (CSS `treinar-rosto`, `jogo-garimpo`, `quiz`) | INFERIDO |
| **Nicho/subnicho, resumo, "psicologia"** | LLM via OpenRouter sobre títulos/descrição | INFERIDO |
| **Parecidos** | similaridade de títulos/temas (provável embedding) | INFERIDO |

### 2.4 Como eles conseguem 200–360 mil canais (o "segredo" do produto)

1. **Captura crowdsourced pela extensão** — a função "Ajudar a medir o canal que você abre" e o
   endpoint `/api/capture` indicam que os usuários da extensão enviam os números das páginas do
   YouTube que abrem. Isso economiza cota da API e alimenta a base. (INFERIDO, forte)
2. **Sementes** (`/api/semente`) + busca por nicho + canais parecidos.
3. **Jobs diários** (`/api/agenda`) para atualizar snapshots e recalcular regras.

> Para uso pessoal você não terá milhares de usuários capturando. Seu limite real é a **cota da
> YouTube Data API v3 (10.000 unidades/dia por projeto)**. Esse é o principal gargalo do plano.

---

## 3. Funções da extensão (29, do endpoint público)

**Grátis**: nota de outlier · views por hora · reação do público (comentários/likes acima do nicho) ·
inscritos · status de monetização · dados do canal (gráficos 7/30 dias) · esconder Shorts · capa em
tamanho real · painel lateral do vídeo · painel abre sozinho · tags do vídeo e canal · sons ·
selo de raridade · números do SEU canal (60 min / 48 h) · resumo da busca (média, mediana, outlier
máximo) · copiar título · print do cartão · foto no Studio · ajudar a medir o canal.

**Lite/Pro**: filtro dos vídeos da página · provar capa e título (injeta sua capa no feed) · salvar
canal · canais novos em alta na home · transcrição (5/dia) · vídeos parecidos · canais parecidos ·
vídeos do nicho · **Método Malandro** (busca o tema em 9 idiomas e mostra onde ninguém fez; 5/dia) ·
"esse nicho vale a pena?".

---

## 4. Arquitetura recomendada para a sua versão

Pensada para **1 usuário**, sem cobrança, sem multi-tenant, aproveitando o que você já usa (Supabase, React/TS).

```
┌──────────────┐     ┌────────────────────────┐     ┌──────────────────────┐
│ Extensão MV3 │────▶│  API (Supabase Edge     │────▶│ Postgres (Supabase)  │
│ (TS, content │     │  Functions ou Fastify)  │     │ + pg_cron + pgvector │
│  scripts)    │     └───────────┬────────────┘     └──────────▲───────────┘
└──────────────┘                 │                             │
┌──────────────┐     ┌───────────▼────────────┐     ┌──────────┴───────────┐
│ Painel React │────▶│  Worker coletor (Node/  │────▶│ YouTube Data API v3  │
│ (Vite + TS)  │     │  Python, Railway/cron)  │     │ + LLM (Claude API)   │
└──────────────┘     └────────────────────────┘     └──────────────────────┘
        ▲
┌───────┴──────┐
│ Servidor MCP │  (opcional — use o próprio Claude Code para pesquisar sua base)
└──────────────┘
```

### 4.1 Schema mínimo

```sql
channels(channel_id pk, title, handle, avatar_url, country, lang, created_at_yt,
         first_video_at, subs, total_views, video_count, uploads_playlist_id,
         median_views_30, median_views_all, is_faceless bool, faceless_conf real,
         niche_id fk, subniche_id fk, monetized_guess bool, rarity text,
         discovered_via text, last_refreshed_at, embedding vector(1536))
channel_snapshots(channel_id, taken_at, subs, total_views, video_count)   -- histórico p/ gráficos
videos(video_id pk, channel_id fk, title, published_at, duration_sec, is_short,
       thumb_url, tags text[], views, likes, comments, outlier real, vph real, last_refreshed_at)
video_snapshots(video_id, taken_at, views, likes, comments)              -- base do VPH
niches(id, name, parent_id, phase text, score real)
folders(id, name) · folder_channels(folder_id, channel_id) · notes(channel_id, text)
quota_ledger(day, units_used)                                            -- controle de cota
jobs(id, kind, payload jsonb, status, run_at)                            -- fila
```

### 4.2 Orçamento de cota (YouTube Data API v3 — 10.000 unid./dia)

| Chamada | Custo | Uso |
|---|---|---|
| `search.list` | **100** | Descoberta — no máximo ~40–60/dia |
| `channels.list` (até 50 ids) | 1 | Inscritos/views de 50 canais por chamada |
| `playlistItems.list` (uploads) | 1 | Últimos 50 vídeos de um canal |
| `videos.list` (até 50 ids) | 1 | Views/likes/duração de 50 vídeos |

Conta aproximada: atualizar **~3.000 canais/dia** (stats + últimos vídeos) custa ~3.000–4.000
unidades, sobrando ~5.000 para descoberta. Para ir além: pedir aumento de cota ao Google
(formulário de auditoria) ou usar a **sua extensão** para capturar o que você já vê ao navegar
(seção 5, fase 6) — mesma ideia do Dotti, em escala de 1 pessoa.

> Transcrições: a API oficial só baixa legendas de vídeos seus. Bibliotecas não oficiais
> (ex.: `youtube-transcript-api`) e scraping do YouTube violam os Termos do YouTube — risco
> de bloqueio de IP/conta. Na extensão, ler a legenda que o player já carregou na sua sessão
> é a opção mais segura.

---

## 5. Plano de ação (fases)

### Fase 0 — Preparação (½ dia)
- [ ] Criar projeto no Google Cloud, ativar YouTube Data API v3, gerar API key restrita
- [ ] Criar projeto Supabase (ou reaproveitar um), ativar `pg_cron` e `pgvector`
- [ ] Repositório monorepo: `apps/web`, `apps/extension`, `apps/worker`, `apps/mcp`, `packages/core`
- [ ] Chave da Claude API (classificação de nicho/faceless)

### Fase 1 — Coletor e métricas (3–5 dias) ← **núcleo, faça primeiro**
- [ ] Cliente YouTube com **gerenciador de cota** (`quota_ledger`, para antes de estourar)
- [ ] Resolver canal a partir de URL/handle/ID → `channels.list`
- [ ] Puxar uploads (`playlistItems.list`) e stats (`videos.list`) em lotes de 50
- [ ] Snapshots diários de canal e vídeo (`pg_cron` ou cron no Railway)
- [ ] Calcular: mediana de views (excluindo Shorts e vídeos < 48 h), **outlier**, **VPH**,
      idade, cadência de postagem, crescimento 7/30 dias
- [ ] Regras configuráveis (tabela `rules`) + job de recálculo

### Fase 2 — Descoberta (2–4 dias)
- [ ] Lista de **sementes**: canais que você já conhece, importados por CSV
- [ ] Busca por palavras-chave por nicho (`search.list` com `order=viewCount`, `publishedAfter`)
      → filtrar canais pequenos/novos com vídeo estourado
- [ ] Expandir pelos canais em destaque (`brandingSettings`/featured) e por títulos parecidos
- [ ] Fila de prioridade: canais novos e com outlier alto são reprocessados mais vezes

### Fase 3 — Classificação com IA (2–3 dias)
- [ ] **Sem rosto**: Claude com visão em 3–5 thumbnails + avatar → `is_faceless` + confiança;
      tela de revisão manual (você confirma/corrige, tipo o "treinar rosto" deles)
- [ ] **Nicho/subnicho**: LLM sobre títulos dos 20 últimos vídeos → taxonomia própria
- [ ] **Embeddings** dos títulos → `pgvector` → "canais parecidos" e "parecidos com os meus"
- [ ] **Molde de título**: LLM extrai o padrão ("X coisas que Y…") dos vídeos outlier

### Fase 4 — Painel web (4–6 dias)
- [ ] TOP 10 do dia (score = outlier × recência × canal pequeno)
- [ ] Vídeos em alta (outlier e VPH, filtro por nicho/idioma/duração/Shorts)
- [ ] Canais novos (≤7/14/30 dias) crescendo rápido
- [ ] Ficha do canal: gráficos de inscritos/views, vídeos outlier, nicho, parecidos
- [ ] Selos de raridade (seus limiares), fase do nicho
- [ ] Pastas, notas, salvar canal, exportar CSV

### Fase 5 — Extensão Chrome MV3 (5–8 dias)
- [ ] Content script no youtube.com: badge de **outlier** e **VPH** em cada card
      (lê views do DOM + mediana do canal vinda da sua API, com cache local)
- [ ] Página do canal: dados, gráfico, botão salvar, provável monetização
- [ ] Resumo da busca (média, mediana, maior outlier dos resultados)
- [ ] Filtros da página (ordenar o que já carregou por outlier/views/inscritos)
- [ ] Esconder Shorts, capa em tamanho real, copiar título, tags
- [ ] Transcrição a partir das legendas carregadas pelo player
- [ ] **Captura passiva**: envia para sua API os números dos canais/vídeos que você abre
      (economiza cota — o mesmo truque do Dotti, só com os seus dados)

### Fase 6 — Extras (opcional)
- [ ] **Método "multi-idioma"**: traduzir título para N idiomas (LLM) → 1 `search.list` por idioma
      (custa 100 unid. cada — limite diário baixo)
- [ ] **Provar capa/título**: injetar sua capa + título no feed do YouTube (só DOM local)
- [ ] **Servidor MCP** (TypeScript SDK, Streamable HTTP) com ferramentas: `buscar_canais`,
      `videos_estourando`, `canal_numeros`, `parecidos`, `pastas` — para usar no Claude Code

**Estimativa total do MVP útil (Fases 0–4):** ~2–3 semanas de trabalho focado.
Com extensão e extras: ~4–6 semanas.

---

## 6. Desconhecidos que ficam em aberto

| # | Desconhecido | Como resolver (legitimamente) |
|---|---|---|
| U1 | Linguagem/framework do backend | Irrelevante para a recriação |
| U2 | Limiares exatos de Raro/Épico/Lendário e do TOP 10 | Defina os seus e calibre com seus dados |
| U3 | Como definem "fase do nicho" | Modelo próprio: canais novos/semana × saturação |
| U4 | Taxonomia dos 1.640 nichos | Gere a sua com LLM a partir da sua base |
| U5 | Precisão da detecção "sem rosto" | Medir com amostra revisada por você |
| U6 | Preços e limites do Lite/Pro | Só após cadastro — irrelevante para uso pessoal |
| U7 | Algoritmo de "parecidos" | Embeddings + filtro de nicho/idioma/duração |

---

## 7. Riscos

- **Cota da YouTube API** — gargalo nº 1; a base será dezenas de vezes menor que a deles no início.
- **Termos do YouTube** — evite scraping fora da API; dados da API devem ser atualizados/apagados
  conforme as políticas (dados com mais de 30 dias sem atualização).
- **Detecção de "sem rosto"** — custo de LLM com visão; rode só em canais que passaram nos filtros.
- **Extensão** — o DOM do YouTube muda com frequência; isole seletores num único módulo.
