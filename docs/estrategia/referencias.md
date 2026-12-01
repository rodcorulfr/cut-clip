# Referencias analisadas

Resumos curtos, sem transcricao. Dados numericos completos ficam em `dados/analise-perfis/`.

## Dados coletados (nivel A/B)
- **3 perfis oficiais de cortes no Instagram** (@cortesdocasimiro, @cortescoringa, @paulinholokocortes),
  252 reels, coleta de 20/11/2026. Resultado na `clip-expert` 2.1 a 2.6.
- **@Clipadone no YouTube** (cortes do Bistecone, 69 mil inscritos), 635 Shorts de fev a nov/2026.
  Resultado na `clip-expert` 2.7 e em `dados/analise-perfis/yt-clipadone-resumo.json`.

## Videos de criadores (nivel C)

### "e RIDICULO, mas faz Qualquer canal Monetizar no Youtube" (RunnyIA, 7 min)
https://www.youtube.com/watch?v=84d_b9BWIS0
- Mentalidade de constancia: buscar varios videos medianos recorrentes, nao um viral isolado.
- Inscritos nao garantem views: o YouTube avalia cada video individualmente. Coerente com o dado do
  @Clipadone (posts no mesmo dia nao competem entre si).
- Ter um processo fixo por video (titulo, roteiro, edicao) em vez de comecar do zero a cada vez.
- Edicao basica e suficiente; o que importa e prender a atencao.
- Valor para o Cut Clip: baixo, confirma o que ja medimos. Parte do video e propaganda de curso.

### "Como Eu Fiz R$53.380,32 com um Canal de Shorts do Zero" (Guilda dos Shorts, 10 min)
https://www.youtube.com/watch?v=Ny17CcmYq6o
- Canal de cortes de podcast monetizado em 21 dias, com varios Shorts de 1 a 6 milhoes.
- **Achar o trecho pelo grafico "mais repetidos" da linha do tempo do YouTube**: mostra o que o publico ja
  reassistiu no episodio. Sinal util para VOD do YouTube (backlog 7).
- Escolher criadores que nao reivindicam direitos dos cortes (citou podcasts grandes). Conferir sempre.
- Edicao: remover silencios, respiros, gaguejos e desvios (decupagem), 9:16, legenda perto do rosto,
  musica baixa de fundo, imagens e videos de apoio sobre o assunto falado, zoom com quadros-chave.
- Afirma que filtro, mascara e espelhamento evitam "conteudo reutilizado". **Nao adotar espelhamento nem
  distorcao**: a politica oficial trata pequenas mudancas como violacao. Adotar o que e edicao de verdade:
  decupagem, legenda, apoio visual, enquadramento proprio, comentario.
- Queda de views quando postou "qualquer corte so para nao ficar sem postar": volume ajuda, mas com filtro
  de qualidade.

### "Como ganhar dinheiro com cortes do GTA 6 sem assistir nenhuma live" (Alison Freitas, 6 min)
https://www.youtube.com/watch?v=zL7-Rm4u4EI
- Base da funcionalidade de importar VOD (backlog 1). Fluxo da skill mostrada:
  1. baixa so o audio da live (4 h viraram 117 MB em 40 s, via yt-dlp);
  2. transcreve localmente (Whisper) e marca onde o volume ficou bem acima do normal e onde o chat disparou;
  3. o modelo le a live em blocos de 12 min e da nota de 0 a 100 a cada momento, com regras duras: fora se
     precisa de contexto, fora se comeca no meio de um raciocinio, tem que funcionar para quem nunca viu;
  4. baixa so os trechos escolhidos, acha a camera, monta camera em cima e jogo embaixo, titulo, legenda
     palavra a palavra e texto do post com hashtags.
- Rodada real: 4 h -> 163 momentos de volume alto -> 5 com nota >= 60 -> 3 cortes, em 9 min.
- Monetizacao: so postar o corte nao monetiza; o video cita a politica oficial. Modo comentario: a voz do
  dono abre e fecha o corte (backlog 5). Outras rendas: seguidores no IG/TikTok e programas de streamers que
  pagam por visualizacao de corte.
- Ferramentas citadas: Claude Code, yt-dlp, Whisper, OpenCV, ffmpeg, Ollama, ElevenLabs.
- O Cut Clip ja tem camera em cima e jogo embaixo, Whisper, picos de volume (`audio-peak.cjs`), ganchos e
  metadados. Falta: entrada por link de VOD, varredura da VOD inteira e nota por momento.

### "$30k on YouTube without showing your face" (canal CarDown, 35 min, gravado em 15/01/2026)
https://x.com/viktorcarterr/status/2125230772780970072 (repost de terceiro no X em 24/11/2026; 61 mil views no post)
- Canal faceless de compilacoes e comentario sobre um grupo real de direcao perigosa ("Squeeze Benz", "swimming").
  Numeros mostrados no Studio: US$ 31 mil em 365 dias, 13,4 mi views, RPM US$ 2,30, ~25 videos longos (8 a 13 min).
  Shorts so para bater a monetizacao (10 mi views em ~2 meses, regra antiga). Parou de postar em out/2025 e segue
  com US$ 1 a 1,5 mil/mes (efeito perene).
- **Demanda alta e oferta quase zero** foi o motor: os criadores originais postavam 1 a 2 videos/mes e so havia 1
  compilacao no mercado. CTR inicial acima de 10% atribuido a falta de alternativa.
- **Compilacao pura**: o 1o video (2,2 mi views) foi removido por Copyright; outro removido por "Termos e politicas";
  dois ficaram com "Limited ad suitability". O autor admite que compilacao nao fica monetizada e migrou para
  comentario narrado por voz de IA (roteiro escrito a mao e melhorado por LLM, texto dividido em blocos de 2 mil
  caracteres para a voz). Confirma `monetizacao-direitos` 1 e a D8.
- **Ideias vindas dos comentarios**: a pergunta repetida "por que a policia nao pega eles?" virou um dos videos mais
  vistos. Formula de titulo repetida com outro sujeito ("Clips That Made X Famous") e miniatura copiada do proprio
  acerto anterior.
- **Tela final ligando um video ao seguinte** assim que o video passa de ~200 views (so existe em video longo).
- **Polemica como motor de comentario**: narracao com tom de fa provoca discussao; o mesmo tema derrubou a
  adequacao a anuncios em parte dos videos.
- Valor para o Cut Clip: medio. Formato diferente (video longo roteirizado, nao corte de live), uma amostra,
  numeros do proprio autor e parte do video e sorteio/newsletter. Ideias aproveitaveis: criterio de demanda/oferta
  ao escolher streamer por Marca, comentarios dos proprios Shorts como fonte de ganchos, repeticao de formula de
  titulo vencedora (backlog 2) e ligacao entre videos (backlog 9).

## Documentacao oficial (nivel C)
- **Politicas de monetizacao de canais do YouTube, conteudo reutilizado**
  (https://support.google.com/youtube/answer/1311392, lida em 20/11/2026). Resumo na skill
  `monetizacao-direitos`.
- **Claude Code, subagentes** (https://code.claude.com/docs/en/sub-agents, lida em 20/11/2026): campos
  `skills` (pre-carrega skills inteiras), `memory: project` (memoria em `.claude/agent-memory/<nome>/`),
  `tools` com `Agent` permite que um subagente chame outros, ate o limite de profundidade.
