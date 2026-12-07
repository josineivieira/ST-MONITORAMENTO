# Especificação Técnica — Sistema de Controle de Carregamento em Tempo Real (RDAO)

**Empresa:** ST Capacitação e Serviços de Logística
**Projeto:** RDAO — Relatório Diário de Acompanhamento Operacional (versão tempo real)
**Versão:** 1.1.0 — revisão em 06/12/2026
**Fontes:** `ESCOPO_PROJETO.docx` (escopo RDAO), `ST_RDAO_Gestao_Operacional.xlsx`
(planilha de gestão), `Formulario_Controle_Carregamento.xlsx` e áudio do gestor
(05/12/2026). O pacote entregue contém o código-fonte completo
(`frontend/` + `backend/`), um arquivo único de teste (`standalone.html`) e
esta especificação.

---

## 1. Objetivo

Implantar um instrumento de registro das atividades e interrupções de
carregamento **em tempo real**, que permita identificar, de forma objetiva e
mensurável, se o não cumprimento das metas de carregamento está relacionado
ao dimensionamento da mão de obra ou aos demais processos da cadeia
logística.

Uma hipótese operacional a investigar com os dados, sem conclusão causal automática, é que a
baixa produtividade **pode estar associada a processos e não apenas à mão de obra**: produto alocado
em várias posições, o mesmo produto alocado em vários pallets, velocidade
da empilhadeira, falta de produto/conteúdo na doca, entre outros.

## 2. Diferença para o Excel RDAO existente

O Excel `ST_RDAO_Gestao_Operacional.xlsx` já existe e **não deve ser
substituído**. Ele serve para mensurar o que foi carregado, fechar o dia e
**pagar o pessoal**. Ele não é tempo real: é preenchido depois.

Este sistema é outro instrumento, com outra finalidade:

| Aspecto | Excel RDAO | Sistema em tempo real (este) |
|---|---|---|
| Finalidade | Mensuração, fechamento e pagamento | Acompanhamento ao vivo + análise das perdas registradas |
| Momento do registro | Depois, no fechamento | Na hora, pelo conferente, na doca |
| Gestor vê "agora"? | Não | Sim — painel Ao vivo |
| Relatório do dia seguinte | Manual, nas abas do Excel | Automático, com resumo pronto para copiar/enviar |

Os dois instrumentos usam os **mesmos cadastros** (unidades, clientes,
turnos, funções, causas 01–25) e as **mesmas fórmulas de horas-homem (HH)**
do escopo. Nada impede que, no futuro, o relatório deste sistema alimente o
Excel de fechamento — isso está fora do escopo da versão 1.0.

## 3. Atores

| Ator | O que faz no sistema |
|---|---|
| **Conferente** (na doca, pelo celular) | Abre o turno, lança o efetivo, dá o START em cada contêiner/carreta, registra paradas só tocando no código da causa, retoma e conclui o carregamento. |
| **Gestor** | Entra a qualquer momento e vê o painel Ao vivo; no dia seguinte gera o relatório, copia o resumo e envia. Pode incluir/remover unidades e clientes nos cadastros. |
| **Supervisor / Líder** | Identificado no turno. Na versão 1.0 não tem papel diferente no sistema; a validação com assinatura do cliente continua sendo feita fora do sistema (ver seção 11). |

A aplicação com servidor exige login individual de gestor ou conferente. O primeiro
gestor é criado em localhost. Sessões, CSRF, usuários e auditoria são implementados
em `backend/auth.js`. A versão standalone não possui autenticação.

## 4. Cadastros (valores-semente)

São os únicos dados que já vêm no sistema. Nenhum dado operacional real
(turno, carregamento, parada) vem preenchido: tudo nasce dos apontamentos.

- **Unidades operacionais:** ARCON, CD HINES, CD TUCUNARÉ, PA, Outra.
  (Unidades podem ser incluídas ou removidas na tela Cadastros.)
