# Incorporação do editor OpenDraft ao Lino

## Arquitetura do Lino observada

A análise usou o código do Lino no commit [`a55a087d6ce0`](https://github.com/lhgcampos/lino/tree/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c) em modo de leitura.

- O Lino já executa em Electron, com processo principal e preload em CommonJS. Usa React 19 em partes da interface e esbuild para empacotamento. O preload expõe `window.lino` e `window.project` por `contextBridge`, com uma lista de canais autorizados. Um módulo React/TipTap pode ser carregado pelo renderer existente. [`package.json`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/package.json), [`src/main.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/main.js), [`src/preload.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/preload.js), [`src/preload_ipc_allowlist.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/preload_ipc_allowlist.js)
- O Script Manager organiza `packages`, `versions`, `artifacts` e as versões ativas por episódio em `projectMeta.scriptManager`. Versões de consulta FDX registram `scriptIR` e arquivam os bytes originais com SHA-256. Projetos locais guardam o catálogo em `project.json` e as tiras em `strips.json`. [`src/data/scriptManagerModel.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/data/scriptManagerModel.js), [`src/ipc/project_manager/project_screenplay_consultation.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/ipc/project_manager/project_screenplay_consultation.js), [`src/data/projectStore.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/data/projectStore.js)
- O Breakdown opera sobre tiras identificadas por `stripId`. O comando de revisão de roteiro atualiza `strip.scene.script`, `scriptVersionId`, `scriptRevisionSceneId` e o histórico. A comparação local do Lino já distingue renumeração, omissão, reaparecimento e conteúdo ausente de revisões parciais. [`src/ipc/breakdownIO.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/ipc/breakdownIO.js), [`src/ipc/project_manager/project_screenplay_revision.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/ipc/project_manager/project_screenplay_revision.js), [`src/scripts/domain/script_manager/script_manager_version_comparison.mjs`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/scripts/domain/script_manager/script_manager_version_comparison.mjs)
- No modo online, o PostgreSQL guarda snapshots JSONB com uma revisão monotônica e os arquivos de origem em `online_project_screenplay_originals`. A aplicação de uma revisão verifica o comando, usa `requestId` para reexecução e publica alterações de catálogo e de tiras pelos fluxos do Lino. [`src/online/schema.sql`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/online/schema.sql), [`src/online/store_runtime/screenplay_command_persistence.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/online/store_runtime/screenplay_command_persistence.js)

## Interface de incorporação

O ponto de entrada é [`frontend/src/integration/index.ts`](../frontend/src/integration/index.ts). Ele roda dentro do renderer do aplicativo hospedeiro, com TipTap 2. O OpenDraft Electron usa o mesmo conjunto de nós e marcas de [`screenplaySchema.ts`](../frontend/src/editor/screenplaySchema.ts). O aplicativo independente acrescenta sua interface, incluindo os painéis, a paginação de tela e o ciclo de salvamento. Para incorporar o editor, monte o `EditorContent` de TipTap com `createScreenplayExtensions()` e forneça o CSS do editor e os controles visuais necessários. A API não inicializa Electron, banco, sincronização ou roteamento do OpenDraft.

| Operação | Interface | Mapeamento futuro |
| --- | --- | --- |
| Abrir roteiro ou versão | `ScreenplayRepository.read({projectId, scriptId, versionId?})` e `showScreenplay` | Resolver o projeto e a identidade lógica do roteiro pelo catálogo do Lino. Usar a versão selecionada ou a cópia editável. |
| Abrir uma cena | `showScreenplay(editor, payload, {uid})` ou `goToScreenplayScene` | Resolver a tira selecionada para `sceneUid`. O índice de cena, a partir de zero, serve para abrir uma posição de uma versão determinada. |
| Ler e salvar | `readScreenplay(editor, payload)` e `ScreenplayRepository.save` | Armazenar o JSON tipado e seus dados `_` no repositório do Lino. O `revision` é um token opaco de controle de concorrência da cópia editável. |
| Projetar o Breakdown | `inspectScreenplay`, com cabeçalho, número, locação, `INT/EXT`, período, elenco, tomadas e blocos | Mapear os blocos de TipTap para os tipos de `scriptIR` e para `strip.scene.script` pelo fluxo de revisão. Relacionar o UID do OpenDraft à cena do Lino e aos `stripId` existentes, inclusive quando houver mais de uma tira por cena. |
| Consultar e comparar versões | `listVersions` e `compareScreenplayVersions` | Mapear versões arquivadas. Usar as mudanças por cena na revisão do Script Manager e os diffs de parágrafo e palavra para conferência. O Lino continua decidindo a semântica de revisões parciais e publicações. |
| Converter FDX | `importScreenplayFDX` e `exportScreenplayFDX` | Importar a cópia editável com o tipo de letra devolvido pela conversão. Publicar um novo artefato pelo fluxo do Lino e manter arquivados os bytes da origem. |

Exemplo de ciclo editável dentro de um componente do hospedeiro. `repository` pertence ao hospedeiro, que também define quando salvar.

```ts
const editor = useEditor({ extensions: createScreenplayExtensions() })
const draft = useRef<ScreenplaySnapshot | null>(null)

async function open(requestedSceneUid?: string) {
  if (!editor) return
  const next = await repository.read({ projectId, scriptId })
  if (!next) return
  showScreenplay(editor, next.payload, requestedSceneUid ? { uid: requestedSceneUid } : undefined)
  draft.current = next
}

async function save() {
  const current = draft.current
  if (!editor || !current) return
  assignScreenplaySceneIds(editor)
  draft.current = await repository.save({ projectId, scriptId }, {
    ...current,
    payload: readScreenplay(editor, current.payload),
  })
}
```

`showScreenplay` substitui o conteúdo e limpa o undo do documento anterior. Com uma cena solicitada, o retorno indica se conseguiu selecionar a cena. Para abrir a versão arquivada em modo de consulta, monte o editor com `editable: false`. O hospedeiro controla se os recursos de revisão automática serão ativados em `createScreenplayExtensions` e de onde vêm as respectivas configurações.

## Identidades e fidelidade

- `sceneUid` pertence ao JSON do cabeçalho e permanece com a cena durante edição, movimento e renumeração. Atribua UIDs a cenas antigas no primeiro salvamento editável do hospedeiro. A comparação dá prioridade aos UIDs e, para cenas antigas sem UID, tenta números e cabeçalhos únicos. Se os dois lados têm UIDs distintos ou os candidatos continuam ambíguos, aparecem como adição e remoção. As operações de produção do Lino podem tratar esse caso conforme sua política de revisão.
- Preserve o payload completo de OpenDraft para reedição. O FDX transporta elementos, numeração, formatação suportada, elenco, marcações de revisão e metadados reconhecidos pelo conversor. IDs internos de cena e dados exclusivos de OpenDraft, como relações entre personagens e recursos dos painéis, dependem do JSON original. Para consultar o FDX com a mesma representação do Lino, seu leitor de cenas já associa o texto estruturado aos números de produção. [`src/utils/fdxSceneIndex.js`](https://github.com/lhgcampos/lino/blob/a55a087d6ce0f47c3e9a86f46e808b61a8fac67c/src/utils/fdxSceneIndex.js)
- A futura integração pode implementar `ScreenplayRepository` sobre os fluxos existentes de armazenamento e sincronização do Lino. A seleção de cenas e as projeções são locais ao renderer. O hospedeiro gerencia o acesso a anexos, os conflitos de escrita, a revisão e a aplicação de alterações de produção.

## Validação

`npm run test:desktop -- embedding.spec.cjs` monta um editor TipTap no renderer do Electron, abre um FDX, navega por índice e UID e verifica a reimportação do FDX exportado. Os testes em `frontend/src/integration/screenplay.test.ts` cobrem a leitura de cenas, elenco, revisões e comparação de versões.
