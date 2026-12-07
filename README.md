# RDAO Tempo Real — ST Capacitação e Serviços de Logística

## Configurações do gestor

A aba **Configurações** contém o editor visual de layout e telas, a identidade do
sistema, frequência de atualização, obrigatoriedade dos campos e criação de
formulários personalizados. O editor permite cor principal, fonte dos controles,
densidade, bordas dos cartões, títulos e nomes de menu, textos dos campos e ordem
e visibilidade das seções. Há prévia para computador/celular e restauração do
padrão; as mudanças só são aplicadas ao salvar. O layout é validado no servidor
e salvo em `system_settings.layout_json`, sem executar código arbitrário.

A aba **Administração** separa a edição dos registros: operações e paradas,
turnos e efetivo, cadastros e acessos. O conferente mantém somente Operação,
Meus turnos e Minha conta; as APIs administrativas exigem perfil de gestor.

- **Cancelar operação** encerra a atividade, fecha a parada aberta, libera a equipe
  e mantém o registro com motivo e data. **Excluir** remove a operação e suas
  paradas dos relatórios, exigindo motivo e identificação exata do veículo.
- Correções administrativas guardam responsável, horário, motivo e dados
  anteriores na tabela `admin_changes`. Senhas não entram nesse registro.
- Cadastros em uso não podem ser excluídos; a renomeação atualiza seus vínculos.
  Corrigir nome ou grupo de uma causa altera sua apresentação histórica.
- **Telas e formulários** permite até 25 campos por tela: texto curto/longo,
  número, data, lista e confirmação. As regras disponíveis são obrigatoriedade,
  mínimo/máximo numérico e exibição conforme o valor de outro campo. Não é um
  editor de código ou de rotinas arbitrárias.
- Publique o formulário para usá-lo na aba **Telas**, exclusiva do gestor.
  Há criação, edição e exclusão de registros, com validação no servidor.
  Telas com registros podem ser despublicadas, mas não excluídas; seus campos
  existentes e tipos são preservados para manter a leitura dos dados.

As tabelas administrativas são criadas no mesmo SQLite, sem substituir dados
existentes. Os cadastros iniciais deixam de ser reinseridos a cada reinício.

### Construtor de páginas

Em **Configurações → Criar novas telas**, o construtor visual combina até 30
componentes por página: textos/títulos, indicadores, seções de formulário,
tabelas, gráficos de barras ou anel e separadores. Os blocos podem ser arrastados,
reordenados, duplicados e distribuídos em linha inteira, metade ou um/dois terços
da largura. Há modelos iniciais e prévia ampliada para computador/celular.

- **Registros próprios**: até 25 campos por página, incluindo regras de
  obrigatoriedade, limites numéricos e exibição condicional. Indicadores podem
  contar registros, somar ou calcular a média de campos numéricos. Ações de criar,
  editar, excluir com motivo e exportar CSV são configuráveis e verificadas no
  servidor.
- **Operações existentes**: painéis de consulta com filtros de data, empresa,
  unidade e busca. Indicadores, gráficos e tabelas usam o mesmo recorte. Os
  minutos consolidados somam paradas encerradas. A alteração de operações
  permanece em Administração, respeitando as travas operacionais.
- A publicação disponibiliza a página na área **Telas** do gestor. Exportações
  incluem todos os registros filtrados, e não apenas a página da tabela.
- Duplicar uma estrutura não copia seus registros. Telas antigas continuam
  funcionando com o layout padrão; a composição é armazenada em
  `custom_screens.ui_json`. Campos com dados existentes mantêm chave e tipo, e
  uma tela com registros não pode trocar de fonte de dados.

Sistema de controle de carregamento **em tempo real**, separado do Excel
`ST_RDAO_Gestao_Operacional.xlsx` (que continua sendo usado só para
mensuração, fechamento e pagamento do pessoal — ele **não** é tempo real).

## Revisão 1.1.0 — interface profissional e correções

Esta revisão preserva o banco e os módulos da versão enviada. O visual da aplicação
com servidor foi atualizado em `frontend/professional.css`, carregado após
`styles.css`. A interface usa fontes do sistema; arquivos de fontes binárias não
são necessários nesta entrega em texto.

- Layout responsivo com cabeçalho azul-marinho, navegação por área, cartões de
  indicadores e cores de situação consistentes.
- Ajustes de legibilidade, foco de teclado e controles de toque no celular.
- Botões de quantidade respeitam os limites do campo e notificam a validação.
- Controles de efetivo ficam bloqueados durante o salvamento para evitar cliques
  repetidos com valores antigos na mesma tela.
- Durações arredondadas são normalizadas, sem exibir minutos como `00:60`.
- Falta de meta é indicada como tal; não é apresentada como meta de zero.
- Faltas do resumo operacional são somadas por função, sem compensação entre
  funções.
