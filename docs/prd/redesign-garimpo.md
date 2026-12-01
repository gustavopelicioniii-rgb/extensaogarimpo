# PRD — Redesign do Garimpo: mais simples, branco e vermelho

Status: Rascunho para aprovação · 30/11/2026
Story prevista: 1.61 (dividida em fases abaixo)

## 1. Objetivo

Refazer o visual e a navegação do painel do Garimpo para que ele fique mais simples, com menos abas e menus,
**sem perder nenhuma funcionalidade**. A identidade passa a ser branco com vermelho, com fonte geométrica
(Poppins, alternativa Montserrat).

## 2. Problema atual

- **Três "ferramentas" com menus próprios**: Localizador de Nicho, Pesquisa no YouTube e Extensão do Chrome.
  Cada uma troca a barra lateral inteira e exige "Voltar ao Painel". Somando o painel, são cerca de 46 entradas de menu.
- **A mesma coisa em vários lugares.** Vídeos com outlier aparecem em Pesquisa → Vídeos, Em alta, Exceções sem rosto
  e Meus destaques. Canais aparecem em Canais de formato longo/curto/tempo real/encerrados, Pesquisa → Canais e Análises.
  O arquivo de referência tem 7 subitens: Biblioteca, Favoritos, Pastas, Canais salvos, Descobertas, Adicionados e
  Meus destaques.
- **Configurações com 10 abas.** Três delas (Cobrança, Créditos de uso e Plano de Uso) falam da mesma coisa: cota do
  YouTube e custo de IA. Não existe cobrança, porque o Garimpo é pessoal.
