# Minerador de canais e vídeos do YouTube

Ferramenta pessoal para achar canais sem rosto crescendo e vídeos que passaram muito do normal
do canal. Plano completo em [docs/PLANO-RECRIACAO-DOTTI.md](docs/PLANO-RECRIACAO-DOTTI.md).

**Status:** Fases 1 (coletor + métricas), 2 (descoberta), 3 (IA), 4 (painel web "Garimpo") e 5 (extensão do Chrome).

## Extensão do Chrome

```bash
npm run ext:build   # gera apps/extension/dist
npm run serve       # a extensão conversa com este servidor
```

Instalar (Chrome, Edge ou Brave): `chrome://extensions` → ligue o **Modo do desenvolvedor** →
**Carregar sem compactação** → escolha a pasta `apps/extension/dist`. Depois de um `ext:build`
novo, clique em ↻ no cartão da extensão e recarregue o YouTube.

- **Selos nas capas** (início, busca, canal, barra lateral): outlier para canais da sua base;
  para canais de fora, views ÷ inscritos. Vídeos fora da base são consultados na YouTube API
  (~2 unidades por lote de até 50, com cache de 6 h — regras `extLookups` e `extCacheHours`).
- **Página do vídeo:** views exatas, views/hora, normal do canal, selo, capa em tamanho real,
  copiar título, tags (clique copia) e **transcrição** da legenda que o player carrega.
- **Captura passiva:** ao abrir um vídeo de canal da base, as views exatas da página viram um
  snapshot no banco — sem gastar cota (no máximo um a cada 10 min por vídeo).
- **Página do canal:** números, selo, nicho, pastas (clique para salvar) e "Medir este canal".
  **Canais semelhantes**, na barra do canal e em **Ferramentas do canal**, consulta o YouTube
  ao clicar e lista, na própria página, canais acima de 80% de similaridade. O score compara
  temas recorrentes, duração e idioma de áudio quando disponível, usando até 10 vídeos por canal.
  Com formatos misturados, a busca prioriza o intervalo de duração predominante nos uploads mais recentes.
  A consulta usa a cota da API e funciona também para canais fora da base.
- **Busca:** faixa com média, mediana, vídeos dos últimos 30 dias, canais pequenos com 100 mil+
  e o maior outlier.
- **Filtros** (botão no canto inferior esquerdo): atalhos "canal pequeno que estourou",
  "rápidos agora", "desta semana" e "os mais vistos"; faixas de inscritos e views; publicado
  (1 hora a 1 ano); esconder Shorts; ordenar por YouTube, mais novos, inscritos, views,
  views/h ou outlier; "Carregar mais vídeos" (rola a página) e "Baixar planilha" (CSV).
- **Esconder Shorts** e as demais opções ficam no ícone da extensão.
- A extensão só fala com o servidor em `127.0.0.1`/`localhost`, e o servidor recusa escrita
  vinda de outros sites e pedidos com `Host` estranho (proteção contra DNS rebinding).
- O YouTube muda o HTML com frequência. Se algo parar de aparecer, os seletores estão
  concentrados em `apps/extension/src/content/dom.ts`.

## Painel no navegador

Os favoritos de vídeo preservam visualizações, duração, publicação, ritmo e data do registro. Ritmo medido entre coletas e média desde a publicação têm rótulos distintos. Métricas ausentes não são estimadas como zero; os valores salvos são snapshots, não monitoramento em tempo real.

Em **Em alta**, vídeos longos e Shorts ficam em abas separadas. Expanda **Por que este vídeo?** para conferir sinais observados; a média histórica não é apresentada como aceleração medida. Personalize tema, idiomas, formato e limite de inscritos em **Configurações → Alertas → Meu radar**. As preferências são salvas no banco e orientam o feed e a próxima coleta agendada; salvar não executa uma nova busca.

Em **Biblioteca → Favoritos**, preencha **Coleção do projeto** para agrupar vídeos e canais e use o seletor de coleção. O campo salva ao sair. Em um vídeo, expanda **Modelar este vídeo → Criar projeto com esta referência** para abrir o Estúdio com campos editáveis. A referência fica salva nas configurações do projeto; os idiomas de narração disponíveis continuam sendo Português, Inglês e Espanhol. O atalho não copia o roteiro nem baixa o vídeo original.