- JSON inválido retorna HTTP 400; corpo acima de 1 MB retorna HTTP 413.
- Datas impossíveis são recusadas na consulta de relatório.
- Cabeçalhos básicos de segurança nas respostas e remoção de `X-Powered-By`.
- A troca de senha detecta alterações concorrentes na conta.

Verificação executada: `npm run check`, `npm test` e testes de navegação em
Chromium em 1440 × 1000 e 390 × 844, com dados fictícios em banco separado.
Os testes não equivalem a uma auditoria de segurança ou de toda a operação em
produção. O ambiente de execução usado tinha Node.js 22.23.5.

### Arquivos e dados na entrega em texto

O manifesto acompanha todos os fontes, configurações, testes e documentos
selecionados. Não acompanham dependências instaladas, caches, logs, backups,
bancos de dados, fontes binárias, imagens ou PDF. `npm install` recompõe as
dependências declaradas em `backend/package.json` e `package-lock.json`.

`standalone.html` é mantido como demonstração local antiga, separada da aplicação
com servidor. Não tem autenticação nem sincronização e não deve ser usado na
operação compartilhada. Seus dados ficam no navegador.

**Atualização de uma instalação existente:** faça backup consistente antes de
substituir os fontes. Pare o servidor antes de copiar o banco; não copie apenas o
arquivo `.db` de uma instância ativa em modo WAL. Não sobrescreva o banco de
produção com um banco vazio. Esta entrega em texto não contém dados operacionais
nem credenciais reais.

## Acesso com login e regras da operação

A versão com servidor agora exige login. Os dados anteriores são preservados. O arquivo `standalone.html` continua sendo apenas a demonstração antiga, sem autenticação e sem sincronização.

1. Inicie com `cd backend` e `npm start` e abra `http://localhost:3000` no computador do servidor.
2. No primeiro acesso, crie seu gestor: nome, usuário e senha de pelo menos 10 caracteres. Não há senha padrão. O cadastro inicial é permitido somente pelo próprio servidor.
3. Na aba **Equipe e acessos**, o gestor cria os acessos de gestores e conferentes e pode desativar ou reativar contas. Desativar uma conta encerra suas sessões.
4. Cada pessoa entra com o próprio usuário. Todos podem trocar a própria senha na aba Minha conta. A troca encerra outras sessões da mesma conta.

**Permissões:** gestores administram usuários, alteram unidades/clientes e excluem turnos sem carregamentos ativos. Cada conferente abre e encerra o próprio turno, informa o efetivo previsto e presente e opera seus carregamentos. O gestor acompanha todos e administra vínculos adicionais. Painel e relatório do conferente respeitam seus turnos. Os controles são verificados na API.

**Travas:** START exige ao menos uma pessoa e efetivo presente disponível. Pessoas em carregamentos ativos, inclusive parados, permanecem alocadas até o encerramento do veículo. O mesmo veículo não pode iniciar outra operação ativa. Não é possível reduzir o efetivo abaixo da equipe alocada, encerrar/excluir um turno com veículos ativos ou alterar um turno encerrado. Pessoas paradas devem estar entre 1 e o total de pessoas daquele veículo. Quantidades e efetivo aceitam apenas inteiros não negativos; eventos encerrados não podem ser repetidos.

**Sessões:** senha armazenada com scrypt e salt individual; cookie de sessão HttpOnly e SameSite=Strict, com expiração de 12 horas; tokens de sessão armazenados por hash. Há proteção contra solicitações de outra origem, token CSRF nas alterações e limite de tentativas de login. Alterações autenticadas ficam registradas na tabela `audit_log`, sem corpos de requisição nem senhas. Os dados de usuários e sessões ficam no mesmo SQLite: inclua `backend/rdao.db` no backup. Em um domínio com HTTPS, configure `COOKIE_SECURE=true` e utilize proxy reverso.

**Verificação:** `cd backend` e `npm test` executam testes isolados de autenticação, permissões, revogação de sessões e travas operacionais.

## Organização de turnos, conferentes e acessos

