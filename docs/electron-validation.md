# Validação da migração Electron

Versão do aplicativo 2.18.0. Os cenários usam roteiros sintéticos e um perfil descartável. A comparação de desempenho é uma medição local do tempo de abertura, incluindo o inicializador de teste.

| Cenário | Verificação em janelas reais |
| --- | --- |
| Escrita e SQLite | Criação de projeto, salvamento por atalho, edição seguida de fechamento nativo e reabertura do roteiro após reinício. |
| Roteiro de longa-metragem | 145 cenas e 90 páginas. Exportação para FDX, Fountain e PDF, 90 páginas no PDF, nó de cena `145A` preservado mesmo com numeração oculta no editor e reimportação de FDX e PDF. Abertura do FDX em cerca de 1,8 s. |
| Episódio de série | 72 cenas, seis atos e 48 páginas. Abertura em cerca de 1,5 s, navegação até uma cena, janela destacada do navegador, edição de ficha de personagem e abertura do Beat Board. |
| Histórico e segurança de dados | Duas versões com diferença visível, marca de revisão preservada, backup escrito em pasta escolhida pelo aplicativo e restauração como novo roteiro. Recuperação de outro rascunho após queda forçada do renderer. |
| Operação offline | Abertura de uma segunda janela com a rede desativada, edição offline, tentativas HTTP bloqueadas e nenhum pedido HTTP(S) durante a leitura do manual local e a troca de idioma. |
| Host incorporado | TipTap montado no renderer, navegação por índice e UID, projeção de cenas e round-trip FDX com numeração, tipografia, elenco, tags e revisões. |

`npm test` passou com 5.159 testes do frontend e cinco do serviço nativo. A execução headed a partir do código passou com oito testes.

O teste de migração cria um banco antigo com páginas no WAL, copia a biblioteca e confirma que os dados e anexos permanecem disponíveis. Os testes do serviço nativo também verificam isolamento de caminhos, escrita atômica, recuperação de originais, anexos binários e rollback entre janelas.

Comandos: `npm test`, `npm run test:desktop` e `npm start`. Os testes headed sobem suas próprias janelas Electron. Consulte [Desktop em Electron](desktop-build.md) para reproduzir a validação com o pacote extraído.