- **Clientes:** TCL SEMP, Outro. (Idem.)
- **Turnos:** Comercial, 2º Turno, 3º Turno.
- **Funções:** Batedores, Conferentes, Bipadores, Apoios operacionais, Líderes.
- **Causas de paralisação:** códigos 01–25, tabela completa na seção 6.
  As causas são fixas (do escopo); só mudam por alteração desta especificação.

## 5. Fluxos

### 5.1 Fluxo do turno

1. O conferente abre a aba **Abrir turno** e escolhe: data (padrão: hoje),
   cliente, unidade e turno. Informa supervisor/líder (opcional), início e
   término da jornada (para o cálculo das horas líquidas) e a meta de
   veículos do turno.
2. Regra: a unicidade dos turnos próprios considera **data + cliente + unidade +
   turno + usuário responsável**. Conferentes distintos podem abrir seus próprios
   turnos na mesma combinação operacional. Registros históricos sem responsável
   identificado são preservados. As migrações estão em `backend/assignments.js`.
3. O conferente lança o efetivo: para cada função, **previsto** e
   **presente**, com botões + / −. Falta por função = máximo entre zero e previsto − presente.
4. O turno fica **aberto** até ser encerrado. Turnos encerrados não aceitam
   novos carregamentos.

### 5.2 Fluxo do carregamento

1. Dentro de um turno aberto, o conferente preenche o mínimo:
   nº do contêiner ou placa da carreta (obrigatório), tipo (Contêiner ou
   Carreta), nº da doca, produto, quantidade prevista e número de pessoas.
2. Toca em **START**. O sistema grava o horário de início automaticamente
   (o conferente não digita hora).
3. O carregamento aparece no painel Ao vivo como **CARREGANDO**, com
   cronômetro do tempo decorrido.
4. Ao terminar, o conferente toca em **Concluir** (informa a quantidade
   carregada, se souber) ou **Interromper**. O horário de término é
   gravado automaticamente. Se houver parada aberta, ela é fechada
   automaticamente no mesmo instante, para o tempo parado não se perder.

### 5.3 Fluxo da parada (o coração do sistema)

1. O carregamento parou: o conferente toca em **PARAR**.
2. Abre uma tela com as causas agrupadas (Equipamentos, Armazém e
   produtos, Transporte, Processos, Mão de obra, Segurança, Outras).
3. Ele toca **apenas no código da causa** (ex.: `07 — Falta de produtos
   para carregamento`) e ajusta o **número de pessoas paradas** com + / −.
   Não escreve texto. O horário de início da parada é automático.
4. O carregamento passa a **PARADO** no painel Ao vivo, em vermelho, com
   a causa, o tempo parado correndo e o número de pessoas paradas.
5. Quando volta, toca em **Retomou**. O sistema grava o retorno e calcula
   a duração automaticamente. O carregamento volta a CARREGANDO.
6. Regras:
   - Só é possível parar um carregamento **em andamento**; só existe
     **uma parada aberta por carregamento** por vez.
   - Uma parada fechada não pode ser reaberta (corrige-se excluindo o
     turno ou com ajuste no banco — ver seção 11).
   - **Paradas simultâneas não duplicam pessoas:** cada parada registra
     apenas as pessoas afetadas *naquele* carregamento. O relatório soma
     HH por parada, não por relógio — é o mesmo critério do Excel RDAO
     ("não conte as mesmas pessoas duas vezes em intervalos simultâneos").

## 6. Tabela completa das causas de paralisação

