# OpenDraft Desktop

## Executar no macOS

Na raiz do OpenDraft, com Node.js 24.10 ou posterior

```sh
npm ci
npm start
```

O comando compila os recursos do editor com esbuild e abre o Electron. No macOS, o executável de desenvolvimento usa um aplicativo identificado como OpenDraft no cache do próprio checkout. A janela carrega [src/index.html](../src/index.html) do disco. O editor continua em React e TipTap, com módulos JavaScript e JSX.

O processo principal inicia em [src/main.js](../src/main.js). O preload expõe operações nomeadas e limitadas por domínio. Os handlers de janelas, arquivos e sistema vivem em [src/ipc](../src/ipc). A biblioteca vive em [src/data](../src/data). O OpenDraft usa seu próprio identificador, perfil de usuário e armazenamento.

## Compilar

O [package.json](../package.json) reúne a configuração do Electron Builder. Os recursos são compilados em uma pasta temporária antes do empacotamento. O macOS assina o aplicativo local e valida esse pacote antes dos testes.

| Plataforma | Comando | Saída |
| --- | --- | --- |
| macOS Apple Silicon | `npm run dist:mac:arm64:unpacked` | `OpenDraft.app` em uma pasta temporária local |
| macOS Apple Silicon | `npm run dist:mac:arm64:temp` | DMG local em `dist/` |
| Windows x64 | `npm run dist:win:unpacked` | Aplicativo descompactado em `dist/win-unpacked/` |

O comando imprime o caminho gerado. Use `OPENDRAFT_DIST_DIR` para escolher o diretório de destino. Os pacotes locais do macOS usam assinatura ad hoc.

## Dados locais

O perfil do OpenDraft no macOS fica em `~/Library/Application Support/OpenDraft/`. Cada projeto tem um `project.json` em `library/projects/<id>/` e arquivos de histórico próprios. As gravações substituem arquivos completos atomicamente. Anexos, rascunhos de recuperação e arquivos externos vinculados continuam disponíveis pelos recursos do editor.

A primeira abertura importa projetos, versões e anexos das bibliotecas SQLite locais das versões anteriores do Electron ou do Tauri. O importador lê também as transações confirmadas no WAL. O perfil anterior do Electron fornece preferências e rascunhos armazenados na origem local antiga. A importação preserva as origens e exclui credenciais. Consulte [Armazenamento de Projetos](PROJECT_STORAGE.md) para detalhes.

## Validar

```sh
npm run check:architecture
npm test
npm run build:renderer
npm run test:desktop
OPENDRAFT_TEST_APP=/caminho/mac-arm64/OpenDraft.app/Contents/MacOS/OpenDraft npm run test:desktop
```

Os testes abrem janelas reais com perfis temporários. Nos fluxos de arquivos, fornecem uma escolha determinística no diálogo do sistema e exercitam os handlers de IPC. O [workflow Electron Desktop](../.github/workflows/electron.yml) executa os testes a partir do código em macOS e Windows. Consulte o [backlog](../BACKLOG.md) para os contratos de arquitetura e o resultado de cada entrega.
