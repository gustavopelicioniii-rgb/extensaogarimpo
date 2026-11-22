# Cobertura e evidências — backend da fase A

Status: InReview

## Escopo e aceite

- [x] Migration exclusiva `20261124000004_channel_assessments.sql`, aditiva, sem resetar dados.
- [x] Avaliações persistidas por canal/atributo com fonte, método, modelo, data, confiança e referências.
- [x] Texto não determina rosto; capas são inferência e não análise de vídeo. Idioma depende de metadados identificados.
- [x] Revisão manual com motivo, histórico preservado e liberação explícita da correção.
- [x] GET `/api/coverage`, GET `/api/assessments`, POST `/api/assessments/manual`, sem serviços externos.
- [x] Cobertura por idioma, faceless, nicho, datas e lacunas, com desconhecidos e legado explícitos.
- [x] Testes focados, lint e tipos. Sem deploy, git, alteração de UI, `app.ts`, `core/api.ts` ou migrations alheias.

## Referência

`docs/research/nexlev-2026-11-18/diagnostico.md`, fase A. Não executar classificações pagas nem novas coletas. A conexão das rotas ao aplicativo fica com o integrador.

## Arquivos

Atualizar ao concluir.

## Validação

Pendente.

## Revisão 22/11/2026

Rotas `/api/coverage`, `/api/assessments` e `/api/assessments/manual` em `apps/worker/src/server/coverage.ts`, registradas no app; regras do esquema em `apps/worker/src/db/assessment-repo.ts`. `apps/worker/test/coverage.test.ts`: 12 testes verdes.

## Arquivos (levantados)

- `supabase/migrations/20261124000004_channel_assessments.sql`
- `apps/worker/src/db/assessment-repo.ts`, `apps/worker/src/server/coverage.ts`, `apps/worker/src/jobs/metadata-assessments.ts`
- `apps/worker/test/coverage.test.ts`