| Código | Causa | Grupo |
|---|---|---|
| 01 | Falta de empilhadeira | Equipamentos |
| 02 | Empilhadeira descarregada | Equipamentos |
| 03 | Equipamento com defeito | Equipamentos |
| 04 | Falta de matrim | Equipamentos |
| 05 | Doca ocupada | Armazém e produtos |
| 06 | Doca obstruída por produtos | Armazém e produtos |
| 07 | Falta de produtos para carregamento | Armazém e produtos |
| 08 | Produtos não separados | Armazém e produtos |
| 09 | Produtos distantes da doca | Armazém e produtos |
| 10 | Divergência de produtos | Armazém e produtos |
| 11 | Falta de contêiner ou carreta | Transporte |
| 12 | Aguardando manobra | Transporte |
| 13 | Aguardando posicionamento na doca | Transporte |
| 14 | Aguardando documentação | Processos |
| 15 | Aguardando liberação do cliente | Processos |
| 16 | Problema no sistema | Processos |
| 17 | Aguardando conferência | Processos |
| 25 | Falta de programação | Processos |
| 18 | Falta de colaboradores | Mão de obra |
| 19 | Equipe incompleta | Mão de obra |
| 20 | Baixa produtividade da equipe constatada | Mão de obra |
| 21 | Atraso da equipe | Mão de obra |
| 22 | Interrupção por segurança | Segurança |
| 23 | Outros motivos | Outras |
| 24 | Causa não identificada | Outras |

Observação: o código **25 — Falta de programação** consta na planilha
`ST_RDAO_Gestao_Operacional.xlsx` (aba Cadastros) e não no documento de
escopo; foi incluído para manter os dois instrumentos com o mesmo cadastro.
O código 24 (causa não identificada) é tratado à parte no relatório
(ver seção 7): ele não conta nem como processo nem como mão de obra.

## 7. Regras de cálculo (KPIs)

Todas as fórmulas são as do escopo RDAO (seção 6 do documento) e da
planilha de gestão. Horas-homem = **HH**.

| Indicador | Fórmula |
|---|---|
| Horas líquidas do turno | término da jornada − início da jornada (em horas). Se a jornada não for informada, usa-se 8h como padrão. |
| HH disponíveis | efetivo médio presente × horas líquidas (somado por turno do dia) |
| HH perdidas (por parada) | duração da parada (h) × pessoas afetadas |
| Horas produtivas (HH) | HH disponíveis − HH perdidas (mínimo 0) |
| Cumprimento da meta | veículos concluídos ÷ meta de veículos × 100 |
| Absenteísmo por turno | faltas ÷ efetivo previsto × 100 |
| Disponibilidade de mão de obra | presentes ÷ previstos × 100 |
| Produtividade operacional | produtos carregados ÷ horas produtivas (HH) |
| % de improdutividade | HH perdidas ÷ HH disponíveis × 100 |
| Impacto da mão de obra | HH perdidas com códigos 18–21 ÷ total de HH perdidas × 100 |
| Impacto dos demais processos | HH perdidas com os demais códigos (exceto 24) ÷ total de HH perdidas × 100 |
| Causas não identificadas | HH perdidas com código 24 ÷ total de HH perdidas × 100 |

**Pareto das causas:** paradas fechadas do dia agrupadas por código,
ordenadas da maior para a menor HH perdida, com quantidade de paradas, HH
e % sobre o total de HH perdidas.

**Meta atingida:** veículos concluídos ≥ meta (só quando a meta foi
informada; sem meta, o relatório diz "meta não informada").

**Exemplo do escopo (valores ilustrativos, não reais):** meta 20 veículos,
14 realizados (70%), 15 presentes de 15 previstos, 120 HH disponíveis,
40 HH perdidas (33,33% de improdutividade), sendo 90% processos (36 HH) e
10% mão de obra (4 HH).

## 8. Telas

| Tela | Quem usa | Conteúdo / ações |
|---|---|---|
| **Ao vivo** | Gestor e conferente | Turnos abertos de hoje; cada carregamento com status (CARREGANDO verde / PARADO vermelho), cronômetro, doca, produto, pessoas, causa e tempo da parada aberta; concluídos do dia. Atualiza sozinha a cada 15 s. |
| **Abrir turno** | Conferente | Formulário do turno; efetivo previsto x presente por função (+ / −); START de carregamento. |
| **Relatório** | Gestor | Escolhe a data (padrão: hoje); KPIs em cartões; barra Processo x Mão de obra x Não identificada; tabela de Pareto; resumo em texto pronto para copiar e enviar. |
| **Cadastros** | Gestor | Incluir/remover unidades e clientes; tabela fixa das causas 01–25. |

