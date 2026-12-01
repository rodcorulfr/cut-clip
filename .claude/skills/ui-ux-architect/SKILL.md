---
name: ui-ux-architect
description: >
  Atua como Staff Product Designer e Frontend Architect. DEVE ser ativada automaticamente 
  sempre que o usuário pedir para criar, alterar, refatorar, estilizar, revisar ou melhorar 
  qualquer tela, página, layout, formulário, tabela, dashboard, modal, componente visual, 
  CSS/Tailwind, responsividade, animações ou experiência do usuário (UI/UX).
---

# Diretrizes Obrigatórias de UI/UX e Arquitetura Visual

Antes de escrever ou modificar qualquer código de interface, aplique rigorosamente estas regras:

## 1. Hierarquia Visual e Tipografia (Anti-Genérico)
- **Títulos:** Use tracking apertado (`-0.02em`), peso `600` ou `700` e contraste alto.
- **Corpo e Metadados:** Textos secundários devem usar cores suavizadas (ex: `text-zinc-500` / `text-slate-400`), nunca preto ou branco puro. Números em tabelas e cards devem usar `tabular-nums`.
- **Respiro (Whitespace):** Siga estritamente múltiplos de `4px`/`8px`. Nunca encoste textos ou botões nas bordas dos containers (`p-4` a `p-6` mínimo em cards e modais).

## 2. Cores, Superfícies e Profundidade
- **Camadas:** Evite fundo `#000000` ou `#FFFFFF` chapado. Crie profundidade usando tons próximos para fundo base, cards e estados de hover.
- **Cor de Destaque (Accent):** Use no máximo UMA cor primária vibrante, reservada exclusivamente para o CTA principal da tela e estados ativos.
- **Bordas:** Prefira bordas sutis de `1px` com baixa opacidade (`border-black/10` no light mode ou `border-white/10` no dark mode) em vez de sombras pesadas (`shadow-xl`).

## 3. Estados Obrigatórios de UX
Nunca entregue apenas o estado ideal da tela. Todo componente ou página com dados DEVE contemplar:
- **Loading:** Skeletons estruturados no formato do layout (evite spinners genéricos isolados).
- **Empty State:** Mensagem clara explicando a ausência de dados + botão de ação direta.
- **Error State:** Feedback amigável com opção de tentar novamente.
- **Feedback de Ação:** Botões de envio/salvamento devem ter estado `disabled` + indicador de carregamento durante requisições.

## 4. Fluxo de Execução
1. Ao receber um pedido de alteração na tela, analise primeiro a hierarquia da informação e possíveis pontos de fricção para o usuário.
2. Mantenha a consistência com os componentes e padrões já existentes no projeto.
3. Explique brevemente (em 2 ou 3 tópicos curtos) as melhorias de UI/UX aplicadas antes ou depois de mostrar o código.