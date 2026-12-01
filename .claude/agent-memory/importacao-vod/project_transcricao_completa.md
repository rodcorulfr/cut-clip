---
name: transcricao-completa-custo
description: Custo medido da transcricao da live inteira com Whisper base (D8 plano B) e onde o E8 grava resultados
metadata:
  type: project
---
Whisper base em blocos de 600 s: 100 a 170 s por bloco com 2 lives em paralelo (medido 2026-11-20), cerca de 3,5 h para 14 h de live.
Resultado do E8 fica em dados/vod/<id>/e8-medicao.json (script scripts/medir-e8.cjs, retomavel).

**Why:** decide se fullScan (padrao no server.cjs) e viavel por live; ver [[kick-chat-replay]].
**How to apply:** ao estimar tempo de importacao ou revisar o E8, conferir e8-medicao.json antes de rodar de novo.
