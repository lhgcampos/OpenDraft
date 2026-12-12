# OpenDraft

OpenDraft é um editor de roteiros desktop para macOS e Windows. O aplicativo funciona offline, usa Electron e TipTap e mantém seu próprio perfil local.

## Executar

Na raiz do repositório, com Node.js 24.10 ou superior

```sh
npm ci
npm start
```

O comando compila a interface e abre a janela do editor. O manual acompanha o aplicativo e pode ser aberto pelo menu de ajuda.

## Desenvolvimento

- [Backlog](BACKLOG.md) com os contratos do produto, a ordem das entregas e seus resultados.
- [Guia do desktop](docs/desktop-build.md) com informações sobre armazenamento, migração e validação.
- [Contribuição](docs/CONTRIBUTING.md) com o fluxo de trabalho e execução dos testes.

A migração para FDX como formato nativo está registrada no backlog. A versão atual importa e exporta FDX e guarda projetos na biblioteca local do OpenDraft.

## Licença

OpenDraft é distribuído sob a [licença MIT](LICENSE). O projeto original foi desenvolvido por roteiristas e engenheiros da [Proteus Technologies](https://github.com/Proteus-Technologies-Private-Limited).
