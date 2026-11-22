# Cobertura e evidências — backend da fase A

Status: InProgress

## Escopo e aceite

- [ ] Migration exclusiva `20261124000004_channel_assessments.sql`, aditiva, sem resetar dados.
- [ ] Avaliações persistidas por canal/atributo com fonte, método, modelo, data, confiança e referências.
- [ ] Texto não determina rosto; capas são inferência e não análise de vídeo. Idioma depende de metadados identificados.
- [ ] Revisão manual com motivo, histórico preservado e liberação explícita da correção.
- [ ] GET `/api/coverage`, GET `/api/assessments`, POST `/api/assessments/manual`, sem serviços externos.
- [ ] Cobertura por idioma, faceless, nicho, datas e lacunas, com desconhecidos e legado explícitos.
- [ ] Testes focados, lint e tipos. Sem deploy, git, alteração de UI, `app.ts`, `core/api.ts` ou migrations alheias.

## Referência

`docs/research/nexlev-2026-11-18/diagnostico.md`, fase A. Não executar classificações pagas nem novas coletas. A conexão das rotas ao aplicativo fica com o integrador.

## Arquivos

Atualizar ao concluir.

## Validação

Pendente.
