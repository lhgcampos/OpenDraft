# Validação do OpenDraft Desktop

Validação local em macOS Apple Silicon, em 11 de dezembro de 2026.

| Verificação | Resultado |
| --- | --- |
| `npm start` | Abriu o editor em uma janela Electron carregada de `src/index.html` |
| `npm test` | 4.920 testes JavaScript passaram |
| E2E a partir do código | 13 testes headed passaram |
| E2E do aplicativo macOS empacotado | Os mesmos 13 testes headed passaram no `.app` assinado localmente |
| Biblioteca local | Criação, autosave e reabertura de projetos JSON, com migração de uma biblioteca SQLite preservando o arquivo anterior |
| Roteiro longo | 145 cenas e 90 páginas. Exportação e reabertura de FDX e PDF, exportação Fountain e preservação da cena 145A |
| Teleplay | 72 cenas e 48 páginas, com Navegador destacável, personagens e Beat Board |
| Arquivos do projeto | Prévia e exclusão de anexo de texto após reiniciar, navegação em PDF anexo, download do PDF original e reprodução com busca de posição em WAV |
| Recuperação | Rascunho recuperado após uma falha do renderer, comparação de checkpoints e restauração de backup |
| Uso offline | Editor, manual integrado, mudança de idioma e janelas adicionais foram exercitados offline |

Os testes headed usam perfis isolados e janelas reais. Os únicos diálogos substituídos por respostas de teste são os seletores de arquivos do sistema. A interface e o IPC executam os fluxos de abertura, gravação e restauração.

O ditado por microfone continua indisponível no perfil desktop offline, como na versão Electron anterior. O motor de reconhecimento do ditado depende de um modelo remoto. A reprodução de anexos de áudio e a enumeração das vozes locais do macOS passaram em janela real.

O OpenDraft mantém o Electron 45.7.0 já usado no fork. Os comandos de execução, build e validação estão no [guia desktop](desktop-build.md). Os detalhes da biblioteca e dos arquivos vinculados estão em [Armazenamento de Projetos](PROJECT_STORAGE.md).