A Descoberta exibe cota e quantidade de vídeos na base antes do formulário. O saldo é o registrado pelo Garimpo; a consulta à base não inicia uma busca externa.

Em **Descobrir**, comece por vídeos ou canais e use um nicho sugerido ou tema livre. Os resultados oferecem **Salvar vídeo** e **Salvar canal**. Os favoritos ficam no banco e podem ser consultados e removidos em **Biblioteca → Favoritos**, inclusive para referências externas ainda não coletadas. Salvar não executa uma coleta nem consome cota do YouTube.

A interface abre em tema claro e organiza o trabalho por objetivo: **Descobrir**, **Em alta**, **Nichos**, **Analisar canal**, **Biblioteca** e **Criar conteúdo**, além de Início e Configurações. Dentro de **Em alta** ficam vídeos, canais e a seleção sem rosto; **Biblioteca** reúne canais salvos, pastas e descobertas; **Criar conteúdo** reúne Estúdio, Títulos, Thumbs e Transcrição. As rotas anteriores continuam funcionando.

Na Descoberta, use **Mais filtros** para os controles avançados e o painel recolhido para buscas salvas e histórico. No Estúdio, expanda o estilo ou os ajustes de mídia quando precisar. O tema pode ser alterado em **Configurações → Geral**; a atualização para a nova interface aplica o claro uma única vez, preservando as demais preferências deste navegador.

```bash
npm run web:build              # gera o painel (uma vez, ou depois de mudar apps/web)
npm run serve                  # http://127.0.0.1:5177
npm run serve -- --scheduler   # idem, com o ciclo automático ligado
```

- **Hoje:** TOP 10 do dia (outlier × recência × canal pequeno), números da base, cota e custo de IA.
- **Vídeos em alta**, **Canais** (selos Raro/Épico/Lendário) — com filtros na URL e exportação CSV
  (`;` e vírgula decimal, abre direto no Excel em português).
- **Ficha do canal:** gráficos de inscritos e views, vídeos outlier, parecidos, pastas, notas,
  correção de "sem rosto", nicho e "Atualizar agora".
- **Nichos** (fase e nota), **Moldes de título**, **Pastas** ("parecidos com os meus"),
  **Descoberta** (buscas e histórico com o motivo de cada canal) e **Regras**.
- **A minha base:** Canais salvos (por pasta), Seus canais acharam (canais trazidos pelos
  similares/relacionados de cada canal seu) e Meus outliers (vídeos dos canais salvos).
- **Caçar:** Canais, Entraram hoje (por dia), Outliers sem rosto, Vídeos em alta e Nichos.
- Cada canal aparece numa **linha** com nicho, "+N canais" parecidos, "Em alta", selo, pastas,
  inscritos e views em 7 dias (com %), dias de vida, média por vídeo, "+ Salvar", "Parecidos N"
  e 4 vídeos de destaque. **Parecidos** tem ordenação, "publicou nos últimos" e "só este nicho".
- Selo de outlier em escala: cinza < 2×, verde, azul ≥ 5×, roxo ≥ 20×, laranja ≥ 100×, vermelho ≥ 1.000×.
- Botões que gastam cota ou IA viram tarefas em segundo plano (canto inferior direito), uma por vez.
- **Agendador** (`--scheduler`): a cada `schedulerIntervalMinutes` (60) roda refresh dos vencidos,
  buscas salvas, classificação e moldes — só as etapas cujas chaves existem.
- Só escuta em `127.0.0.1` (sem login). `--host 0.0.0.0` expõe na rede, por sua conta.
- **Banco embutido:** um processo por vez. Com o painel aberto, a CLI avisa e não abre o banco —
  use os botões do painel, pare o painel, ou use `DATABASE_URL` (Postgres/Supabase) para os dois juntos.
- O painel local usa o build disponível quando o servidor inicia. Após gerar um novo build, reinicie o servidor local para atualizar o painel e a API juntos.
- Desenvolvimento do front-end: `npm run serve` + `npm run web:dev` (Vite em 5178 com recarga).

## Configuração

1. Node 20.12 ou mais novo.
2. `npm install`
3. Copie `.env.example` para `.env` e preencha `YOUTUBE_API_KEY`
   (Google Cloud Console → ative a *YouTube Data API v3* → Credenciais → Chave de API).
