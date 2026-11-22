# Extensão Garimpo 0.4.0

O menu da extensão reúne conexão, Pesquisa, Biblioteca e Oportunidades. As
preferências de visualização ficam em **Ajustes no YouTube**. A identidade usa
o mesmo fundo claro e vermelho do painel.

Em um vídeo (incluindo Shorts), use **Salvar vídeo** para enviar a referência
à Biblioteca. É possível escolher uma coleção existente ou digitar uma nova.
O estado **Vídeo salvo** confirma a resposta do servidor. Expandir **Salvar
também o canal** permite guardar o canal como referência. Na página de um
canal há o mesmo controle. Salvar não mede o canal, não duplica a referência
e não gasta quota da API do YouTube. Mudar a coleção habilita **Atualizar coleção**.

**Preparar projeto** leva o título e o vídeo de referência ao Estúdio. O
projeto só é criado depois da revisão no painel. **Comparar canal** pré-seleciona
o canal e permite escolher outro na base. Canais externos precisam ser medidos
para que a comparação disponha de números; só salvar não faz essa coleta.

O botão **Filtros** atua sobre os vídeos já carregados na página. Inclui
60/90 dias, vídeos longos/Shorts, views, inscritos e código do idioma do áudio.
Use `en`, `pt`, `de`, `ru` ou outro código. Há uma opção explícita para incluir
áudio não informado. O idioma vem de `defaultAudioLanguage`, declarado pelo
canal; títulos, país e legendas não são tratados como prova de áudio. O formato
é estimado e vídeos sem duração não passam pelo filtro de longos.

**Dados e evidências** identifica fonte e data de coleta, views/h medidas ou
médias desde a publicação e classificação de apresentador. Hipótese por capas
não é confirmação de ausência de rosto. Valores ausentes permanecem ausentes.
**Mais ferramentas** reúne capa, título, transcrição e modelagem para manter
as ações principais visíveis.

## Conexão

- **Site oficial:** selecione essa opção e conecte com a senha do painel. A
  extensão solicita acesso somente ao domínio oficial. Funciona sem servidor local.
- **Servidor local:** informe a URL e a porta em que você iniciou o Garimpo.
  A senha da nuvem não é enviada ao servidor local.
- **Verificar conexão novamente:** testa o servidor salvo. **Salvar e conectar**
  aplica a configuração selecionada. Pedidos possuem prazo de 20 segundos;
  falhas de senha, permissão, conexão e limite recebem mensagens específicas.

As chaves do YouTube/OpenRouter continuam exclusivamente no servidor. A extensão
não chama modelos de IA nem aumenta o orçamento. O modo gratuito do painel
continua válido para os projetos preparados por ela.

## Instalar ou atualizar

Baixe `/garimpo-extension.zip` pelo painel em **Configurações → Integrações →
Extensão**. Extraia os arquivos, abra `chrome://extensions`, habilite o modo de
desenvolvedor e use **Carregar sem compactação** na pasta com `manifest.json`.
Para desenvolvimento, `npm run ext:build` gera `apps/extension/dist` e o ZIP.

Se essa pasta já está instalada no Chrome, clique em **Recarregar** no cartão
do Garimpo e depois atualize as abas do YouTube. O menu deve exibir **0.4.0**.
Uma versão antiga da API é identificada no menu; prefira o site oficial atualizado.

O build copia somente scripts, CSS, ícones e fontes da pasta `dist` para o ZIP.
Não inclui `.env`, senhas ou chaves. Não há permissões novas nessa atualização.
