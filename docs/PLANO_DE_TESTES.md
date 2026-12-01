# Plano de testes do Cut Clip

## Enquadramento e legendas da preparação automática

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Reavaliar os cortes recentes do Xarola_ que saíram em quadro inteiro | A detecção identifica a webcam pequena e escura na gravação, com base em vários quadros. | Passou nos cinco cortes que saíram em quadro inteiro (-29, -27, -25, -24 e -23), com arquivos auxiliares temporários. |
| Renderizar um corte real com webcam e áudio | O MP4 fica em 1080 × 1920, com webcam em cima, gameplay preenchendo a parte de baixo, faixa de título e legendas curtas sincronizadas. A webcam não se repete no gameplay. | Passou em uma nova exportação de -29, com 63,8 s e áudio, fora da pasta dos cortes originais. Foram conferidos quadros do MP4, resolução, áudio e eventos de legenda sem marcadores internos do Whisper. |
| Renderizar um vídeo sem webcam com um SRT importado | O quadro completo é preservado sobre fundo desfocado. As legendas são gravadas no MP4 e o SRT completo fica disponível. | Passou em uma gravação de teste sem webcam, com MP4 final de 62 s em 1080 × 1920. |
| Cortar uma abertura com silêncio e preservar a duração mínima | A captura automática começa mais perto da fala sem ficar abaixo de 61 s. A seleção para gravações importadas preserva a margem anterior. | Passou em teste automatizado. |
| Reiniciar o Cut Clip e conferir a reabertura | O script roda em segundo plano e confirma a resposta do servidor e a abertura da janela. | O script atingiu o tempo limite. O ambiente bloqueou a conexão à porta local. A reabertura na sessão do usuário ficou sem confirmação. |

## Fechar o aplicativo e o servidor pelo menu lateral

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Clicar uma vez em **Fechar Cut Clip** | O painel pede o encerramento e fecha a janela após a resposta de aceitação. | Passou com painel simulado, API real e SQLite temporário. |
| Repetir o comando e enviar de outra origem | O servidor executa uma vez e recusa origens diferentes, requisições sem origem e comandos inválidos. | Passou com callback de encerramento simulado e SQLite temporário. |
| Identificar a janela nativa a fechar quando o navegador impede o fechamento direto | O script pede o fechamento da janela do Cut Clip pertencente ao perfil próprio, mantendo outras janelas do navegador e outros processos abertos. | Passou com processos e janelas simulados em PowerShell. |
| Reabrir o aplicativo por script e conferir o clique real | O servidor responde em `/api/health`, a janela reabre e o botão encerra os dois. | O script rodou em segundo plano e atingiu o tempo limite. A confirmação do servidor e o clique na janela real ficaram pendentes. |

## Atividade de chat dos canais de Nichos

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Consultar o histórico do Xarola_ na Twitch | A API retorna as 32 janelas recentes do próprio canal com contagens de mensagens. | Passou com o histórico do canal lido do banco original em modo somente leitura e validado pela API em SQLite temporário. |
| Mudar de live antes de chegar a primeira janela | O Monitoramento mantém a última atividade registrada identificada pela data. Quando a primeira janela nova chega, o gráfico passa a mostrar a live atual. | Passou com dois canais simultâneos, troca de transmissão simulada e SQLite temporário. |
| Reabrir o painel depois de selecionar um canal | O Monitoramento volta ao canal escolhido e exibe o gráfico dele. | Passou com uma segunda instância do painel e preferência local simulada. |
| Reiniciar e abrir a tela no Windows do usuário | A instância responde em `/api/health` e a janela exibe a atividade do canal. | O script executou em segundo plano e atingiu o tempo limite. Não houve confirmação da reabertura nem do gráfico numa live real. |

## Abertura do painel e criação de nichos

Execute na pasta do projeto:

```powershell
.\.runtime\node.exe --test .\tests\panel-niches.test.cjs
```

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Abrir o painel com o servidor atual | A tela de monitoramento abre e inicia as consultas periódicas. | Passou em teste automatizado com as rotas do servidor atual. |
| Criar o nicho GTA VI, adicionar um canal de cada plataforma e reabrir o banco | O nicho aparece após salvar. O servidor recupera o perfil e os canais de Twitch, Kick e YouTube. | Passou em teste automatizado com SQLite temporário. |
| Criar um nicho com nome vazio ou tentar duplicar GTA VI | O formulário recebe uma mensagem de validação e o banco mantém um único nicho. | Passou em teste automatizado. |
| Abrir com servidor antigo que só tem a rota de monitoramento da Twitch | O painel abre, a ação de desconectar usa a rota da Twitch e a página de nichos orienta a reiniciar. Uma tentativa de salvar em formulário já aberto recebe a mesma orientação. | Passou em teste automatizado com respostas 404 simuladas. |
| Recuperar uma falha temporária ao abrir | O painel oferece o botão Tentar novamente, faz uma nova tentativa automática após cinco segundos e inicia as consultas uma única vez. | Passou em teste automatizado nos dois caminhos. |
| Reiniciar na sessão do Windows | O script roda em segundo plano. A instância da pasta responde em `/api/health` e `/api/niches`, e a janela do Cut Clip é identificada. | Bloqueado neste ambiente. A conexão pela interface local retornou `EACCES`. |

Os testes automatizados simulam o navegador e enviam requisições aos manipuladores reais da API sem abrir portas. Os canais cadastrados durante o teste usam um banco isolado. A conexão com chats e transmissões reais fica fora deste teste.