4. Banco: sem `DATABASE_URL`, usa um Postgres embutido em `.data/pglite` (nada para instalar).
   Para usar Supabase, coloque a connection string em `DATABASE_URL`.
5. `npm run db:migrate`

## Uso

```bash
npm run worker -- add @canal https://www.youtube.com/watch?v=XXXXXXXXXXX
npm run worker -- import canais.txt        # 1 canal por linha
npm run worker -- refresh                  # atualiza os canais vencidos (rode 1x por dia)
npm run worker -- top --days 14 --max-subs 50000
npm run worker -- show @canal
npm run worker -- quota
npm run worker -- rules set shortMaxSec 60 && npm run worker -- recalc
```

Para coletar sozinho, agende `npm run worker -- refresh` no Agendador de Tarefas do Windows
(ou cron/Railway) **a cada 6 horas**: cada canal tem o próprio intervalo (fila de prioridade) e o
comando só pega quem está vencido.

## Descoberta de canais

Em **Descobrir canais**, escolha o idioma, digite palavras-chave ou combine os
dois. Use **Mais filtros** para ajustar os limites e **Ampliar busca** para
começar com 90 dias, mil views e um vídeo. **Incluir canais com idioma incerto**
aceita candidatos com metadados insuficientes e os identifica no resultado.
As faixas de **Idade do canal** e **Inscritos do canal** ficam no formulário.
A idade conta desde a criação no YouTube. Deixe os limites de inscritos em
branco para aceitar qualquer quantidade. A busca mostra o andamento e abre
os resultados ao terminar.
A região é opcional e indica onde os
vídeos podem ser vistos. Ajuste a idade máxima do canal, o período, as views
mínimas e a quantidade de vídeos. O padrão é até
180 dias de idade e dois vídeos longos com 10 mil views cada nos últimos 30 dias.
Os resultados mostram quantos vídeos passaram, além do motivo de cada rejeição.
A busca avalia até 50 uploads por canal e consome cota do YouTube.

A ficha do canal mostra o idioma de áudio informado nos últimos 10 vídeos da
amostra e o país declarado no YouTube. Áudio misto ou dados insuficientes ficam
como **Idioma incerto**. O filtro opcional de evidências aceita promoção paga
declarada, link do próprio canal para clube de membros ou menção ao Patreon.
Cada evidência aponta para o vídeo de origem. Receita de anúncios, moeda e
público-alvo ficam sem verificação.

```bash
npm run worker -- niche add "Histórias de terror"
npm run worker -- query add "lendas urbanas" --niche "Histórias de terror" --lang pt --region BR
npm run worker -- discover run --dry-run   # vê o que entraria, sem adicionar
npm run worker -- discover run             # roda as buscas vencidas e adiciona os aprovados
npm run worker -- discover similar --top 3 # usa títulos de vídeos outlier da base como busca
npm run worker -- discover related         # canais destacados pelos canais da base
npm run worker -- discover filtered "lendas urbanas" --lang pt --region BR --max-age 180 --days 30 --min-views 10000 --min-videos 2
npm run worker -- discover log             # histórico; `discover log <id>` mostra cada decisão
npm run worker -- channels --via search --sort outlier
```

Um canal achado só entra se passar no filtro (todas as regras `discover*` em `rules`):
até 100 mil inscritos, canal com até 365 dias, vídeo com 10 mil views ou mais, views ≥ 2× os
inscritos, e sem Shorts. No máximo 20 canais novos por busca, os de maior views/inscrito primeiro.

**Custo:** cada busca custa ~102 unidades (100 só do `search.list`), mais ~3 por canal novo.
O `discover run` faz até 10 buscas por vez e repete cada busca salva a cada 48 h.

### Vídeos em alta dos canais selecionados

No painel inicial, escolha todos os canais salvos, uma pasta ou a última busca por filtros.
A seção também aparece no resultado da busca e na pasta. Ela usa os vídeos já coletados
desses canais e mostra os destaques do período, incluindo Shorts. A ordem pode ser por total
de views ou por views/hora (média desde a publicação quando não há medição entre coletas).

```bash
npm run worker -- highlights --folder 34 --days 30 --sort views
npm run worker -- highlights --run latest
```