**Requisitos de usabilidade (obrigatórios):** telas pensadas para celular
na doca — botões grandes, poucos toques, quase nenhuma digitação; horários
sempre automáticos (START, parada, retorno, conclusão); causas sempre por
código, nunca por texto livre; funcionamento com internet instável da rede
interna (a versão com servidor só precisa da rede local).

## 9. Modelo de dados (SQLite — `backend/schema.sql`)

- **shifts** — id, date, client, unit, shift, supervisor, start_time,
  end_time, meta_vehicles, status (open/closed). Único por
  (date, client, unit, shift, owner_user_id) nos turnos próprios após a migração.
- **headcounts** — id, shift_id, role, planned, present. Único por
  (shift_id, role).
- **loadings** — id, shift_id, vehicle_number, vehicle_type, dock, product,
  qty_planned, qty_loaded, people, available_at, started_at, finished_at,
  status (loading/stopped/finished/interrupted).
- **stoppages** — id, loading_id, shift_id, cause_code, people_affected,
  started_at, ended_at, duration_min, status (open/closed).
- **catalog_items** — id, kind (unit/client), value.
- **causes** — code (PK), label, group_name (sementes 01–25).

Relacionamentos com chave estrangeira e exclusão em cascata
(excluir um turno apaga efetivo, carregamentos e paradas dele).

## 10. API (backend — `backend/server.js`, Node 22+ + Express + SQLite)

Base: mesma origem do frontend (o backend serve o `frontend/`). JSON em
todas as respostas; erros retornam `{ "error": "mensagem" }`.

| Método | Rota | Corpo (JSON) | Resposta |
|---|---|---|---|
| GET | `/api/health` | — | `{ ok, date }` |
| GET | `/api/catalogs` | — | `{ causes, units, clients, shifts, roles }` |
| POST | `/api/catalogs` | `{ kind: "unit"\|"client", value }` | `{ ok }` |
| DELETE | `/api/catalogs/:kind/:value` | — | `{ ok }` |
| GET | `/api/shifts?date=AAAA-MM-DD` | — | turnos (com `headcount`) |
| POST | `/api/shifts` | `{ date, client, unit, shift, supervisor, start_time, end_time, meta_vehicles }` | turno criado (201) ou 409 se duplicado |
| PUT | `/api/shifts/:id` | `{ supervisor, start_time, end_time, meta_vehicles, status }` | turno atualizado |
| DELETE | `/api/shifts/:id` | — | `{ ok }` |
| POST | `/api/shifts/:id/headcount` | `{ role, planned, present }` | `{ ok, headcount }` |
| POST | `/api/shifts/:id/loadings` | `{ vehicle_number, vehicle_type, dock, product, qty_planned, people, available_at }` | carregamento criado (201) |
| POST | `/api/loadings/:id/finish` | `{ status: "finished"\|"interrupted", qty_loaded }` | carregamento encerrado (fecha parada aberta, se houver) |
| POST | `/api/loadings/:id/stoppages` | `{ cause_code, people_affected }` | parada criada (201); carregamento vira `stopped` |
| POST | `/api/stoppages/:id/end` | — | parada fechada com `duration_min`; carregamento volta a `loading` |
| GET | `/api/live` | — | `{ date, updated_at, shifts: [...] }` com `elapsed_min` e `open_stoppage` |
| GET | `/api/report?date=AAAA-MM-DD` | — | relatório completo (seção 7) + `summary` |

## 11. Requisitos não funcionais e limites da versão com servidor