- **Equipe e acessos**: o gestor cadastra os acessos e define os perfis. Busca por nome/usuário, filtros de perfil e ativo/desativado e quantidade de turnos abertos por acesso. Minha conta fica reservada à senha do próprio usuário.
- **Meus turnos / Turnos**: cada conferente abre seu próprio turno e fica vinculado automaticamente, sem depender de liberação do gestor. Informa data, unidade, cliente, horário de turno, jornada, meta e efetivo previsto/presente. Pode encerrar seu turno depois de encerrar os veículos ativos. O gestor acompanha todos os turnos.
- **Turnos independentes**: a unicidade é por data + cliente + unidade + horário de turno + usuário responsável. Dois conferentes podem abrir seus turnos na mesma unidade/data/horário; o mesmo conferente não duplica sua própria combinação. Turnos históricos sem responsável identificado permanecem intactos.
- **Operação**: veículos e paradas do turno próprio ou de turno explicitamente compartilhado pelo gestor. O responsável por cada registro vem do login e é gravado por identificador e nome, sem cadastro de nome de conferente à parte.
- **Permissões**: o conferente define o previsto e presente do próprio turno. Em um turno de outro responsável compartilhado pelo gestor, pode atualizar presentes e operar, sem alterar o planejamento. Não pode atribuir a si mesmo acesso a turnos alheios. Gestores mantêm visão completa e podem gerenciar os vínculos adicionais.
- **Travas**: não se fecha um turno com veículos ativos, não se inicia sem efetivo disponível e não se desativa um usuário ou remove seu vínculo enquanto houver operação ativa registrada por ele. Turnos encerrados ficam bloqueados para edição.

O vínculo de usuários define acesso. O efetivo conta as pessoas da operação; as duas contagens não são equivalentes. Registros antigos não são apagados ou atribuídos a um usuário por suposição.

## Visão gerencial

A aba **Gerencial** é exclusiva dos gestores, inclusive na API. Oferece períodos de até 93 dias, atalhos de 7/30 dias e filtros de unidade, cliente e turno. Compara com o período anterior de igual duração e mantém o relatório diário disponível na aba Relatório.

Inclui cumprimento ponderado de metas, déficit somado por turno, perdas em HH, cobertura do efetivo, produtividade de referência, ciclo médio dos veículos concluídos, evolução diária e comparativos por unidade, turno e cliente. O Pareto inclui percentual acumulado e prioridades até atingir 80% das perdas (no máximo cinco causas).

O plano de ação permite criar e editar ação, responsável, prazo, causa, unidade e observações; acompanhar status Aberta/Em andamento/Concluída; e identificar atrasos. Ações corporativas aparecem junto às da unidade filtrada. O plano considera todos os períodos e é armazenado no mesmo banco, com identificação do usuário responsável pelo registro.

O **Resumo executivo** abre texto para copiar. **Exportar CSV** baixa indicadores, comparações, unidades, causas, evolução, plano de ação e alertas do recorte aplicado. **Imprimir** prepara a visão gerencial, com filtros efetivamente aplicados e nota metodológica.

**Leitura dos números:** a data é a do turno de origem. Perdas consolidadas incluem paradas fechadas; paradas abertas aparecem separadamente. A capacidade considera a jornada completa, usando 8h quando ausente: por isso indicadores de turnos abertos são parciais. Efetivo é somado em pessoas por turno, sem identificação de pessoas únicas. Faltas são somadas por função, sem compensação entre funções. O cumprimento usa apenas turnos com meta positiva. Produtos de naturezas distintas não representam esforço equivalente. Sem denominador válido, indicadores aparecem como “—”.

Os alertas indicam metas ausentes, jornadas estimadas, efetivo não informado, perdas sem causa, equipe histórica inválida e perda superior à capacidade registrada. Os apontamentos não provam, isoladamente, por que uma meta não foi atingida. As sugestões são propostas de investigação; nenhuma decisão é tomada automaticamente.

## O que o sistema faz

- O **conferente** abre o turno, lança o efetivo (previsto x presente por
  função) e dá o **START** em cada contêiner/carreta com poucos toques.
- Quando o carregamento para, ele só toca no **código da causa (01–25)** e
  no número de pessoas paradas. Quase nada de digitação.
- O **gestor** entra a qualquer momento no painel **Ao vivo** e vê o que
  está carregando agora, há quanto tempo, quem é a equipe e há quanto
  tempo está parado e por quê.
- No **dia seguinte**, o **Relatório** mostra: quantidade de pessoas,
  meta atingida ou não, horas-homem perdidas separadas em
  **PROCESSO x MÃO DE OBRA**, Pareto das causas e um resumo pronto para
  copiar e enviar. Os apontamentos permitem analisar a distribuição das perdas
  entre processos, mão de obra e causas não identificadas. Eles não comprovam,
  isoladamente, a causa de um déficit de meta.

## O que tem neste pacote

| Arquivo / pasta | O que é |
|---|---|
| `standalone.html` | Arquivo único para **testar** sem servidor. Dados só neste aparelho (localStorage), **sem sincronização**. |
| `frontend/` | Telas do sistema: index.html, app.js, live.js, management.js, styles.css e professional.css. |
| `backend/` | API Node + Express + SQLite (server.js, schema.sql, package.json). |
| `SPEC.md` | Especificação técnica em texto; o PDF original foi excluído por ser binário. |
| `README.md` | Este arquivo. |

## Teste rápido (sem instalar nada)

1. Abra o arquivo `standalone.html` no navegador do celular ou do computador
   (dois cliques, ou arraste para a janela do navegador).