### Produzir: moldes, thumbs e transcrição

- **Moldes de título**: clique em **Extrair moldes novos**. Sem Claude, o Garimpo procura estruturas como listas, perguntas e tutoriais no próprio computador. Com a credencial do Claude, a extração usa a IA.
- **Thumbs**: escolha um vídeo da base ou cole um link do YouTube. Descreva sua ideia, gere uma nova capa 16:9 e baixe o PNG.
- **Transcrição**: cole um texto, salve uma legenda disponível pelo botão **Salvar no Garimpo** da extensão, ou envie um arquivo autorizado de até 25 MB para transcrição. O texto pode ser copiado ou baixado em TXT. A chave comum do YouTube não dá acesso automático à legenda de qualquer vídeo.

A geração de imagem e a transcrição de arquivos usam `OPENAI_API_KEY` no `.env` do servidor local. Reinicie com `npm run serve` após configurar. Uma assinatura do ChatGPT não substitui a chave da API. A importação de legendas não usa a OpenAI. Após `npm run ext:build`, recarregue a extensão em `chrome://extensions` e atualize a aba do YouTube.

```bash
npm run worker -- ai titles --local
npm run worker -- produce thumb VIDEO_ID capa.png "Descreva a ideia da capa"
npm run worker -- produce transcript audio.mp3 transcricao.txt
```

### Estúdio de vídeo

Em **Produzir → Estúdio de vídeo** você monta um vídeo narrado e gera o MP4 no próprio computador. O Estúdio só funciona no painel local (`npm run serve`), não na Vercel.

1. **Novo vídeo**: escolha título, formato, idioma e um **estilo de canal** como Documentário, Carros e máquinas ou Esportes. O estilo ajusta a duração alvo das cenas, a busca automática, a tipografia, as cores e a proporção inicial de vídeos, fotos e cartelas. Você pode editar a mistura e trocar o estilo na aba Roteiro. A troca preserva as cenas e mídias já selecionadas.
2. **Roteiro**: cole o texto ou abra um `.txt`/`.md`. Com "Ignorar notas de edição", títulos, linhas com `>`, `[colchetes]` e `marcações` saem da narração; se o arquivo tiver uma seção `## ROTEIRO`, só ela é usada. Com o Claude configurado, dá para escrever o roteiro a partir de um tema e de uma transcrição salva como referência.
3. **Dividir em cenas**: agrupa frases seguindo a duração alvo do projeto. O tipo de cada cena segue a mistura, intercalando os tipos. Cenas em que você troca o tipo à mão ficam fixas.
4. **Cenas e mídia**: **Preencher automaticamente** busca nos bancos selecionados da cena. Wikimedia Commons e Internet Archive funcionam sem chave. Na busca manual, consulte a fonte e a licença, marque o trecho do vídeo e use **Usar na cena**. Também é possível enviar arquivos próprios e abrir a busca de referências Creative Commons do YouTube.
5. **Narração**: voz por IA **grátis no seu computador** (Piper) ou da OpenAI (paga); nos dois casos cada cena dura o tempo da fala. Também dá para usar seu áudio gravado (as cenas se alinham ao tempo do áudio) ou fazer sem narração. Trilha sonora opcional, só com música licenciada.
6. **Produzir vídeo** (no Roteiro) encadeia cenas, preenchimento de mídia e narração e abre um primeiro corte para revisão. O painel mostra o progresso, a etapa atual e as mídias à medida que são encontradas. Use **Retomar produção** após uma pausa ou reinício. O modelo e o ano do veículo são opcionais e priorizam correspondências no título da mídia.
   O estilo direciona as consultas e a prioridade dos bancos. Em Esportes, Carros, Natureza e Culinária, os acervos abertos também passam por um filtro de assunto no título; ele não faz reconhecimento visual. Quando não encontra um take adequado, a cena fica pendente para revisão em vez de aceitar um resultado fora do assunto.
7. **Prévia** com a mesma composição do MP4 e **Gerar MP4** (1080p ou 720p, com legendas opcionais). Os créditos dos bancos ficam prontos para a descrição.

