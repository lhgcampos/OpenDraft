# OpenDraft Desktop em Electron

## Executar e compilar

A partir da raiz do repositório, com Node.js 24.10 ou posterior:

```sh
npm ci
npm run bootstrap
npm start
```

`npm start` compila o frontend com as opções do desktop e abre a janela nativa. O desenvolvimento usa Node.js e npm. O aplicativo distribuído já inclui o runtime e abre diretamente pelo sistema operacional.

| Plataforma | Comando | Saída |
| --- | --- | --- |
| macOS Apple Silicon | `npm run build:mac` | `dist/OpenDraft-2.18.0-mac-arm64.zip` |
| Windows x64 | `npm run build:win` | Instalador NSIS em `dist/` |

Para instalar no macOS, extraia o ZIP e mova `OpenDraft.app` para Aplicativos. Os pacotes deste branch usam assinatura ad hoc no macOS. A distribuição pública com notarização requer um certificado Developer ID e credenciais Apple. O [workflow Electron Desktop](../.github/workflows/electron.yml) testa o aplicativo e gera artefatos por plataforma no GitHub Actions, sem criar releases.

A versão do desktop e do frontend vem de [package.json](../package.json). Os comandos `build:mac` e `build:win` compilam e empacotam o frontend em uma pasta temporária local e copiam o arquivo final para `dist/`. Isso também evita que o File Provider do macOS adicione metadados aos binários durante a assinatura. [Referência da Apple sobre assinatura e atributos de arquivo](https://developer.apple.com/library/archive/qa/qa1940/_index.html).

## Dados locais

Na primeira abertura, a migração copia a biblioteca SQLite do Tauri, inclusive transações já confirmadas no WAL, e replica as pastas de imagens, recuperação de arquivos e armazenamento alternativo. O destino é a subpasta `library` no perfil do Electron. O SQLite usa o mesmo esquema dos roteiros, projetos, versões e anexos. As migrações de esquema, os check-ins e a restauração de versões usam transações. A origem permanece disponível no perfil anterior.

| Sistema | Perfil Electron | Origem do SQLite anterior |
| --- | --- | --- |
| macOS | `~/Library/Application Support/OpenDraft/` | `~/Library/Application Support/com.proteus.opendraft/opendraft.db` |
| Windows | `%APPDATA%\OpenDraft\` | `%APPDATA%\com.proteus.opendraft\opendraft.db` |
| Linux | `${XDG_CONFIG_HOME:-~/.config}/OpenDraft/` | `${XDG_CONFIG_HOME:-~/.config}/com.proteus.opendraft/opendraft.db` |

Preferências e rascunhos que existiam somente no armazenamento do WebView do Tauri precisam ser recriados ou recuperados no aplicativo anterior. Em um projeto já vinculado a arquivos externos, selecione de novo o arquivo ou a pasta no Electron para conceder acesso. Para copiar dados entre instalações, exporte roteiros em `.odraft` ou use Arquivo → Backups. Os originais preservados ao sobrescrever arquivos ficam em Arquivo → Recuperar arquivo original.

## Funcionalidades e escopo

| Área | Recursos desta migração |
| --- | --- |
| Escrita | TipTap, formatação e modelos, roteiros e tratamentos, formatos TV, rádio e audiovisual, paginação, atalhos, temas, idiomas, corretor local e manual integrado |
| Navegação e planejamento | Navegador, cartões, Beat Board, personagens e locais, painel de marcações, notas, imagens, pesquisa, múltiplas janelas e painéis destacáveis |
| Produção | Numeração e bloqueio de cenas, numeração de elementos, bloqueio de páginas, revisões, páginas selecionadas, relatórios, cronograma e pacote de submissão |
| Arquivos | Importação e exportação FDX, Fountain, PDF, DOCX, Fade In e OpenDraft nas modalidades já oferecidas pelo editor, além de importadores Highland, WriterDuet, Celtx, OSF, texto e rotinas AV. PDF é um formato de página final. A importação reconstrói a estrutura por heurísticas, e a fidelidade depende do PDF original. |
| Persistência | Biblioteca e projetos locais, arquivos vinculados, autosave, recuperação de rascunhos, backups e restauração, histórico e comparação de versões |
| Rede | Contas, nuvem, sincronização, sessões colaborativas, cópias compartilhadas, consultas de IA, atualizações e complementos remotos ficam indisponíveis no desktop. A edição e os arquivos funcionam localmente. Um clique em um link externo abre o navegador do sistema. |
| Áudio | A leitura de mesa usa as vozes locais do sistema quando disponíveis. Modelos de voz e ditado que dependem de download ou serviços externos ficam indisponíveis. O ditado nativo do Tauri e os builds de lojas móveis ficam no histórico. |

A matriz de pacotes cobre Apple Silicon e Windows x64. Os builds legados Tauri para Intel, Linux e lojas móveis estão no histórico Git. O pacote desktop usa React/TipTap, os conversores locais em TypeScript e serviços Electron de arquivos, janelas, permissões e SQLite. Para incorporar o editor em outro host, consulte [Integração com o Lino](lino-integration.md).

## Validar

```sh
npm test
npm run build:renderer
npm run test:desktop
ditto -x -k dist/OpenDraft-2.18.0-mac-arm64.zip /tmp/opendraft-validacao
OPENDRAFT_TEST_APP=/tmp/opendraft-validacao/OpenDraft.app/Contents/MacOS/OpenDraft npm run test:desktop
```

Os testes desktop usam janelas reais, perfis temporários e arquivos sintéticos. Quando precisam abrir ou salvar, fornecem uma seleção determinística no diálogo do SO e exercitam o IPC real. As janelas de teste pedem para abrir em segundo plano. O comportamento do aplicativo e o resultado dos testes da migração estão registrados em [Validação do Electron](electron-validation.md).
