# Cut Clip

Estrutura: código do servidor em `src/` (caminhos centralizados em `src/paths.cjs`), painel em `public/`, scripts em `scripts/`, testes em `tests/`, plano de testes em `docs/PLANO_DE_TESTES.md`. Detalhes no `README.md`.

Para cada melhoria ou correção, documente o plano de testes em `docs/PLANO_DE_TESTES.md` com os cenários, resultados esperados e a validação feita. Use banco temporário para testes que criem ou modifiquem dados. Execute os testes antes de concluir e registre qualquer cenário que ficar sem validação.

Depois de atualizar o Cut Clip, reinicie o servidor local e reabra o aplicativo usando `scripts\Reiniciar_Cut_Clip.ps1` em segundo plano. Faça isso via script, sem usar o Gerenciador de Tarefas ou automatizar cliques. Confirme que o servidor voltou a responder. Se o ambiente impedir a identificação ou o reinício da instância, informe a etapa que ficou bloqueada.