- **Visual herdado de referência externa** (azul #1631a9, Inter) e 8 arquivos CSS (~1.840 linhas) que se sobrepõem.

## 3. Princípios

1. **Uma tela por intenção.** O que hoje é aba diferente vira filtro, ordenação ou modo de exibição da mesma tela.
2. **Menu fixo.** A barra lateral não muda de conteúdo conforme a página.
3. **Busca global no topo.** Um link de canal ou de vídeo abre a análise, e um tema abre o Descobrir.
4. **Vermelho é ação e destaque, não decoração.** Botão principal, item ativo e intensidade de outlier.
5. **Nada some.** Toda rota antiga continua funcionando, por redirecionamento. A extensão depende de várias delas.

## 4. Nova arquitetura de informação

Barra lateral com **5 itens + Configurações** (hoje são ~46):

| Menu | Rota nova | O que reúne |
|------|-----------|-------------|
| **Início** | `/` | Painel de controle, Hoje (`/hoje`), resumo de alertas, outliers do dia, canais que entraram hoje |
| **Descobrir** | `/descobrir` | Abas **Vídeos · Canais · Nichos · Palavras-chave** (detalhe em 4.1) |
| **Canais** | `/canais` | Analisar canal (busca/URL), Análises da base, Rastreador, Comparar canais, página do canal |
| **Biblioteca** | `/biblioteca` | Abas **Salvos · Acompanhando · Histórico** (detalhe em 4.3) |
| **Criar** | `/criar` | Moldes de título, Miniaturas (laboratório, testador, compressor), Transcrição e análise de vídeo, Ferramentas do criador |
| Configurações (rodapé) | `/configuracoes` | 5 abas em vez de 10 (detalhe em 4.5) |

Também ficam na barra lateral os **Atalhos**: as páginas marcadas com estrela (hoje "Favoritos" do menu), até 5.

### 4.1 Descobrir: uma tela, quatro abas

| Hoje | No Descobrir |
|------|--------------|
| Pesquisa → Para você | Aba Vídeos, sem busca digitada: mostra as recomendações |
| Pesquisa → Vídeos / Shorts | Aba Vídeos + filtro **Formato: Longos · Shorts · Todos** |
| Em alta (`/videos`) | Aba Vídeos + ordenação **Em alta** |
| Exceções sem rosto (`/sem-rosto`) | Aba Vídeos + filtro **Sem rosto** |
| Meus destaques (`/meus-outliers`) | Aba Vídeos + filtro **Só canais salvos** |
| Pesquisa de miniaturas | Aba Vídeos + modo de exibição **Grade de capas** |
| Pesquisa → Canais | Aba Canais |
| Canais de formato longo / curto | Aba Canais + filtro **Formato** |
| Canais em tempo real / encerrados | Aba Canais + filtro **Situação: Ativos · Recentes · Encerrados** |
| Achar parecidos | Ação **Achar parecidos** ao selecionar canais (a barra de seleção continua) |
| Visão geral do nicho, Explorar nichos, Niche Decks | Aba Nichos (visão geral no topo, lista e decks abaixo) |
| Recomendações de IA (`/oportunidades`) | Aba Nichos → seção **Oportunidades** |
| Palavras-chave | Aba Palavras-chave |
| Fonte base × YouTube | Seletor **Na minha base · No YouTube** ao lado da busca, com custo de cota visível |

### 4.2 Canais

- Topo: campo **Analisar canal** (nome, @ ou URL).
- Lista da base com os filtros atuais: monetização, nicho, sem rosto, inscritos, outlier etc.
- Ações em lote: **Comparar** (abre `/comparar-canais`), **Achar parecidos** e **Salvar na pasta**.
- **Rastreador** vira o filtro "Acompanhados".
- A página do canal fica com abas **Visão geral · Vídeos · Parecidos · Ganhos**, e os blocos atuais são reorganizados nelas.

### 4.3 Biblioteca

| Aba | Reúne |
|-----|-------|
| **Salvos** | Favoritos (vídeos e canais), Canais salvos e Pastas/coleções. As pastas viram uma lista lateral de filtro |
| **Acompanhando** | Pesquisas acompanhadas e alertas recentes |
| **Histórico** | Histórico de descobertas, Descobertas (`/acharam`), Adicionados (`/entraram`), rodadas do piloto e Qualidade da base |

### 4.4 Criar

Uma página de cartões com 4 ferramentas: Moldes de título, Miniaturas (Laboratório + Testador + compressor),
Transcrição e análise de vídeo, Ferramentas do criador (CSV do Studio, comentários, patrocínio). Cada cartão abre
a ferramenta atual, só com o visual novo.

### 4.5 Configurações: de 10 para 5 abas

| Aba nova | Junta |
|----------|-------|
| **Geral** | Perfil, tema claro/escuro |
| **Uso e cota** | Cobrança (custos de IA), Créditos de uso (cota do YouTube), Plano de Uso (regras), piloto de ampliação da base |
| **Alertas e radar** | Preferências e alertas, Meu radar, Telegram/webhook |
| **IA e ganhos** | IA e modelos (Ollama/OpenRouter), RPM dos ganhos estimados |
| **Integrações** | Extensão (instalar, recursos, diagnóstico), API, MCP/ChatGPT, Segurança (senha) |

"Ajuda" sai das abas e vira link no rodapé da barra lateral.

### 4.6 Barra superior

- **Busca global**: "Cole um canal, vídeo ou tema…". Link de canal abre `/canal/:id` ou a análise. Link de vídeo
  abre a análise do vídeo. Texto abre Descobrir → Vídeos.
- Sino com alertas e tarefas em andamento, que é o comportamento atual.
- Avatar com acesso às Configurações.
- Saem do topo o botão "Instalar extensão" (vai para Integrações e para o Início, enquanto a extensão não estiver
  conectada) e a trilha "ferramenta · grupo · item", que deixa de ser necessária.

## 5. Identidade visual

### 5.1 Paleta (tema claro, padrão)

| Token | Valor | Uso |
|-------|-------|-----|
| `--bg` | `#FFFFFF` | Fundo da página |
| `--surface` | `#FAFAFA` | Barra lateral, áreas secundárias |
| `--line` | `#E4E4E7` | Bordas e divisórias |
| `--text` | `#18181B` | Texto principal |
| `--muted` | `#71717A` | Texto secundário (contraste 4,8:1 no branco) |
| `--red` | `#DC2626` | Botão principal, item ativo, links (contraste 4,8:1 no branco) |
| `--red-hover` | `#B91C1C` | Hover e pressionado |
| `--red-soft` | `#FEF2F2` | Fundo de item ativo, selos leves |
| `--red-line` | `#FECACA` | Borda de destaque |
| `--up` | `#16A34A` | Somente setas de crescimento |
| `--warn` | `#D97706` | Avisos de cota e estimativas |

**Erro × vermelho da marca.** Como a cor principal já é vermelha, as mensagens de erro sempre trazem ícone e
texto explícito, sem depender só da cor.

**Escala de outlier** (selo nas capas e nas tabelas):

| Faixa | Selo |
|-------|------|
| < 2× | cinza |
| 2–5× | `#FEE2E2` com texto vermelho |
| 5–10× | `#DC2626` sólido |
| ≥ 10× | `#991B1B` sólido |

O **tema escuro** continua opcional em Configurações → Geral, com fundo `#0F0F10`, superfície `#18181B` e vermelho `#EF4444`.

### 5.2 Tipografia

- **Poppins** (recomendada) em todo o painel, com os pesos 400, 500, 600 e 700. A alternativa é Montserrat.
- A fonte vem empacotada no próprio painel (pacote `@fontsource`), e não do Google Fonts. Assim o painel local e a
  extensão funcionam sem internet e não fazem chamada externa.
- Escala: título da página 28/600, seção 18/600, corpo 14/400, legenda 12/500.
- Números em tabelas ficam alinhados à direita. Na implementação, conferir se a Poppins tem algarismos tabulares
  (`tnum`); se não tiver, usar Montserrat só nas colunas numéricas.

### 5.3 Componentes

- **Botões**: primário vermelho sólido, secundário com contorno cinza, fantasma. Altura 36 (40 no celular) e raio 10.
- **Cartões**: branco, borda `--line`, raio 14 e sem sombra (sombra só em menus flutuantes).
- **Abas**: sublinhado vermelho de 2 px no ativo.
- **Filtros**: chips com contorno. O chip ativo usa `--red-soft` com borda `--red-line`.
- **Tabelas**: linhas de 52 px, cabeçalho fixo, avatar + nome na primeira coluna.
- **Estados**: carregamento em esqueleto cinza, vazio com uma ação clara, erro com ícone.
- **Logo**: o símbolo de play passa a ter fundo vermelho e seta branca.

## 6. Requisitos

### Funcionais

- **RF1.** Barra lateral fixa com Início, Descobrir, Canais, Biblioteca, Criar, Atalhos e Configurações.
- **RF2.** Busca global que reconhece link de canal, link de vídeo e texto livre.
- **RF3.** Descobrir com 4 abas e filtros que substituem as telas listadas em 4.1. A URL guarda aba, filtros e
  ordenação, como hoje.
- **RF4.** Biblioteca com 3 abas, e Configurações com 5.
- **RF5.** Todas as rotas antigas (`/nicho/*`, `/videos`, `/sem-rosto`, `/meus-outliers`, `/oportunidades`,
  `/salvos`, `/favoritos`, `/pastas`, `/acharam`, `/entraram`, `/acompanhar`, `/cobertura`, `/extensao/*`,
  `/thumbs`, `/transcricao`, `/moldes`, `/ferramentas`, `/descoberta*` e `/configuracoes?secao=…` antigas) redirecionam
  para o destino novo, com os filtros equivalentes.
- **RF6.** Os links que a extensão abre no painel continuam funcionando: `/canal/`, `/comparar-canais`, `/thumbs`,
  `/nicho`, `/extensao`, `/descoberta`, `/biblioteca` e `/configuracoes`.
- **RF7.** Nenhuma funcionalidade removida. A checklist da seção 9 cobre cada item do menu atual.

### Não funcionais

- **RNF1.** Contraste AA (4,5:1) em texto, verificado nos dois temas.
- **RNF2.** Uso confortável a partir de 390 px de largura. No celular, o menu vira gaveta.
- **RNF3.** CSS consolidado: uma camada de tokens e uma de componentes, com o objetivo de cortar sobreposições
  entre os 8 arquivos atuais.
- **RNF4.** Lint, typecheck e toda a suíte de testes verdes. Os testes de rota ganham casos de redirecionamento.
- **RNF5.** Sem dependência externa em tempo de execução para a fonte.

## 7. Fases de entrega

| Fase | Entrega | Risco |
|------|---------|-------|
| F0 | Tokens novos (cores, raio, espaçamento), Poppins empacotada, logo vermelho | Baixo: muda o visual, não a navegação |
| F1 | Shell nova: barra lateral de 5 itens, busca global, redirecionamentos de todas as rotas antigas | Médio |
| F2 | Descobrir unificado (abas e filtros que substituem ~20 telas) | **Alto**: maior volume |
| F3 | Canais e página do canal com abas | Médio |
| F4 | Biblioteca (3 abas) e Criar (cartões) | Médio |
| F5 | Configurações de 10 para 5 abas | Baixo |
| F6 | Extensão: popup e cartões no YouTube na paleta nova (branco/vermelho) | Baixo, opcional |
| F7 | Verificação: varredura de todas as rotas antigas e novas, 390 px, tema escuro, testes, deploy na Vercel com autorização | — |

Cada fase gera um commit próprio e pode ser revisada no painel local antes da seguinte.

## 8. Fora do escopo

- Mudanças no worker, na API, no banco ou nas regras de métricas.
- Funcionalidades novas.
- A volta do Estúdio de vídeo (retirado na 1.58).

## 9. Checklist de cobertura (nada pode sumir)

| Item atual | Destino |
|------------|---------|
| Painel de controle, Hoje | Início |
| Visão geral (nicho), Explorar nichos, Niche Decks, Recomendações de IA | Descobrir → Nichos |
| Canais longo, curto, tempo real e encerrados | Descobrir → Canais + filtros |
| Achar parecidos | Ação em seleção de canais (Descobrir e Canais) e na página do canal |
| Pesquisa de miniaturas | Descobrir → Vídeos → Grade de capas |
| Palavras-chave | Descobrir → Palavras-chave |
| Rastreador de canal | Canais → filtro Acompanhados |
| Exceções sem rosto | Descobrir → Vídeos → filtro Sem rosto |
| Para você, Vídeos, Shorts, Canais (pesquisa) | Descobrir |
| Em alta | Descobrir → Vídeos → ordenação Em alta |
| Pesquisas acompanhadas | Biblioteca → Acompanhando |
| Histórico de descobertas | Biblioteca → Histórico |
| Qualidade da base | Biblioteca → Histórico (seção) |
| Extensão: visão geral | Configurações → Integrações, e Início enquanto a extensão não estiver conectada |
| Análises (`/canais`) | Canais |
| Biblioteca, Favoritos, Pastas, Canais salvos | Biblioteca → Salvos |
| Descobertas, Adicionados | Biblioteca → Histórico |
| Meus destaques | Descobrir → Vídeos → filtro Só canais salvos |
| Moldes de título, Laboratório e Testador de miniaturas, Análise de vídeo, Ferramentas do criador | Criar |
| Análise de canal, Comparar canais | Canais |
| API e MCP, Ferramentas gratuitas | Integrações e Criar |
| 10 abas de Configurações | 5 abas (seção 4.5) |
| Favoritos do menu (estrela) | Atalhos na barra lateral |
| Barra "Achar parecidos" com canais escolhidos | Mantida, restilizada |

## 10. Decisões em aberto

1. **Fonte**: Poppins (recomendada) ou Montserrat.
2. **Tema escuro**: manter como opção (recomendado) ou remover.
3. **Extensão (F6)**: entrar agora ou ficar para depois.
4. **Ordem**: entregar F0 a F7 de uma vez ou revisar a cada fase.

## Anexos

- Maquetes: `docs/prd/maquetes/inicio.png` e `docs/prd/maquetes/descobrir.png` (dados ilustrativos).