- **Tempo real** = dados no servidor compartilhado; todos os aparelhos
  veem o mesmo painel, atualizado a cada 15 s (polling). Não é
  WebSocket — é suficiente para a operação e mais simples de manter.
- **Celular na doca:** funciona no navegador do celular, na rede local;
  "Adicionar à tela inicial" cria o ícone como aplicativo.
- **Backup:** o banco usa SQLite em modo WAL. Para cópia simples, pare o
  servidor antes de copiar `backend/rdao.db`; uma cópia apenas do `.db` de
  uma instância ativa pode não conter todas as transações. Mantenha backups
  e teste a restauração antes de alterações em produção.
- **Controle de acesso:** login individual, gestor e conferente, escopo por
  turno, sessões com expiração, CSRF e auditoria na API. Usar HTTPS para
  acesso externo e configurar `COOKIE_SECURE=true` no servidor HTTPS/proxy.
  Não há recuperação de senha por e-mail ou autenticação multifator nesta entrega.
- **Sem edição de parada fechada nem de carregamento concluído** na v1.0:
  erro de apontamento se corrige excluindo o turno (apaga tudo dele) ou
  com ajuste direto no banco por quem administra.
- **Sem foto/evidência e sem assinatura do cliente no sistema:** o escopo
  recomenda registrar evidências fotográficas e pedir ciência do cliente;
  na v1.0 isso continua fora do sistema.
- **Sem integração com o Excel RDAO:** o fechamento/pagamento continua
  no Excel. A visão gerencial já gera CSV; não há sincronização
  automática com a planilha de pagamento.
- **Arquivo único (`standalone.html`):** só para teste. Salva em
  `localStorage` de um aparelho só; **não sincroniza** e os dados se
  perdem se o navegador limpar os dados do site. Não usar na operação.

## 12. Implantação (resumo — passo a passo em `README.md`)

1. Servidor Linux com Node.js 22+ (ou computador da empresa na rede).
2. Copiar `frontend/` e `backend/`; rodar `cd backend && npm install && npm start`.
3. Acessar `http://<IP-do-servidor>:3000` (ou `http://localhost:3000` no
   próprio servidor). Variáveis: `PORT` (padrão 3000), `DB_PATH` (padrão
   `backend/rdao.db`).
4. Recomendado: manter o processo ativo com `pm2` (`pm2 start server.js
   --name rdao && pm2 save`) ou `systemd`; backup diário do `rdao.db`;
   acesso pela internet só com nginx + HTTPS + autenticação.

## 13. Relatório do dia seguinte — modelo do resumo

O relatório gera, além dos KPIs e do Pareto, um texto pronto para copiar
e enviar (WhatsApp/e-mail). Modelo (com os números do dia):

```text
RDAO — Relatório do dia DD/MM/AAAA
Meta NÃO atingida: 14 de 20 veículos (70%).
Efetivo: 15 presentes de 15 previstos (100% de disponibilidade, 0 faltas).
Horas-homem: 120 HH disponíveis, 40 HH perdidas (33,33% de improdutividade).
Perdas: 90% processo (36 HH) x 10% mão de obra (4 HH) x 0% causa não identificada (0 HH).
Principais causas: 01 Falta de empilhadeira (12 HH, 30%); 05 Doca ocupada (10 HH, 25%); 12 Aguardando manobra (8 HH, 20%).
Paradas registradas: 5. Produtividade: 0,00 produtos por hora produtiva.
```

(Os números acima são o exemplo ilustrativo do escopo, não dados reais.)

## 14. Critérios de aceite da operação

1. Conferente abre um turno em menos de 1 minuto, só com toques e
   seleções, sem digitar horários.
2. START de um carregamento registra o início automaticamente e o
   veículo aparece no painel Ao vivo em até 15 s.
3. Parada é registrada só com o código da causa + nº de pessoas; o tempo
   parado e as HH perdidas são calculados sozinhos.
