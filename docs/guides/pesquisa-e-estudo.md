# Descoberta, acompanhamento e estudo no Garimpo

## Um fluxo com cinco áreas

1. **Oportunidades**: escolha idioma e período sem precisar conhecer um nicho. Os grupos vêm dos
   títulos, descrições e classificações da base. Uma hipótese com um canal não vira mercado validado.
   Abra o briefing, estude as referências e guarde ou descarte o tema com uma preferência.
2. **Pesquisa**: busque vídeos, Shorts, canais ou miniaturas. “Descrever o que procuro” transforma
   critérios explícitos em filtros revisáveis, por regras locais. “Comparar canais” usa o mesmo
   período para até quatro canais. “Qualidade da base” mostra fontes, lacunas e revisão com evidência.
3. **Acompanhamento**: salve filtros em Pesquisa → Minhas buscas e clique em Acompanhar. Cada busca
   tem ativação, origem, teto de páginas e histórico próprios. Minha base não usa cota do YouTube;
   a origem YouTube usa a chave e o orçamento de cota configurados. Resultados podem ser salvos.
4. **Biblioteca**: reúna favoritos e canais de pastas, escreva notas, tags e trechos com posição,
   registre procedência e licença informada. Coleções e pastas conservam suas associações originais.
   Gere um briefing da coleção e exporte JSON ou CSV com fontes, filtros e datas.
5. **Criar conteúdo**: guarde título, referência, briefing e roteiro no banco pela Vercel. Nenhum
   desses passos executa geração paga. A referência e o briefing acompanham o projeto até o editor.

## Evidência e cobertura

O diário de avaliações preserva modelo, método, confiança, fonte, data e evidência. Texto não
determina rosto. Capas sustentam uma inferência, não confirmação de apresentador no vídeo.
Uma revisão de rosto com conclusão exige um vídeo da base e posição da amostra. Revisões anteriores
permanecem consultáveis. Metadados de áudio são declarações do YouTube; não equivalem a áudio ouvido.

`npm run worker -- coverage` consulta a cobertura. `--sync-metadata` aproveita somente dados já
armazenados, sem baixar áudio ou chamar IA. A repetição com a mesma evidência não cria novas avaliações.
As classificações antigas permanecem identificadas como legado, sem transformar isso em prova por vídeo.

Oportunidades têm exemplos e contraexemplos, quantidade de canais distintos e qualificados, baseline,
coleta, confiança e limitações. Suporte exige pelo menos dois canais qualificados no recorte. A análise
é lexical local, sem embeddings ou tradução semântica. Semelhantes de vídeos comparam texto; miniaturas
do mesmo tema não são resultados de busca visual. Receita e monetização de terceiros seguem desconhecidas.

## Fila e varredura diária

O cron da Vercel continua em `0 9 * * *`: 6h em Brasília. Antes do radar ele processa a fila de pesquisas
acompanhadas por até 30 segundos e dez jobs. As pendências restantes continuam no banco. Execuções manuais
são enfileiradas e processadas em segundo plano; fechar a aba não apaga o trabalho. O botão Processar fila
agora retoma pendências com um prazo limitado. Também existe `npm run worker -- watch-queue --limit 10`.

Claims são atômicos com lease, tentativas, checkpoints e idempotência. Interrupções podem ser retomadas,
canceladas ou terminar parciais. Páginas e novas tentativas usam o contador de cota compartilhado. Uma falha
preserva referências já encontradas. Encontrado e publicado têm datas diferentes; não são sinônimos.
O histórico informa origem e consumo real registrado por execução. Critérios sem dados suficientes
não são silenciosamente ignorados: as referências são excluídas ou o motivo é registrado como aviso.

## Integrações e dependências

O MCP oferece doze ferramentas de leitura, incluindo oportunidades, cobertura, biblioteca, comparação,
acompanhamentos e semelhança textual. Ele não grava avaliações, inicia coletas ou gera imagens. Clientes
que guardam o catálogo podem precisar atualizar/reconectar o MCP para enxergar as novas ferramentas.

`GET /api/v1/capabilities` descreve a API de leitura versionada. As rotas GET podem ser consultadas
por `/api/v1/` com a autenticação privada do painel, inclusive por um fluxo n8n. Dados e textos de fontes
externas são tratados como material de pesquisa, nunca como instruções de execução.

**Thumbs** inclui histórico de variantes com relação à versão anterior, URL autorizada, briefing e fonte.
Isso não gera uma imagem nem confirma direitos. A geração de imagem e ASR já existentes continuam
dependendo da chave e custo do provedor. Não foi ativada uma nova assinatura ou chamada paga nesta entrega.

**Renderização em nuvem** tem contrato e fila persistida, claim, lease, callback autenticado e teto de gasto.
O runtime de render e o adaptador de upload ainda precisam ser conectados e validados. A interface informa
essa condição, e `cloudRender` permanece falso. O roteiro e planejamento pela web funcionam sem esse worker.
Consulte [o contrato do worker](worker-nuvem.md). A conexão OAuth aos próprios canais e fontes financeiras
de terceiros também continuam dependências externas; não são simulações de receita ou audiência.