## Integração de Nichos com Monitoramento

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Abrir Monitoramento com canais de Kick e YouTube já conectados em Nichos | Ambos aparecem em **Fonte**. Sem uma fonte escolhida, o painel abre o primeiro canal ativo e mostra os estados do chat e da captura sem pedir credenciais. | Passou com SQLite temporário e monitores simulados. |
| Abrir outro canal pelo botão **Ver no monitoramento** e receber novas janelas | O canal selecionado mantém a própria contagem e o total de cortes. A atualização do chat preserva a seleção. | Passou com canais simultâneos, contagens diferentes e uma janela adicional. |
| Desconectar um canal por Nichos enquanto ele está selecionado em Monitoramento | O status muda para **Desconectado**. A navegação entre telas mantém uma única conexão por canal. | Passou com rotas reais, SQLite temporário e contagem de inicializações dos monitores. |
| Reabrir o Cut Clip por script e validar uma transmissão real | O servidor responde, a janela abre e o canal conectado mostra o chat e a captura reais. | O script executou em segundo plano e atingiu o tempo limite. O ambiente recusou conexões locais com `EACCES`, inclusive em uma porta de teste. A resposta do servidor, a janela e a transmissão real ficaram sem confirmação. |

## Diagnóstico do HTTP 502 da Kick

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Consultar a saúde, omitir a chave do receptor ou receber HTTP 401 da Kick no OAuth | A saúde responde 204. A chave ausente recebe 401. O 401 do OAuth gera diagnóstico de Client ID ou Client Secret, sem retornar segredos. | Passou com o receptor e o monitor reais e respostas simuladas da Kick. |
| Receber HTTP 502 do túnel ou de um receptor de versão anterior | O painel diferencia falha de acesso ao receptor de erro do receptor ao consultar a Kick. | Passou com respostas de texto e JSON. |
| Consultar um canal ausente, tentar inscrever o chat sem sucesso e repetir com a inscrição válida | O receptor distingue canal ausente de inscrição recusada e volta a entregar o estado do canal após uma resposta válida. | Passou com respostas simuladas da Kick. |
| Reiniciar em segundo plano e validar o receptor real | O script confirma a reabertura. O endereço público e o receptor do usuário respondem pela rota `/health`. | O script atingiu o tempo limite. O ambiente bloqueou a conexão local e o endereço público ficou inacessível a partir daqui. A causa do 502 real ainda precisa ser confirmada. |

## Inicialização automática da Kick no Windows

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Abrir sem configuração e salvar as credenciais no painel | Abrir sem iniciar o receptor. Após configurar, preparar o receptor na porta 8080 e guardar as credenciais e a chave com a proteção do Windows. | Passou com DPAPI real, arquivo temporário e ouvintes simulados. |
| Receber a URL do túnel, reabrir e configurar um túnel fixo | O painel disponibiliza o webhook após o registro do túnel. A chave do receptor é reutilizada e o túnel fixo publica o endereço configurado. | Passou com eventos simulados do Cloudflare e arquivo temporário cifrado. |
| Conectar um canal de Nichos com o receptor local e reabrir o banco | A API usa a chave internamente, restaura a seleção salva após configurar o receptor e respeita uma desconexão explícita. | Passou com a API real, SQLite temporário e monitores simulados. |
| Iniciar o receptor pelo script auxiliar e repetir com a porta ocupada | O script confirma a abertura da porta e exibe um diagnóstico ao tentar iniciar outra instância nela. | Passou com um processo Node real, porta temporária e credenciais de teste. |
| Reiniciar o servidor e reabrir o Cut Clip do usuário com a Kick configurada | O script confirma a reabertura. O tunnel responde e entrega eventos reais ao canal já conectado. | O script rodou em segundo plano e atingiu o tempo limite. As conexões locais foram recusadas pelo ambiente. A reabertura, o Cloudflare real e a entrega de eventos reais ficaram sem confirmação. |

## Reorganização das pastas do projeto

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Carregar todos os módulos de `src/` depois da mudança de pastas | Todos os `require` resolvem sem erro. | Passou com os 13 módulos de `src/` carregados pelo Node da `.runtime`. |
| Rodar a suíte automatizada | Mesmo resultado de antes da reorganização. | Passou: 16 de 16, igual à execução anterior à mudança. |
| Abrir pelo `CutClip.exe` recompilado | O launcher encontra `src\server.cjs`, o servidor responde em `/api/health` com o mesmo workspace e a janela abre. | Passou via `scripts\Reiniciar_Cut_Clip.ps1` em segundo plano: servidor em 4173, API de nichos respondendo e janela aberta. |
| Servir os arquivos do painel a partir de `public/` | `/`, `/app.js`, `/detector.js`, `/editor.js`, `/styles.css` e `/cut-clip.ico` respondem 200. | Passou no servidor reiniciado. |
| Rodar `scripts\Configurar_Captura_Twitch.cmd`, `scripts\Abrir_Cut_Clip.cmd` e `scripts\Iniciar_Receptor_Kick.ps1` | Os scripts encontram `.runtime` e os arquivos em `src/`. | Sem validação: os caminhos foram revisados no código, mas os scripts não foram executados. |
| Captura, preparação e Kick em uma live real | Buffer, renderização e receptor usam `.runtime` e `dados` na raiz. | Sem validação numa live real. |