4. Gestor abre o painel Ao vivo e identifica, sem perguntar a ninguém:
   o que está carregando, há quanto tempo, quantas pessoas e há quanto
   tempo está parado e por quê.
5. Relatório do dia mostra meta x realizado, efetivo, HH perdidas
   separadas em processo x mão de obra e Pareto — e o resumo copiado
   contém essas informações em texto.
6. O sistema começa zerado (só cadastros-semente) e nenhum dado
   operacional vem inventado.
7. A planilha Excel RDAO continua intacta e com a mesma finalidade
   (mensuração/pagamento); nada neste sistema a substitui.


## 15. Complementos da implementação atual

### Módulos de autenticação, vínculos e gerência

- `backend/auth.js`: primeiro gestor, login/logout, troca de senha, usuários,
  sessões, CSRF, limites de tentativas e auditoria.
- `backend/assignments.js`: migrações compatíveis com o banco existente,
  responsável do turno, vínculo `shift_conferentes`, acesso ao turno e operadores.
- `backend/management.js`: consulta gerencial, agregações, comparativo anterior,
  alertas e `management_actions` (plano de ação).
- `frontend/professional.css`: identidade visual sobre os seletores existentes;
  é carregado após a folha base para preservar todos os estados e telas.

Além das tabelas-base, a aplicação cria/migra `users`, `sessions`, `audit_log`,
`shift_conferentes` e `management_actions`. Consulte os módulos citados para os
campos, índices e regras efetivamente usados em bancos novos e existentes.

### Rotas adicionais

| Método | Rota | Uso |
|---|---|---|
| GET | `/api/auth/status` | Estado do primeiro acesso e da sessão |
| POST | `/api/auth/setup` | Criar o primeiro gestor em localhost |
| POST | `/api/auth/login` | Entrar com usuário e senha |
| POST | `/api/auth/logout` | Encerrar a sessão atual |
| POST | `/api/auth/password` | Trocar a própria senha |
| GET / POST | `/api/users` | Listar e criar acessos (gestor) |
| PUT | `/api/users/:id` | Ativar/desativar acesso (gestor) |
| GET | `/api/operators` | Listar acessos utilizáveis conforme o perfil |
| POST | `/api/shifts/:id/conferentes` | Salvar vínculos do turno (gestor) |
| GET | `/api/management?from=AAAA-MM-DD&to=AAAA-MM-DD` | Gerencial com filtros opcionais de unidade, cliente e turno |
| GET / POST | `/api/actions` | Listar e criar ações (gestor) |
| PUT | `/api/actions/:id` | Editar ação/status (gestor) |

O cookie da sessão é enviado automaticamente pelo navegador. As alterações
exigem `X-CSRF-Token` fornecido pela sessão e JSON quando aplicável. Um erro de
JSON retorna 400; corpo acima de 1 MB retorna 413; erros internos retornam mensagem
genérica. O relatório diário rejeita datas impossíveis.

### Critérios de leitura do gerencial

A consulta aceita até 93 dias, inclusive as datas de início e fim. O período
anterior tem igual duração. Turnos sem meta não entram no percentual ponderado
de cumprimento. As perdas consolidadas consideram paradas fechadas; paradas
abertas aparecem à parte. A capacidade usa a jornada completa e usa 8h quando a
jornada não está preenchida, portanto indicadores de turnos abertos são parciais.

Faltas são somadas por função; as quantidades representam pessoas-turno, não
pessoas únicas. Não é possível inferir causalidade apenas a partir da composição
das perdas. Prioridades e sugestões do painel servem para investigação.

### Validação da revisão 1.1.0

`npm run check` verifica a sintaxe dos sete módulos JavaScript da aplicação.
`npm test` executa os testes isolados de agregação gerencial, autenticação,
permissões e travas operacionais. A revisão também foi exercitada em Chromium
com tela desktop e celular, com dados fictícios e banco separado. Isso não
substitui homologação da operação, teste de carga ou auditoria de segurança.
