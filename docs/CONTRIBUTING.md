# Contribuir para o OpenDraft

Abra uma cópia local seguindo o [guia de execução](INSTALLATION.md). O [backlog](../BACKLOG.md) reúne os contratos do produto e as condições de aprovação de cada entrega.

## Áreas do código

| Arquivo ou diretório | Responsabilidade |
| --- | --- |
| `src/main.js` | Inicialização Electron e montagem dos serviços |
| `src/preload/`, `src/ipc/` | Operações nomeadas entre a interface e o processo principal |
| `src/data/` | Biblioteca e migração local |
| `src/scripts/renderer/` | Interface React e edição TipTap |
| `e2e/` | Testes em janelas reais com perfis temporários |

## Validar alterações

```sh
npm run check:architecture
npm test
npm run build:renderer
npm run test:desktop
```

A suíte de acessibilidade ainda usa uma cópia de teste da interface servida em loopback em um job isolado. O OD-002C transfere os cenários que fazem parte do desktop para o Electron.

Trabalhe em uma entrega por commit. Registre no backlog o resultado dos testes e a revisão da entrega. Em relatos de falha, inclua a plataforma, o comportamento esperado, os passos de reprodução e um roteiro sintético quando necessário.