## Tela de Credenciais

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Salvar um token com prefixo `oauth:`, reabrir o cofre e remover | O arquivo não contém o token em texto. O resumo mostra só os quatro últimos caracteres. A reabertura lê o mesmo valor e a remoção apaga. | Passou com proteção simulada em pasta temporária. |
| Gravar e ler com a proteção real do Windows | O arquivo cifrado não contém o token e outra instância lê o valor. | Passou com DPAPI real em pasta temporária. |
| Rejeitar valores inválidos | Token curto e endereço de receptor com caminho são recusados. | Passou em teste automatizado. |
| Revelar sem origem e de outra origem | A API recusa com 403. O resumo nunca traz o valor completo. | Passou com a API real e SQLite temporário. |
| Conectar a Twitch com o campo em branco, depois com outro token e Salvar em Credenciais | O monitor recebe o token salvo; em seguida, o novo token, que substitui o salvo. Sem token salvo, a API pede para salvar em Credenciais. | Passou com monitor simulado e SQLite temporário. |
| Conectar canais pendentes de um nicho sem digitar credenciais | O canal da Twitch conecta com o token salvo. | Passou com monitor simulado e SQLite temporário. |
| Abrir a tela Credenciais no app reiniciado | A página lista Twitch, YouTube, Kick externa e Kick local. O diálogo Adicionar abre e fecha. O console fica sem erros. | Passou no navegador embutido após reiniciar via script. Nenhum valor real foi salvo durante a verificação. |
| Clicar no ícone ? de uma credencial | Abre um tutorial curto com passos, comandos copiáveis e link oficial. Copiar coloca o comando na área de transferência. | Passou no navegador embutido: o tutorial do token da Twitch abriu com 4 comandos e Copiar gravou `twitch token -u -s user:read:chat`. Comandos conferidos na documentação da Twitch CLI e nos scripts do projeto. |
| Mostrar, Copiar e Alterar com credenciais reais do usuário | Os botões revelam, copiam para a área de transferência e substituem o valor. | Sem validação no app real, para não gravar valores de teste no cofre do usuário. Coberto pelos testes da API. |

## Visão geral e painel de nichos

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Criar um nicho pelo painel | O painel abre direto em `#niches/<id>` com o nome do nicho e o link "Todos os nichos". A visão geral lista o cartão com "Abrir nicho". | Passou com painel simulado, API real e SQLite temporário. |
| Visão geral com dois canais ao vivo | O cartão mostra "2 ao vivo", o link para o nicho e os indicadores "Canais ao vivo 2 de 2" e mensagens por 10 s. | Passou com monitores simulados de Kick e YouTube. |
| Painel do nicho | Cada canal aparece em um cartão com estado, prévia, atividade do chat e métricas. A soma de mensagens por 10 s é 49 (42 + 7). | Passou com monitores simulados. |
| Filtrar por um estado sem canais | O filtro volta para "Todos". | Passou em teste automatizado. |
| Abrir o app reiniciado com os nichos reais | A visão geral mostra GTA VI com 3 canais, 14 picos e 12 para revisar. O clique abre o painel com os cartões de alanzoka, coringa e xarola_. Em 375 px de largura não há rolagem horizontal. | Passou no navegador embutido após reiniciar via script. |
| Miniatura e espectadores de uma live real | O cartão ao vivo mostra a imagem da Twitch ou do YouTube, o tempo no ar e os espectadores. | Sem validação: nenhum canal estava ao vivo e conectado durante a verificação. A Kick não envia miniatura nem espectadores ao receptor atual. |

## Análise do momento: chat, áudio e atraso por canal

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Janela com bot, comando, repetição e um usuário enviando 6 mensagens | Conta 5 mensagens, 3 pessoas e 4 reações. Sem autor, não informa pessoas. | Passou em teste automatizado. |
| Detector com contagens simples, menos de 8 mensagens e flood de 5 pessoas | Contagens simples continuam aceitas; os outros dois casos não viram pico. | Passou em teste automatizado. |
| Dois picos iguais em volume, um com reações | O pico com reações recebe nota maior e registra pessoas, amplitude e reações. | Passou em teste automatizado. |
| Áudio sintético com subida de 20 dB 12 s antes do chat | O pico é localizado entre 132 e 134,5 s e o FFmpeg recebe `-ss 100 -t 45`. Áudio plano não ajusta. | Passou em teste automatizado. |
| Ajuste do momento | Com pico claro, o centro muda para o áudio; sem pico ou sem áudio, mantém a estimativa. | Passou em teste automatizado. |
| Calibração do atraso | As 3 primeiras capturas usam 12 s; a quarta usa a mediana medida (10 s). Outro canal continua em 12 s. | Passou com SQLite temporário e captura simulada. |
| Pico de áudio em capturas reais do buffer | O filtro do FFmpeg devolve o volume a cada 0,5 s e encontra o pico. | Passou nas 5 capturas mais recentes de `dados\preparacao`, com ganhos de 9,6 a 18,6 dB e atrasos medidos de 9 a 24 s, só com leitura dos arquivos. |
| Receptor da Kick contando pessoas e reações a partir do webhook real | A resposta `/monitor` inclui `signals` por janela. | Sem validação: o teste exigiria a assinatura real da Kick. A resposta continua compatível com monitores antigos. |
| Live real com o detector novo | Menos picos falsos e cortes centrados no lance. | Sem validação numa live real. |