Chaves no `.env` (reinicie depois): `PIXABAY_API_KEY` (grátis: crie a conta e a chave aparece em [pixabay.com/api/docs](https://pixabay.com/api/docs/), na linha `key`), `PEXELS_API_KEY` ([pexels.com/api](https://www.pexels.com/api/); em 15/11/2026 o Pexels estava com a emissão de chaves novas suspensa) e, só se quiser a voz paga, `OPENAI_API_KEY`. Sem essas chaves, ainda é possível usar os acervos abertos, arquivos próprios, cartões e voz grátis.

**Voz grátis (Piper):** precisa do Python 3.9+ instalado (python.org, com "Add python.exe to PATH"). Na primeira narração o Garimpo cria um Python isolado em `.data/studio/tts` e instala o `piper-tts` 1.8.0 (~170 MB), e baixa cada voz uma vez (~63 MB). Depois roda sem internet e sem custo. Vozes: Faber, Cadu e Jeff (português), Joe, Kristin, John e Norman (inglês), Davefx (espanhol). Todas são CC0 ou domínio público segundo o cartão de cada modelo; a Faber vem de uma base CC BY 4.0 (Hi-Fi TTS) e o crédito entra sozinho na descrição.

- A mídia vem só de bancos com licença de uso (nunca do YouTube). Para o YouTube Partner Program, o que torna o vídeo original é o roteiro e a narração próprios: vídeo só de imagens de banco com narração genérica pode cair na regra de conteúdo reutilizado.
- A OpenAI exige avisar que a voz é sintética: o Estúdio mostra "Voz gerada por IA" no começo (dá para desligar) e põe o aviso nos créditos. A OpenAI anunciou o fim dos modelos do `/v1/audio/speech` para 06/01/2027; o modelo é configurável em `OPENAI_TTS_MODEL`.
- A renderização usa o [Remotion](https://www.remotion.dev/) (gratuito para pessoas físicas e empresas de até 3 pessoas). Na primeira vez ele baixa um Chrome próprio de ~100 MB. Os arquivos ficam em `.data/studio` (ou em `STUDIO_DIR`); o Estúdio guarda só o último MP4 de cada projeto e tem um botão para apagar o que nenhum projeto usa.

```bash
npm run worker -- studio produce 7 --style cars --model "Ford Mustang" --year 1967 --port 5177
npm run studio:smoke   # renderiza um vídeo de teste de 11 s sem nenhuma chave e confere o MP4
npm run studio:smoke -- sports   # confere também as cartelas e legendas de um estilo alternativo
```

## Classificação com IA (Claude)

Precisa de `ANTHROPIC_API_KEY` no `.env`. Modelo padrão `claude-opus-5-5`; troque com
`CLAUDE_MODEL` (ex.: `claude-haiku-5-5`, bem mais barato e menos preciso).

```bash
npm run worker -- ai classify              # sem rosto, nicho, subnicho e formato (até 50 canais)
npm run worker -- discover run --classify  # descobre e já classifica os canais novos
npm run worker -- review                   # classificações com pouca certeza
npm run worker -- faceless @canal nao      # corrige à mão (a IA não sobrescreve)
npm run worker -- ai titles                # moldes dos títulos que estouraram
npm run worker -- molds --niche "Histórias de terror"
npm run worker -- top --faceless --max-subs 50000
npm run worker -- ai usage                 # tokens e custo estimado
```

- **Sem rosto:** o Claude vê o avatar, 4 capas recentes (vídeos longos primeiro) e os 20 últimos
  títulos. Famosos ou rostos de IA ilustrando o tema não contam como apresentador.
- **Nicho:** só é gravado em canal sem nicho; nomes já existentes são reaproveitados.
- **Custo:** fica registrado por dia. O lote para quando o gasto estimado do dia passa de
  `aiDailyBudgetUsd` (padrão US$ 2). Com 3 chamadas em paralelo, pode passar um pouco do limite.

## Canais parecidos (sem custo)

```bash
npm run worker -- similar @canal1 @canal2 --faceless
```

Compara nome, subnicho, formato, títulos e tags (TF-IDF, calculado no seu computador).
Vários canais = "parecidos com os meus". Funciona melhor entre canais do mesmo idioma.

## Fila de prioridade

| Tipo | Quando | Intervalo |
|---|---|---|
| Quente | canal com até 90 dias ou outlier de 30 dias ≥ 5× | 12 h |
| Normal | o resto | 24 h |
| Frio | sem vídeo novo há mais de 60 dias | 96 h |

## Métricas

| Métrica | Como é calculada |
|---|---|
| Normal do canal | Mediana de views dos últimos 30 vídeos longos com 48 h ou mais (Shorts têm a própria) |
| Outlier | Views do vídeo ÷ normal do canal |
| Views/hora | Diferença de views entre dois snapshots ÷ horas (`*` = média desde a publicação, enquanto não há dois snapshots) |
| Idade | Desde o 1º vídeo, quando todos os vídeos foram lidos; senão, desde a criação do canal |
| Crescimento | Inscritos e views contra o snapshot de 7 e 30 dias antes |

Todos os parâmetros ficam em `npm run worker -- rules`.

## Cota da API

O Garimpo separa **buscas** (`search.list`) de **unidades gerais** (leituras de canais, vídeos,
playlists e seções). Os padrões documentados pelo Google são 100 chamadas de busca e 10.000
unidades gerais por dia, com renovação à meia-noite do Pacífico, inclusive no horário de verão.
Cada página adicional e cada tentativa contam; uma pesquisa no painel pode consumir várias chamadas.

Em **Configurações → Regras → Cota do YouTube**, `dailySearchQuota`/`searchQuotaReserve` controlam
buscas; `dailyQuota`/`quotaReserve` controlam o saldo geral. As reservas padrão são 5 buscas e
500 unidades. Ajuste os limites para os valores efetivos do seu projeto no Cloud Console:
estes contadores são estimativas locais e não incluem outras ferramentas que usam a mesma chave.

A reserva é atômica no banco compartilhado, impedindo que instâncias atualizadas ultrapassem o
limite local simultaneamente. Leituras idênticas em andamento no mesmo processo são compartilhadas.
Erros temporários têm novas tentativas limitadas; esgotamento confirmado bloqueia apenas o saldo
afetado. O histórico antigo é preservado e entra como estimativa conservadora até virar o dia.
Consulte [o guia de cota](docs/guides/cota-youtube.md) para detalhes e a
[documentação oficial](https://developers.google.com/youtube/data/determine_quota_cost) para os padrões do Google.

## Desenvolvimento

```bash
npm test
npm run typecheck
npm run lint
```
## Configurações e MCP

O painel reúne serviços e armazenamento, conexões MCP, regras de coleta e a extensão em **Configurações**. As chaves continuam no `.env`. O MCP consulta canais, vídeos, pastas, nichos e moldes já coletados. Ele usa a API local em modo de leitura, sem abrir o banco novamente ou consumir cota do YouTube.

Com o Garimpo rodando em `npm run serve`, abra **Configurações → Conexões MCP**. O modo local usa stdio. O comando abaixo pode ser executado por um cliente MCP a partir da raiz do projeto. Para outro endereço local, defina `GARIMPO_PANEL_URL`.

```powershell
npm run --silent mcp
```

- **Claude Desktop:** copie a configuração do painel e mescle a entrada `garimpo` no objeto `mcpServers` de `claude_desktop_config.json`. Reinicie o Claude Desktop.
- **ChatGPT:** adicione um servidor MCP personalizado com a URL `https://<seu-site>.vercel.app/mcp` e autenticação OAuth. O Garimpo é o próprio servidor de autorização (registro dinâmico, PKCE S256): a página de login pede a senha do painel (`GARIMPO_WEB_PASSWORD`) e emite tokens de leitura (`garimpo:read`, 1 h, renováveis por 30 dias). Trocar a senha derruba os acessos; `GARIMPO_OAUTH_SECRET` (32+ caracteres) fixa o segredo, se preferir. Alternativa local: um [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) com o comando stdio exibido no painel. A disponibilidade depende da conta e das permissões do workspace.
- **Claude na web:** prepare o endpoint remoto e adicione sua URL HTTPS como [conector personalizado](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

Para o acesso remoto, configure `GARIMPO_MCP_RESOURCE`, `GARIMPO_MCP_ISSUER`, `GARIMPO_MCP_JWKS_URL` e `GARIMPO_MCP_SUBJECTS` conforme o `.env.example`. O provedor OAuth deve oferecer descoberta, PKCE, clientes compatíveis com o aplicativo escolhido e emitir tokens JWT assinados com audiência igual à URL completa `https://…/mcp`, escopo `garimpo:read` e um `sub` autorizado. Cadastre no provedor a URL de retorno informada pelo cliente.

```powershell
npm run mcp -- --http
```

O modo HTTP escuta em `127.0.0.1:5192` por padrão. Encaminhe no proxy HTTPS apenas `/mcp` e `/.well-known/oauth-protected-resource/mcp`. O painel e as demais rotas da API permanecem locais.




## Pesquisa por referências

A aba **Pesquisa** reúne Para você, Palavras-chave, Vídeos, Shorts, Canais e Miniaturas. Consulte [o guia](docs/guides/pesquisa.md) para fontes, filtros, ações de modelagem e limites das métricas.

## Descoberta e estudo de canais

O fluxo principal agora reúne **Oportunidades → Pesquisa → Acompanhamento → Biblioteca → Criar conteúdo**.
Oportunidades usam evidências da base, a busca aceita uma descrição convertida em filtros revisáveis,
e a comparação mantém o mesmo período entre canais. Pesquisas acompanhadas têm fila persistida e cron
diário; a biblioteca reúne notas, tags, trechos, procedência e briefing. Projetos e roteiros podem ser
salvos pela Vercel, com referência e briefing vinculados. O MCP expõe doze ferramentas de leitura.

A renderização em nuvem ainda exige conectar e validar um worker e o envio de mídia. Chaves de IA,
OAuth e fontes proprietárias continuam necessários para os serviços correspondentes; não há dados
financeiros inventados. O painel informa as dependências. Consulte [o guia do fluxo](docs/guides/pesquisa-e-estudo.md).

## IA local com Ollama (grátis, sem limite diário)

Com o [Ollama](https://ollama.com) instalado e o modelo baixado (`ollama pull gemma3:4b`), defina no `.env`
`AI_PROVIDER=ollama` (e, se quiser, `OLLAMA_MODEL`). A classificação, os moldes de título e o roteiro do Estúdio
passam a rodar neste computador. O avatar e as capas vão juntos numa grade (FFmpeg) para economizar tempo: num
processador comum, cada canal leva de 1 a 2 minutos. Para a base inteira, deixe rodando
`npm run worker -- ai classify --limit 2000`. Rosto é hipótese pelas capas; confiança baixa vai para revisão.
A nuvem (Vercel) não alcança o Ollama: a classificação local grava no mesmo banco.

## Alertas e resumo semanal

O ciclo automático (`serve --scheduler`) e o cron diário da nuvem (`/api/cron/refresh`) procuram vídeos de canais
salvos acima de `alertMinOutlier` (5×) publicados nos últimos `alertMaxAgeDays` dias e montam um resumo da base uma
vez por semana. Os alertas aparecem no sino do painel e em **Configurações → Preferências e alertas**. Para receber
no celular, defina `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` ou `ALERT_WEBHOOK_URL` (Discord/Slack) no servidor.

## Coleta diária na nuvem

Além do Radar (`/api/cron/radar`, 9h UTC), o cron `/api/cron/refresh` (6h UTC) atualiza os canais vencidos da base
em blocos de 25 por até ~4 minutos, para que as métricas de 7 e 30 dias (e a estimativa de ganhos) fiquem medidas.

## OpenRouter gratuito

**Configurações → IA e modelos** permite classificar canais, analisar títulos e escrever roteiros
com modelos gratuitos. A chave fica em `OPENROUTER_API_KEY` no servidor. Preço zero é validado no
catálogo e enviado como teto ao provedor; não há fallback pago. Padrão: 40 tentativas por dia UTC
e três canais por lote. Geração paga de imagem/áudio e Claude ficam desativados nesse modo.
Consulte [a configuração e os limites](docs/guides/openrouter-gratuito.md).

## Extensão 0.4.0

Salve vídeos e canais do YouTube por coleção na Biblioteca, compare canais e prepare projetos
com a referência vinculada. O menu separa ações principais de ajustes e permite alternar entre
site oficial e servidor local. Filtros incluem 60/90 dias, formato e áudio declarado, com fonte
e data das métricas. `npm run ext:build` gera a pasta instalável e o ZIP disponível no painel.
Consulte [o guia de atualização](docs/guides/extensao-0.4.md).
