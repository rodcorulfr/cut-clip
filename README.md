# Cut Clip para Windows

## Abrir

Na pasta `D:\cut_clip`, abra `CutClip.exe`. O painel abre em uma janela de aplicativo no Edge ou no Chrome e o servidor local roda em segundo plano. Para interromper o monitoramento e a captura, clique em **Desconectar** no painel. A porta padrão é `4173`, com `4174` a `4177` como alternativas.

No rodapé do menu lateral, clique em **Fechar Cut Clip** para fechar a janela, encerrar o monitoramento e desligar o servidor. Para iniciar tudo novamente, abra `CutClip.exe`.

O executável procura o Node.js 24 ou superior primeiro na pasta `.runtime`, depois na instalação padrão do Windows e, por fim, no `PATH`. Para usar o ZIP em outro computador, extraia todos os arquivos juntos e instale o [Node.js 24 LTS](https://nodejs.org/).

## Estrutura

```
CutClip.exe           abre o app (compilado de launcher/CutClipLauncher.cs)
src/
  server.cjs          servidor local, API e SQLite (ponto de entrada)
  paths.cjs           pastas do projeto (.runtime, dados, public, scripts)
  niches.cjs          perfis de nicho e canais simultâneos
  monitors/           chat da Twitch, Kick e YouTube e detector de picos
  kick/               receptor de webhooks da Kick e execução local
  capture/            buffer de vídeo da live (Streamlink)
  media/              transcrição, enquadramento, legendas e renderização
  vod/                importação de live completa (arquivo ou link): varredura, nota e escolha dos momentos
public/               painel (HTML, CSS, JS) e editor de clipes
scripts/              abrir, reiniciar, configurar captura e receptor da Kick
launcher/             código-fonte do CutClip.exe
tests/                testes automatizados (node:test)
docs/                 plano de testes
dados/                banco SQLite, buffer e cortes (gerado)
.runtime/             Node, FFmpeg, Streamlink, yt-dlp, Whisper e perfil do navegador
```

Para recompilar o `CutClip.exe` depois de mudar o launcher:

```
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:winexe /optimize+ /out:CutClip.exe /win32icon:public\cut-clip.ico /reference:System.Windows.Forms.dll launcher\CutClipLauncher.cs
```

Para rodar os testes: `.\.runtime\node.exe --test .\tests\*.test.cjs` na pasta do projeto.

## Usar

1. Entre em **Monitoramento**. Escolha **Simulação** para praticar ou **Twitch ao vivo** para acompanhar o Alanzoka.
2. Em **Twitch ao vivo**, clique em **Conectar Twitch** e informe um token de usuário com o escopo `user:read:chat`. A opção padrão **Detectar automaticamente** procura a webcam em vários quadros de cada corte. Você também pode escolher um canto manualmente. Consulte a [documentação oficial da Twitch](https://dev.twitch.tv/docs/chat/authenticating/). Marque **Salvar em Credenciais** para guardar o token protegido pelo Windows e não precisar informá-lo de novo.
3. Na **Fila de cortes**, abra **Assistir e revisar** quando o vídeo estiver pronto. Confira o MP4, as legendas e o texto de publicação. Então aprove ou descarte o candidato.
4. Cadastre perfis editoriais em **Contas** e use **Reservar horário** em um corte aprovado. Edite ou cancele reservas no **Calendário**.

## Nichos e canais simultâneos

Na aba **Nichos**, crie um perfil como **GTA VI** e adicione os canais da Twitch, Kick e YouTube. **Conectar canais pendentes** inicia os canais desconectados das plataformas cujas credenciais você informou. Você também pode conectar ou desconectar cada canal separadamente. O perfil agrupa canais e cortes por assunto. As lives dos canais selecionados são monitoradas independentemente da categoria informada pela plataforma.

- **Twitch** aceita o nome ou link do canal e o token de usuário com `user:read:chat`. O monitor usa até três conexões simultâneas por token neste modo.
- **Kick** usa o endereço HTTPS e a chave do receptor descrito na seção de captura da Kick.
- **YouTube** aceita `@canal`, URL ou ID do canal e o link direto da live. Use uma chave habilitada para a YouTube Data API ou um token OAuth de leitura compatível. A busca automática por lives de um canal ocorre em intervalos de dez minutos e usa cota da API. O link direto acompanha aquela transmissão e dispensa a busca por canal.

Em **Monitoramento → Fonte**, selecione um canal do nicho para ver o status, a atividade do chat e os cortes desse canal. O botão **Ver no monitoramento** em **Nichos** abre a mesma sessão.

## Publicação automática no YouTube Shorts

O Cut Clip envia a versão curta de cada corte para o seu canal e agenda a publicação para **no máximo 30 minutos depois do pico**.

1. Em **Credenciais**, cadastre o Client ID e o Client Secret de um cliente OAuth do Google do tipo "App para computador" (o ícone ? explica como criar). Deixe a tela de consentimento **Em produção**: no modo Teste o acesso expira a cada 7 dias.
2. Em **Contas**, clique em **Conectar canal do YouTube** e autorize com a conta do canal. O acesso fica no cofre protegido pelo Windows e nunca aparece no painel.
3. Em **Regras de publicação**, escolha:
   - **Liberação:** automática com veto (padrão: cortes com nota mínima 70 e gancho real) ou só quando você aprovar.
   - **Intervalo entre Shorts:** em branco, é adaptativo (começa em 20 min, entre 8 e 40 min, e se ajusta pelas visualizações da primeira hora); ou um valor fixo.
   - **Limite por dia.**

Como funciona:
- A curta é renderizada antes da longa.
- Assim que ela fica pronta, o agendador escolhe o primeiro horário livre dentro da janela de 30 min, respeitando o intervalo (nota 90 ou mais pode usar 8 min).
- O vídeo sobe privado com `publishAt`, e o YouTube publica sozinho na hora marcada.
- Até a hora marcada, **Cancelar publicação** (na revisão ou no Calendário) apaga o vídeo agendado.
- Cortes que não cabem na janela ficam como "Fora da janela de 30 min" e podem ser publicados à mão com **Publicar no YouTube** ou **Agendar**.

**Auditoria:** projetos do Google criados depois de julho de 2020 precisam passar na auditoria da API do YouTube para publicar vídeos públicos. Até lá, deixe o **modo teste** ligado: os Shorts sobem privados e sem agendamento, para validar o fluxo. Se um Short agendado continuar privado depois da hora marcada, o painel mostra "Travado como privado".

A API não informa em que horário seu público está online. O Cut Clip aprende isso com as visualizações da primeira hora dos próprios Shorts e usa esse aprendizado dentro da janela de 30 min.

## Credenciais

A tela **Credenciais** guarda o token da Twitch, a chave ou token OAuth do YouTube e o endereço e a chave de um receptor externo da Kick. Os valores ficam no arquivo `dados\credenciais.dpapi`, cifrado pelo Windows para o seu usuário neste computador. A tela mostra só os quatro últimos caracteres. Use **Mostrar** ou **Copiar** para ver o valor completo, **Alterar** para substituir e **Remover** para apagar. A mesma tela exibe o Client ID, o Client Secret e a chave do receptor local da Kick.

Ao conectar um canal, deixe um campo em branco para usar a credencial salva. Com **Salvar em Credenciais** marcado, o valor digitado na conexão também é guardado. Credenciais não salvas ficam só na memória e precisam ser informadas de novo após reiniciar o servidor. A configuração do receptor local da Kick fica protegida pelo Windows. O cadastro dos perfis e o histórico dos cortes ficam no SQLite. Use **Ver cortes do nicho** ou o filtro **Nicho** na fila. A revisão exibe o trecho relativo à live, a data e a hora de captura em Brasília e, para novas renderizações, a hora em que o arquivo ficou pronto.

## Assistir e editar um clipe

Abra **Editor de clipes** e selecione um arquivo de vídeo autorizado no computador. Em **Área selecionada**, escolha **Webcam** ou **Conteúdo** e arraste a área correspondente sobre a imagem de origem. Marque o começo e o fim do contexto. O editor inclui até 2,5 s antes do começo marcado e exige pelo menos 2 s disponíveis na gravação original. Escolha o destino. O perfil TikTok Recompensas usa um mínimo de 61 s por margem. O perfil YouTube Shorts verifica o limite de 180 s. A duração é um dos critérios da plataforma para monetização.

Use **Assistir** para conferir a prévia e **Exportar e baixar** para gravar o clipe com áudio em 1080 × 1920. A exportação leva aproximadamente o tempo de reprodução do trecho. O formato é MP4 quando o navegador oferece suporte à gravação em MP4, ou WebM. Após exportar, o próprio arquivo fica disponível para assistir no painel.

O editor recebe arquivos locais. Baixe gravações ou clipes pelas opções oficiais disponíveis para cada plataforma e importe o arquivo.

## Captura automática da Twitch

Na primeira configuração em Windows x64, execute `scripts\Configurar_Captura_Twitch.cmd`. Ele configura o Streamlink e o Whisper.cpp com o modelo multilíngue. Os arquivos ficam em `.runtime`. O FFmpeg e o FFprobe instalados no projeto são reutilizados.

Mantenha o monitor conectado durante a live. O Cut Clip mantém cerca de três minutos de vídeo em um buffer local. Quando o chat registra um pico, aguarda o vídeo após o momento, guarda o trecho e entra na fila de transcrição, renderização e preparação do texto por plataforma. Os horários são aproximados porque o chat e o vídeo têm atrasos diferentes. Observe **Captura automática ativa** no monitor. A gravação fonte e o clipe final ficam em `dados/preparacao`.

Se o vídeo da live falhar, o buffer tenta reconectar. Na fila, **Tentar novamente** utiliza a gravação salva quando ela está disponível. **Importar gravação** permite recuperar um momento que saiu do buffer.

## Captura automática da Kick

Em **Nichos**, selecione um nicho com um canal da Kick e clique em **Configurar Kick**. Informe uma vez o Client ID e o Client Secret do app criado na Kick. O Windows protege as credenciais para o usuário atual. O Cut Clip inicia o receptor na porta 8080 e usa o `cloudflared` para abrir o túnel; se ele não estiver instalado, o Cut Clip baixa a versão oficial do GitHub da Cloudflare para `.runtime\cloudflared.exe` na primeira vez. Se você tiver aberto um receptor manualmente na mesma porta, encerre-o antes de salvar.

Copie a **Webhook URL** mostrada pelo Cut Clip no painel da Kick com **Enable webhooks** ligado. Com o receptor configurado, o modo automático conecta sozinho todos os canais da Kick cadastrados nos nichos, inclusive os adicionados depois (verificação a cada minuto), e os reconecta ao abrir o Cut Clip. Um canal que você desconectar à mão fica fora do modo automático até você conectá-lo de novo. A chave do receptor é preenchida pelo servidor.

No modo temporário, o endereço muda sempre que um novo túnel é aberto. Nesse caso, salve na Kick a URL atual mostrada pelo painel. Para manter o mesmo endereço, configure um túnel remoto fixo no Cloudflare com destino `http://127.0.0.1:8080` e informe seu endereço público e token em **Usar um túnel fixo do Cloudflare**. A URL de webhook pode então permanecer no app da Kick.

### Receptor hospedado separadamente

O Cut Clip usa o Streamlink para receber o vídeo da Kick e o receptor `src/kick/kick-relay.cjs` para receber as contagens do chat. O receptor roda em Node.js 24 ou superior, como uma única instância, atrás de HTTPS público. O painel e os vídeos ficam no computador.

1. Crie um aplicativo no painel de desenvolvedor da Kick. Configure o receptor com as variáveis `KICK_CLIENT_ID`, `KICK_CLIENT_SECRET` e `CUT_CLIP_KICK_KEY`. Use uma chave exclusiva e aleatória com pelo menos 32 caracteres. Passe os valores pelo ambiente do serviço, mantendo o segredo da Kick no receptor.
2. Inicie o receptor com `node src/kick/kick-relay.cjs`. Ele usa a porta `8080` por padrão ou a variável `PORT`. No aplicativo da Kick, habilite webhooks e aponte para `https://<seu-receptor>/webhook/kick`. O receptor verifica a assinatura da Kick e mantém em memória apenas identificadores temporários de entrega e contagens do chat.
3. No Cut Clip, selecione **Kick ao vivo** e clique em **Conectar Kick**. Informe o nome ou a URL do canal, o endereço do receptor sem o caminho do webhook e a chave `CUT_CLIP_KICK_KEY`. O Cut Clip acompanha uma fonte por vez e troca de fonte ao conectar.
4. Com uma live em andamento, confira **Chat da Kick recebendo mensagens** e **Captura automática ativa**. O detector usa oito janelas anteriores de 10 segundos para calcular a referência. O corte aparece em **Fila de cortes** quando a preparação termina.

Esta versão mantém os contadores no receptor por até dois minutos e revalida as inscrições periodicamente. Ao desconectar pelo painel, o Cut Clip para de consultar o receptor e fecha o buffer local. Para remover inscrições no aplicativo de desenvolvimento, use a API oficial da Kick. [Eventos e webhooks da Kick](https://docs.kick.com/events/introduction) · [Plugin Kick do Streamlink](https://streamlink.github.io/plugins.html#kick)

Para subir o receptor em segundo plano no Windows, execute `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Iniciar_Receptor_Kick.ps1` na pasta do Cut Clip. O script solicita as credenciais ausentes, aguarda a confirmação de que o receptor abriu a porta e mostra a chave para colar no painel. Com o receptor no mesmo computador, o painel aceita `http://127.0.0.1:8080`. Na Kick, o webhook continua usando o endereço HTTPS público com `/webhook/kick`.

## Importação manual de gravação

1. Em **Fila de cortes**, localize um momento real e selecione **Importar gravação**. Escolha uma cópia autorizada da transmissão e, para um trecho parcial, informe o horário em que o arquivo começa na gravação da live. A detecção automática da webcam também está disponível nessa opção.
2. O servidor copia o arquivo para o armazenamento local e processa os candidatos cobertos por ele. O painel pode ficar fechado. Mantenha o servidor aberto.
3. Os candidatos finalizados aparecem como **Vídeo pronto**. Abra **Assistir e revisar** para ver o MP4 vertical com legendas e o título, a descrição e as hashtags por rede. O vídeo, o SRT e os metadados também podem ser baixados separadamente. O texto é montado a partir das falas. Confira o contexto, a divisão de tela e eventuais erros de transcrição antes de aprovar.

Esta fila usa **FFmpeg e FFprobe** com `libx264` e `libass`. No Windows, obtenha o pacote ZIP **release essentials** na [distribuição indicada pelo FFmpeg](https://www.gyan.dev/ffmpeg/builds/) e coloque `ffmpeg.exe` e `ffprobe.exe` na pasta `.runtime` ou no `PATH`. A transcrição automática usa [Whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases), com `whisper-cli.exe` e as DLLs da distribuição na `.runtime`, além de [ggml-base.bin multilíngue](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.bin) na mesma pasta. Se você já tem a transcrição, também pode importar um SRT com tempos relativos ao arquivo de vídeo no lugar do Whisper. Os modelos e a renderização rodam localmente.

### Live completa (VOD)

Em **Fila de cortes**, **Importar live completa** recebe o link de uma live gravada (YouTube, Twitch ou Kick) ou um arquivo do computador. O Cut Clip mede o volume da live inteira, transcreve só cerca de 2 minutos em volta de cada momento alto, dá nota de 0 a 100 a cada um e manda os melhores (3 a 15, nota a partir de 60, de tipos variados) para a fila. Cada corte pedido transcreve cerca de 5 momentos; lives longas (várias horas) comportam de 10 a 15 cortes. Uma live aguardando o curador pode ganhar **Mais cortes** sem refazer o que já foi transcrito. Pelo link, baixa só o áudio para a análise e depois só os trechos escolhidos em vídeo (cerca de 3,5 min cada). O painel **Lives completas** mostra a etapa; **Ver momentos** lista todos os momentos com nota para enviar outros à fila. Cortes de live completa nunca são publicados sozinhos. Detalhes em `docs/specs/importar-vod.md`.

O link usa o [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases) (`yt-dlp.exe` na pasta `.runtime`, testado com a versão 2026.10.26). Importe só lives que você tem autorização para cortar.

Cada corte sai em duas versões. A **longa** (`clipe.mp4`, 61 s ou mais) atende o Creator Rewards do TikTok, que só paga vídeos com mais de 1 minuto. A **curta** (`curto.mp4`, de 25 a 45 s) começa perto do momento e termina na primeira frase completa depois dele, para o YouTube Shorts, que monetiza vídeos de qualquer duração. Na revisão, YouTube e Instagram abrem a curta e TikTok abre a longa. Se a curta não puder ser feita, a longa continua disponível.

O gerador procura começos e fins de fala em torno do momento. Em capturas automáticas, encurta a abertura quando há silêncio antes da fala. A saída usa no mínimo 61 s para o piloto multiplataforma. Uma gravação curta ou sem falas suficientes aparece com o motivo da falha. Os arquivos são guardados em `dados\preparacao`.

No MP4 vertical, a webcam ocupa o terço superior e o gameplay preenche a parte de baixo. As legendas em amarelo acompanham as palavras da transcrição. Logo abaixo da webcam, um gancho aparece desde o primeiro quadro: perguntas ficam numa caixa vermelha até o fim do corte; afirmações ficam em amarelo, com uma linha branca menor embaixo, até logo depois do momento. O gancho vem da fala (pergunta, condição ou antecipação), de palavras do trecho (por exemplo polícia e tiro geram "Quando alguém te perguntar o que é GTA 6") ou de risadas no chat. Sem evidência, a tela mostra "Espera até o final" e o título não leva gancho.

O Cut Clip também lê o que o chat escreve no pico (só números agregados, nunca mensagens com autor). Uma frase escrita por muitas pessoas ao mesmo tempo vira o gancho ("ELE CAIU DA MOTO" com "(o chat inteiro)"). Uma palavra que várias pessoas escreveram e que o streamer também falou escolhe a frase dele a ser citada. Um gancho já usado em um dos 10 últimos cortes do mesmo canal é trocado pelo próximo candidato. Para transcrições melhores em português, execute `scripts\Instalar_Modelo_Small.cmd` (baixa 488 MB uma vez); o modelo small passa a ser usado automaticamente. O SRT para download mantém as falas completas. Quando a posição da webcam é incerta, o vídeo preserva o quadro original com fundo desfocado.

## Como o momento é encontrado

1. **Chat.** As mensagens são agrupadas em janelas de 10 s. Bots conhecidos, comandos (`!`), linhas repetidas e mais de 3 mensagens da mesma pessoa por janela são descartados. Um pico exige pelo menos 8 mensagens, volume acima da sensibilidade escolhida em relação à mediana das 8 janelas anteriores e, quando a plataforma informa o autor, pelo menos 4 pessoas diferentes. A nota do pico combina volume, quantidade de pessoas e reações como "kkkk", KEKW, LUL ou "clip". Em Configurações > Parâmetros, a **nota mínima** (padrão 80) define a partir de qual nota um pico vira clipe: abaixo dela o pico continua marcado na janela do gráfico, mas nenhum corte é gerado.
2. **Áudio.** No buffer, o Cut Clip mede o volume a cada 0,5 s e procura o momento mais alto entre 30 s e 2 s antes da reação do chat. Se o som subir pelo menos 6 dB acima do normal, esse ponto vira o centro do corte.
3. **Atraso por canal.** Cada pico de áudio encontrado mede quanto o chat demorou para reagir. Depois de 3 medições, a captura do canal usa a mediana das 15 mais recentes, entre 4 e 25 s, no lugar dos 12 s padrão. O cartão do canal em Nichos mostra o atraso calibrado.
4. **Corte.** A transcrição escolhe o início (frase-gancho ou pausa na fala) e o fim (fim de frase) em volta desse centro.

A revisão de cada corte mostra os sinais do chat e se o áudio ajustou o momento. Receptores da Kick de versões anteriores enviam só a contagem de mensagens; atualize o receptor hospedado para enviar também pessoas e reações. O modo Twitch precisa de internet. A simulação usa contagens de teste e a captura de vídeo só roda quando há uma live conectada.

O SQLite guarda as configurações, decisões, reservas, perfis e candidatos em `dados\cut-clip.sqlite`. O banco é criado na primeira execução. Para fazer uma cópia, encerre o terminal antes de copiar a pasta `dados`.

O calendário registra planejamento editorial. A publicação nas redes de destino é feita fora do Cut Clip. O servidor escuta na máquina local.