## Risadas no chat e reconexão após reinício

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Risada do alanzoka às 14:21:53 que não virou pico | Com a referência retomada das janelas anteriores da mesma live, 100 mensagens de 87 pessoas viram pico logo após reconectar. | Reproduzido com as janelas reais em teste automatizado; passou. Causa: o detector exigia 8 janelas novas após reconectar. |
| Formas de risada | kkk, kjkj, ksks, hahaha, huehue, rsrs, KEKW, LULW, emotes com prefixo do canal (alanzoLUL), emotes da Kick e emojis de risada contam como risada. Frases comuns, "azul" e "lulu" não contam. | Passou em teste automatizado. |
| Onda de risadas em chat grande sem 3x de volume | Vira pico pelo gatilho de reações quando muitas pessoas reagem; poucas pessoas rindo não. | Passou em teste automatizado. |
| Reabrir o servidor com canais conectados | Só os canais que estavam conectados voltam, com as credenciais salvas. | Passou com API real, SQLite temporário e monitor simulado. |
| Live real do alanzoka após reiniciar | Canal conectado e janelas com pessoas, reações e risadas. | Passou: janelas de 14:27 com até 22 risadas de 23 pessoas. Nenhuma onda grande o suficiente para virar pico ocorreu durante a verificação. |

## Gancho na tela no formato dos cortes virais

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Fala com polícia e tiro em GTA 6 | Gancho amarelo "QUANDO ALGUÉM TE / PERGUNTAR O QUE É GTA 6" com "(MANDE ESSE CLIPE PRA ELE)", também usado no título. | Passou em teste automatizado. |
| Fala explicativa ("a curiosidade", "o motivo") | Pergunta "Você sabia disso sobre o GTA 5?" na caixa vermelha. | Passou em teste automatizado. |
| Chat com 60% de risadas e fala neutra | "O chat não aguentou de rir". | Passou em teste automatizado. |
| Só uma palavra de evidência | Título sem gancho; na tela, "Espera até o final". | Passou em teste automatizado. |
| Duração na tela | Perguntas ficam até o fim; afirmações até 1,5 s depois do momento, com no mínimo 10 s. | Passou em teste automatizado. |
| Renderizar um corte real (-34) em pasta temporária | Gancho visível desde o primeiro quadro, abaixo da webcam, e saindo depois do momento. | Passou: "ESPERA ATÉ O FINAL" visível em 0 s e 10 s e ausente em 20,6 s; os dois estilos conferidos sobre um quadro real. O corte original não foi alterado. |

## Duas versões por corte: curta (Shorts) e longa (TikTok)

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Escolher o trecho curto | Começa cerca de 12 s antes do momento numa pausa de fala (ou no gancho falado) e termina na primeira frase completa depois do momento, entre 25 e 45 s. | Passou em teste automatizado (29,65 a 58,3 s). |
| Sem transcrição ou gravação curta | Sem falas, usa 12 s antes e 30 s de duração; abaixo de 25 s disponíveis, não gera a curta. | Passou em teste automatizado. |
| Falha na versão curta | A longa continua sendo entregue e a revisão mostra o motivo. | Coberto pelo código (try/catch); sem teste dedicado. |
| Renderizar o corte real -34 em pasta temporária | `clipe.mp4` com 62,8 s e `curto.mp4` com 26,6 s, 1080 x 1920 com áudio, gancho até 13,5 s na curta. | Passou; o corte original não foi alterado. |
| Revisão com as duas versões | Abas Curta e Longa; YouTube e Instagram abrem a curta, TikTok abre a longa; botões de download separados. | Sem validação no app: nenhum corte novo ficou pronto durante a verificação. |

## Correção: picos verdes sem corte (captura quebrada)

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Captura de um pico enquanto o buffer ainda não tem o vídeo | A captura espera o vídeo e, ao desconectar, informa que foi interrompida. | Passou com Streamlink e FFmpeg simulados. Antes da correção, falhava na hora com `delay is not a function` (parâmetro `delay` escondia a função de espera). 14 cortes de 19/11 entre 14:35 e 15:00 foram perdidos. |
| Pico real após a correção | Captura, preparação e duas versões prontas. | Passou: alanzoka 15:03:42, corte -54 com 62,1 s e 26,1 s. |
| Monitoramento com picos ainda em preparação ou com falha | Mostra "N picos sendo preparados" e "N picos falharam", apontando a Fila de cortes. | Sem validação visual; mudança só no painel, carregada com F5 sem reiniciar o servidor para não zerar o buffer das lives. |

## Ganchos de contexto e versão curta com o clímax (corte do snopey)

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Marcações do Whisper ([Risos], [Música de fundo], (risos)) | Saem das legendas e dos títulos; as risadas viram sinal. | Passou em teste automatizado; 0 marcações na legenda do corte -75 refeito. |
| Nome repetido com chamados ("Lúcia, vem!") | Gancho "A Lúcia não queria ir de jeito nenhum" + "(chamou N vezes)", na tela durante o corte inteiro e no título. | Passou em teste e no corte real -75 (14 chamados). |
| Palavra comum repetida ("faz") | Não vira piada repetida. | Passou em teste; o corte -34 voltou ao gancho genérico e à longa de 62,8 s. |
| Gancho com palavrão | Descartado. | Passou em teste ("O que está porra da missão, caralho?" deixou de ser usado). |
| Versão curta de uma piada repetida | Termina no desfecho (última repetição) mesmo cortando parte da preparação; até 58 s. | Passou em teste e no -75: 50,9 a 107,6 s (56,7 s), terminando em "Meu Deus do céu!". Antes: 25,7 s parando antes do clímax. |
| Versão curta de um corte calmo | Não estica até o limite sem motivo. | Passou no -34: 45,6 s. |
| Versão longa | Começa na primeira aparição do nome e segue até as risadas depois. | Passou no -75: 21,9 a 107,6 s (antes 35,8 a 101,6 s). |
| Refazer qualquer corte pronto | Botão "Refazer" na revisão de todo corte pronto. | Sem validação visual no app. |