2. Abra um turno, lance o efetivo, dê START num veículo e registre uma parada.
3. Veja o painel Ao vivo e gere o Relatório do dia.
4. **Atenção:** o que você lançar aí fica só nesse aparelho. Para a equipe
   toda usar junto, use a versão com servidor abaixo.

## Rodar a versão com servidor (tempo real de verdade)

Pré-requisitos: **Node.js 22 ou mais novo** (o banco usa o SQLite embutido
do Node, sem custo) e npm.

```bash
cd backend
npm install
npm start
```

O sistema abre em **http://localhost:3000**.

- O banco é o arquivo `backend/rdao.db` (SQLite, criado na primeira
  execução a partir de `schema.sql`). **Faça backup consistente desse banco com o servidor parado** — é
  nele que ficam todos os turnos, carregamentos e paradas.
- Para subir de novo depois de desligar, basta rodar `npm start` de novo.
- Para parar o servidor: `Ctrl + C` no terminal.

### Como abrir no celular (na doca)

O celular precisa estar na **mesma rede Wi-Fi** do computador/servidor:

1. Descubra o IP do computador na rede (ex.: `192.168.0.10`).
2. No celular, abra o navegador e digite `http://192.168.0.10:3000`.
3. No navegador do celular, use "Adicionar à tela inicial" para criar um
   ícone do sistema, como se fosse um aplicativo.

### Como subir num servidor (para todo mundo usar de qualquer lugar)

1. Copie as pastas `frontend/` e `backend/` para o servidor (qualquer
   servidor Linux com Node 22+; pode ser uma VPS barata ou um computador
   da empresa ligado na rede).
2. No servidor: `cd backend && npm install && npm start`
   (recomendado: rodar com `pm2` ou `systemd` para o sistema reiniciar
   sozinho se o servidor reiniciar — ver `SPEC.md`, seção 12).
3. Se quiser acesso pela internet, aponte um domínio para o servidor e
   use um proxy reverso (nginx) com HTTPS. **Não exponha a porta 3000
   direto na internet**. A aplicação com servidor exige login; a demonstração
   standalone não tem login nem deve ser publicada como operação real.
4. Variáveis de ambiente (opcionais):
   - `PORT` — porta do servidor (padrão: `3000`).
   - `DB_PATH` — caminho do arquivo do banco (padrão: `backend/rdao.db`).

## API (resumo)

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/catalogs` | Causas 01–25, unidades, clientes, turnos, funções |
| POST / DELETE | `/api/catalogs` | Adicionar / remover unidade ou cliente |
| GET | `/api/shifts?date=AAAA-MM-DD` | Lista turnos |
| POST | `/api/shifts` | Abre um turno |
| PUT / DELETE | `/api/shifts/:id` | Atualiza / encerra / exclui turno |
| POST | `/api/shifts/:id/headcount` | Efetivo previsto x presente por função |
| POST | `/api/shifts/:id/loadings` | START no carregamento |
| POST | `/api/loadings/:id/finish` | Concluir ou interromper |
| POST | `/api/loadings/:id/stoppages` | Registrar parada (código + pessoas) |
| POST | `/api/stoppages/:id/end` | Retomar (encerra a parada) |
| GET | `/api/live` | Painel ao vivo (atualiza a cada 15 s no frontend) |
| GET | `/api/report?date=AAAA-MM-DD` | Relatório do dia + resumo pronto para copiar |

Detalhes de cada rota, campos e regras de cálculo: ver `SPEC.md`.

## Cadastros que já vêm prontos

- **Unidades:** ARCON, CD HINES, CD TUCUNARÉ, PA, Outra.
- **Clientes:** TCL SEMP, Outro.
- **Turnos:** Comercial, 2º Turno, 3º Turno.
- **Funções:** Batedores, Conferentes, Bipadores, Apoios operacionais, Líderes.
- **Causas:** 01 a 25, agrupadas (Equipamentos, Armazém e produtos,
  Transporte, Processos, Mão de obra, Segurança, Outras) — tabela completa
  em `SPEC.md`, seção 6.

Nenhum dado operacional real vem no pacote: turnos, carregamentos e
paradas começam zerados e nascem dos apontamentos da equipe.

## Diferença para o Excel RDAO

| | Excel RDAO | Este sistema |
|---|---|---|
| Para que serve | Mensurar, fechar e pagar o pessoal | Acompanhar ao vivo e analisar as perdas registradas |
| Quando preenche | Depois, no fechamento | Na hora, pelo conferente |
| O gestor vê agora? | Não | Sim — painel Ao vivo |
| Relatório do dia seguinte | Manual, nas abas | Automático, com resumo para copiar |

Os dois usam os mesmos cadastros e as mesmas fórmulas de HH do escopo.
