---
name: kick-chat-replay
description: Kick replay chat endpoint found (api/v2/channels/{id}/messages?start_time), 5 s per call, WAF blocks bulk fetch (429 security policy)
metadata:
  type: project
---

Chat do replay da Kick (verificado 2026-11-20, D8 passo 1): GET https://kick.com/api/v2/channels/{channelId}/messages?start_time=ISO
sem login, devolve as mensagens de ~5 s a partir de start_time (created_at em segundos). Live: GET /api/v2/channels/{slug}/videos
da start_time e duration (ms); a duracao bate com o audio do VOD em ~2 s, offset ~0.
Varredura em massa (6 em paralelo, node fetch) levou 429 "Request blocked by security policy" depois de poucas centenas de
requisicoes; o PowerShell seguia com 200. Nao contornei (regra: parar se houver protecao).

**Why:** uma live de 15 h custa ~11 mil chamadas; o WAF trata isso como abuso.
**How to apply:** nao implementar varredura completa de chat sem decisao do usuario; preferir plano B ou amostragem lenta aprovada.