## Publicação automática no YouTube Shorts

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Escolha de horário | Primeiro minuto livre 3 min após a curta ficar pronta, até 30 min do pico, com o intervalo vigente (padrão 1 h, skill clip-expert 2.7); nota 95 usa o piso de 30 min; nada entre 01h e 06h; dia cheio é pulado; janela de pico ganha bônus; sem horário livre, nenhum. | Passou em teste automatizado. |
| Intervalo adaptativo | Sem queda de alcance, reduz 30 min; com queda, aumenta 30 min; piso de 30 min e teto de 4 h; espera 10 Shorts com métricas. Capacidade diária conta os horários entre 06h e 01h (1 h de intervalo = 19); recomendado 4 por dia. Regras salvas na cadência antiga (4 a 6 h, 2 por dia) migram para 1 h e 4 por dia; escolhas diferentes do padrão antigo são mantidas. | Passou em teste automatizado. |
| Webcam de reserva por canal | Com a webcam em "auto", quando a detecção falha o corte usa a mediana das últimas 5 detecções do canal (modo `remembered`) em vez do quadro inteiro; só detecções `auto` alimentam a memória; sem histórico continua em tela cheia. | A memória e a mediana passaram em teste automatizado. O uso no render (`prepareClip`) e o recorte real do Snopey ficaram sem vídeo de teste. |
| Webcam com moldura errada (Alanzoka) | Uma detecção mais alta que larga (proporção menor que 1) engoliu o aviso de sub e mostrava meio rosto; ela não é usada nem aprendida. Com 3 ou mais detecções do canal, uma que cobre menos de 50% da posição consolidada também é trocada por ela. | A proporção, a sobreposição e a contagem de amostras passaram em teste automatizado. O render real de um corte do Alanzoka ficou sem vídeo de teste. |
| Só aprovar | Na revisão, "Só aprovar" move o corte para a pilha Aprovado e fecha o diálogo, sem horário. No modo manual o agendador não agenda aprovados sozinho; Publicar e Agendar continuam agendando. | Regra do agendador passou em teste automatizado. O botão na tela ficou sem clique real. |
| Capacidade diária | Três janelas de pico (11:30-13:00, 16:30-18:30, 20:00-22:30): cabem 3 Shorts com intervalo de 4 a 5 h, 2 com 6 h, 1 com 12 h; recomendado 2; limite efetivo = menor entre o configurado e o que cabe. | Passou em teste automatizado. |
| Short viral | Um Short com 3x a mediana de views na 1ª hora não pausa mais os envios (dados do @Clipadone: o Short seguinte a um viral rendeu acima da média); o próximo cabe nas 2 horas seguintes. | Passou em teste automatizado. |
| Login do Google | URL com PKCE S256 e escopo de upload; estado desconhecido recusado; troca de código guarda o acesso permanente; `invalid_grant` apaga o acesso e pede reconexão. | Passou com o Google simulado. |
| Upload retomável | Sessão aberta com tamanho e tipo, envio para o endereço da sessão, Short privado com `publishAt`; modo teste sem `publishAt`; título sem `<` e `>`. | Passou com o YouTube simulado. |
| Agendador de ponta a ponta | Dois cortes elegíveis agendados com 20 min de diferença dentro de 30 min do pico; nota baixa e corte sem gancho não vão sozinhos; veto apaga o vídeo; corte vencido expira; vídeo público vira publicado; aprovação manual com hora escolhida; corte já enviado não é enviado de novo. | Passou com SQLite temporário, relógio e YouTube simulados. |
| Proteção do Windows com lives gravando | Salvar credenciais não falha por demora do PowerShell. | Corrigido: o limite subiu de 8 s para 30 s depois de falhas com 8,8 a 13 s sob carga; a suíte inteira passou (45 de 45). |
| Telas | Contas mostra o canal e as regras; Credenciais tem Client ID e Secret do Google com tutorial. | Conferido no navegador embutido após reiniciar. |
| Conexão real com o Google e upload real | O canal conecta e um Short sobe privado. | Sem validação: depende do projeto do Google do usuário, que ainda não existe. |
| 30 min de ponta a ponta numa live | `slot_at - detectedAt <= 30 min` em vários picos. | Sem validação: depende da conexão real. |

## Ganchos com contexto do chat (sem IA)

Execute `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Tópicos do chat | "ele caiu da moto" de 4 pessoas vira frase; "caiu" de 5 vira termo; spam de uma pessoa, links e palavrões ficam de fora; janelas somam pessoas. | Passou em teste automatizado. |
| Frase em coro | Vira o gancho entre aspas com "(o chat inteiro)". | Passou em teste automatizado. |
| Termo do chat confirmado pela fala | A frase do streamer com o termo vira a citação, com "(o chat reagiu a isso)". | Passou em teste automatizado. |
| Título repetido no canal | O gancho já usado em um dos 10 últimos cortes do canal é pulado quando há outro. | Passou em teste automatizado. |
| Live real do alanzoka | As janelas trazem tópicos com o número de pessoas. | Passou: "mds" (4), "carro" (3), "catjam" (4) às 17:19. Nenhum pico novo ficou pronto durante a verificação, então o gancho do chat ainda não foi visto num corte real. |
| Modelo small do Whisper | `scripts\Instalar_Modelo_Small.cmd` baixa o arquivo conferindo o SHA256 publicado, e a transcrição passa a usá-lo. | Sem validação: o download de 488 MB não foi feito; o tempo da transcrição ainda não foi medido. |

## Palavrões mascarados nas legendas (restrição de idade do YouTube)

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Legenda gravada e SRT com palavrão | "Porra" vira "P***a", "cu" vira "c*"; palavras comuns não mudam; o áudio não é alterado. | Passou em teste automatizado. |
| Short de teste do corte -75 (versão antiga) | O YouTube restringiu a 18+ (título com palavrão). | Observado pelo usuário. Os cortes refeitos já saem sem palavrão no título, no gancho e nas legendas. |

## Fila e Calendário em Kanban

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Fila | Colunas Revisar, Aprovado e Reprovado; Aprovar, Reprovar, Voltar e Restaurar movem o cartão sem abrir a revisão; corte enviado ao YouTube sai de Aprovado. | Conferido no navegador embutido com os cortes reais. |
| Calendário | Colunas Agendado, Publicado e Com erro; Com erro oferece Publicar agora/Tentar de novo/Enviar de novo, Agendar e Dispensar (volta para Aprovado). | Conferido no navegador: 2 agendados, 1 publicado, 2 fora da janela de 30 min. |
| Suíte automatizada | Sem regressão. | 49 de 49. |

## Atualizar todos os cortes e excluir os sem gravação

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Atualizar todos | Cortes prontos ou com falha que ainda têm gravação voltam para a fila; reprovados ficam de fora. | Executado em 19/11: 125 cortes na fila (289 no total com os já enfileirados). |
| Excluir sem gravação | Cortes com falha e sem gravação saem do feed, da preparação e do disco; cortes com vídeo no YouTube não são excluídos. | Executado: 41 excluídos. |
| Prioridade da fila | Picos com menos de 30 min passam na frente dos refazimentos. | Sem teste automatizado dedicado; conferir no próximo pico ao vivo se ele fica pronto em poucos minutos. |

## Limpeza automática de disco

| Cenário | Resultado esperado | Validação |
| --- | --- | --- |
| Reprovar um corte | Fica 10 min em Reprovado com contagem regressiva (dá para Restaurar); depois sai do feed, da preparação e do disco, e um Short agendado é cancelado. | Regra no servidor a cada minuto; reprovados antigos ganham o prazo de 10 min ao abrir. Sem teste automatizado da varredura; a exclusão em si é a mesma de `removeClip`. |
| Envio confirmado pelo YouTube | Vídeos, áudio e gravação do corte saem do disco; fica só o publicacao.json; não vale no modo teste. | Passou em teste automatizado. Ao reiniciar, 3 cortes já enviados foram limpos (19,0 GB para 18,7 GB). |

## Edição de textos e legenda só do streamer (19/11/2026)
- Automático: `streamerCues` remove falas em inglês e falas mais de 9 dB abaixo da voz mais alta (percentil 75); `applyEdits` troca gancho, título (ou "gancho | canal") e descrição, mantendo "Live original" no YouTube.
- Manual: Assistir > Ferramentas > Editar textos. Trocar só título/descrição salva na hora em `publicacao.json`. Trocar o texto do vídeo refaz o vídeo e mantém a versão atual visível. Sem gravação original, título e descrição são salvos e o texto do vídeo informa o erro.
- Rota `PUT /api/preparation/:id/edit` exige Origin do painel. Edições ficam na tabela `clip_edits` e valem em todo "Refazer".

## Versão longa no YouTube e fim do título "Quantas vezes você ouviu" (19/11/2026)
- `motifHook` sem chamada (vem, vamos...) não gera mais gancho; entra o próximo candidato.
- Assistir > YouTube: seletor Versão (Curta/Longa) quando as duas existem; a longa só aparece até 3 min. A escolha vai em `payload.version` e o upload envia `clipe.mp4`. Republicar após erro mantém a versão escolhida. Card agendado mostra "Vai ao ar a versão ...".

## Coluna Editado e descarte do vídeo anterior (19/11/2026)
- Trocar o texto do vídeo em "Editar textos" apaga `clipe.mp4`, `curto.mp4` e os `.ass` antigos e prepara de novo sem versão anterior.
- Cortes em Revisar com edição salva (`clip_edits`) vão para a coluna Editado, com Aprovar, Reprovar e Editar; enquanto renderizam mostram "Gerando vídeo com o texto novo...".
- Excluir um corte remove também a edição salva.

## Exclusão definitiva de reprovados e dispensados (19/11/2026)
- Reprovados (do monitor ou guardados no workspace) recebem hora de reprovação; 10 min depois saem do banco, da coluna Reprovado e do disco.
- Publicações > Com erro > "Dispensar e excluir" pede confirmação e chama `POST /api/publications/:id/dismiss`: apaga o registro da publicação, o corte, os arquivos e a decisão. Recusa se o Short está no YouTube.

## Aprovar e publicar no melhor horário (19/11/2026)
- Aprovação manual escolhe, nas próximas 24 h, o horário de maior audiência livre (curva padrão de audiência no Brasil; cada hora passa a usar os números do canal quando houver 20 Shorts medidos no total e 5 naquela hora; vale a mediana da hora, com bônus ou penalidade de no máximo 0,5, o mesmo peso da janela de pico). O vídeo sobe privado com `publishAt`.
- Teste: aprovar às 17h (Brasília) agenda para 20h (desde 20/11/2026: intervalo de 1 h, a janela das 20h vence). Aviso no painel mostra o horário escolhido.

## Coluna Preparando e dois horários de publicação (19/11/2026)
- Fila: Preparando (sem vídeo pronto: fila, gerando com etapa, capturando, falhou com Tentar de novo), Revisar (só prontos), Editado, Aprovado, Reprovado.
- Assistir: "Publicar no melhor horário" (24 h) e "Publicar mais rápido" (2 h), cada um com o horário previsto via `GET /api/publications/:id/preview`.
- Teste: às 17h (Brasília) a prévia dá 19:00 e 17:03; aprovar com `horizon: 'soon'` agenda 17:03.

## Importar live completa (VOD), fase 1: arquivo local (20/11/2026)
Comando: `.\.runtime\node.exe --test .\tests\*.test.cjs` (72 testes, 72 passaram). Spec: `docs/specs/importar-vod.md`.

| Cenário | Resultado esperado | Validação |
|---|---|---|
| Varredura de volume (`findCandidates`) | Picos >= 6 dB sobre a mediana local (blocos de 30 s, ±2 min) e >= 4 dB sobre os 8 a 30 s anteriores; picos a menos de 45 s viram um; trecho longo de música não vira sequência de candidatos; mais forte primeiro; limite de candidatos | Passou em teste automatizado (`tests/vod.test.cjs`) |
| Nota heurística (`scoreCandidate`) | Elimina janela com menos de 12 palavras; pontua início após pausa, desfecho com risada, tipo de conteúdo, gancho curto com reação ou nome, intensidade; grava pontos por critério | Passou em teste automatizado |
| Escolha (`chooseMoments`) | Nota >= 60, no máximo 2 do mesmo tipo, distância de 5 min (menor em gravação curta: duração / (2 x cortes), mínimo 60 s); não completa com corte fraco | Passou em teste automatizado |
| Fluxo completo com dependências injetadas | Upload, análise, `candidatos.json` e `notas.json`, cortes em `manual_clip_marks` com `origin: 'vod'` e `streamId: vod:<id>`, fila prepara da gravação compartilhada (offset 0, pivot no momento), escolha manual de outro momento, apagar a gravação mantém os cortes | Passou em teste automatizado |
| Falhas | Sem áudio, menos de 3 min (arquivo apagado), sem picos, app fechado no meio (vira "falhou", Refazer funciona) | Passou em teste automatizado |
| Agendador | Corte de VOD nunca entra no automático; corte de live ao vivo continua entrando | Passou em teste automatizado (`tests/publish.test.cjs`) |
| Execução real (ffmpeg + Whisper base) | Arquivo de 13,7 min (8 gravações concatenadas): 14 candidatos, 7,9 min de análise (~34 s por janela), 3 escolhidos (nota 93, 85, 83; mistério, reação, terceiro citado) | Validado manualmente em pasta temporária, banco temporário |
| Render real de um momento escolhido | `prepareClip` com a origem da VOD: pico de áudio achado em 332,1 s (+24,8 dB), longa 63,4 s e curta 54,7 s em 1080x1920 com áudio | Validado com ffprobe e quadro extraído |
| Painel | Fila de cortes: botão "Importar live completa", painel "Lives completas" com etapa e barra de progresso, "Ver momentos" (nota, tipo, frase, enviar marcados), Refazer e Apagar gravação | Após reinício: `GET /api/vod` respondeu, botão e formulário abriram sem erro no console. Envio de arquivo pelo painel, painel com importação em andamento e "Ver momentos" não foram exercitados no app real (evitar cortes de teste na fila do usuário) |

Sem validação nesta fase: live real de 4 h (tempo estimado ~15 min para 24 janelas); upload de arquivo de vários GB pelo painel.
Achados para o backlog: o gancho do render caiu no fallback "Espera até o final" mesmo com frase forte na nota da VOD; na gravação de teste a webcam automática pegou um trecho do jogo.

## Importar live completa (VOD), fase 2: link com yt-dlp (20/11/2026)
Comando: `.\.runtime\node.exe --test .\tests\*.test.cjs` (74 testes, 74 passaram, incluindo as mudanças paralelas de D5 no agendador). yt-dlp 2026.10.26 instalado em `.runtime` do release oficial, SHA-256 conferido (f5389d36...d177a7d).

| Cenário | Resultado esperado | Validação |
|---|---|---|
| Link inválido | Só https de YouTube, Twitch ou Kick; outro domínio ou http é recusado com mensagem | Passou em teste automatizado e na rota `POST /api/vod` do app reiniciado |
| Fluxo por link com yt-dlp simulado | Lê dados (título e canal vêm da live), baixa só o áudio, analisa, baixa em vídeo só os trechos escolhidos (até 211 s); cada trecho é uma origem com `offset` no tempo da live e a fila prepara o corte dele | Passou em teste automatizado |
| Falha ao baixar trecho e Refazer | Fica "falhou"; Refazer retoma só os trechos pendentes, sem baixar o áudio de novo | Passou em teste automatizado |
| Apagar | Remove os trechos do disco; cortes continuam | Passou em teste automatizado |
| Execução real (Twitch, live de 1h53, alanzoka) | Dados lidos, áudio de 173 MB em 2,4 min, volume em 15 s, 24 janelas transcritas em ~22 min, 3 trechos 1920x1080 de 211 s em ~9 min; 3 cortes (notas 86, 85, 78). Total 33,5 min | Validado manualmente em pasta e banco temporários |
| Render real de um trecho baixado | Pico de áudio achado no momento (100,5 s no arquivo = 1093,5 s na live); longa e curta (25,8 s); descrição com o link da live | Validado manualmente |
| Painel | Origem "Link da live gravada" (padrão) ou "Arquivo no computador"; campos obrigatórios trocam com a origem | Validado no app reiniciado (formulário e alternância); importação real pelo painel não foi executada para não criar cortes de teste na fila |
| Threads do Whisper | 8 threads foi mais lento que o padrão (142 s x 122 s para 2 min); mantido o padrão | Medido manualmente |

Limites conhecidos: nota heurística classifica muitos momentos como "terceiro citado" (Whisper base); gancho do render cai no fallback (backlog 1b); tempo acima da meta para lives de 4 h.

## Importar live completa (VOD), fase 3: curador no Claude Code (20/11/2026)
Comando: `.\.runtime\node.exe --test .\tests\*.test.cjs` (77 testes, 77 passaram).

| Cenário | Resultado esperado | Validação |
|---|---|---|
| Juiz padrão | Importação nova usa o curador; a análise para em "aguardando curador", grava `pedido-curador.json` e não manda nada para a fila | Passou em teste automatizado |
| Validação de `notas-curador.json` | Lista vazia, id inexistente, JSON inválido e arquivo ausente são recusados com mensagem; nota = soma dos critérios com teto (25/15/15/20/15/10), o valor "nota" escrito é ignorado; candidato sem item conta como não avaliado | Passou em teste automatizado |
| Aplicar | `POST /api/vod/:id/curator` escolhe, manda para a fila (baixa os trechos pelo link) e guarda a nota automática em `heuristicScores` | Passou em teste automatizado |
| Alternativa sem curador | `POST /api/vod/:id/auto` usa a nota automática | Passou em teste automatizado |
| Gancho do curador no render | `curatorHook` vem primeiro; acima de 54 caracteres, com palavrão ou fora de 2 linhas é ignorado | Passou em teste automatizado (`metadataFor`) |
| Espaçamento | Se a distância preferida (até 5 min) deixar bons momentos de fora, segunda passada aceita a partir de 120 s (sem sobreposição) | Passou em teste automatizado, com o caso real de 235 s |
| Execução real (Twitch, live de 24,6 min, alanzoka) | Análise por link em 14,3 min parou em "aguardando curador" (22 momentos); o agente `curador-cortes` avaliou os 22 em 2,4 min e gravou o arquivo no contrato; aplicar escolheu 2 (notas 68 e 66, a 235 s um do outro), baixou os 2 trechos (~9 min) e os cortes saíram com o gancho do curador | Validado manualmente em pasta e banco temporários |
| Curador x nota automática na mesma live | Automática: 19 de 22 com nota >= 60; curador: 2 de 22, 7 eliminados por conversa sem evento ou só jogo | Medido; a nota automática não deve decidir sozinha |
| Painel | Campo "Quem escolhe os momentos" (curador recomendado), aviso do `/curar-vod`; na lista, "Aplicar avaliação" e "Usar nota automática"; "Ver momentos" mostra prévia sem envio enquanto aguarda | Formulário e alternância validados no app reiniciado; botões da lista não exercitados no app real |

Não validado: render final com o gancho do curador num corte real (coberto por teste de `metadataFor`, que o render usa).

## Mais cortes por live: 3 a 15 e "Mais cortes" (20/11/2026)
Comando: `.\.runtime\node.exe --test .\tests\*.test.cjs` (79 testes, 79 passaram).

| Cenário | Resultado esperado | Validação |
|---|---|---|
| Limite de cortes | 3 a 15 por live (antes 3 a 5); fora disso a criação é recusada | Passou em teste automatizado |
| Momentos transcritos | Cerca de 5 por corte pedido: mínimo 24, máximo 90 (15 cortes = 75) | Passou em teste automatizado |
| Mais cortes (`POST /api/vod/:id/widen`) | Só enquanto aguarda o curador e para um número maior; mede o volume de novo, mantém os momentos e ids já transcritos, transcreve só os novos, apaga `notas-curador.json` antigo e volta a aguardar o curador | Passou em teste automatizado |
| Variedade com muitos cortes | Limite por tipo = maior entre 2 e 40% dos cortes (10 cortes: até 4 do mesmo tipo) | Passou em teste automatizado |
| Retomada | Transcrições são salvas a cada momento; análise interrompida e refeita não transcreve de novo o que já tinha | Coberto pelo `scan` (salva por momento); sem teste de interrupção no meio |
| Painel | Seletor de 3 a 15 cortes com aviso de tempo; botão "Mais cortes" em live aguardando o curador | Validado após reinício (ver execução real abaixo) |
