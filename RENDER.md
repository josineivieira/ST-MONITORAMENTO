# Publicação no Render

O mesmo Web Service entrega a interface e a API. O PostgreSQL é um recurso separado.

No Web Service, mantenha **Root Directory vazio**, configure Build Command como
`npm --prefix backend ci`, Start Command como `npm --prefix backend start` e Health
Check como `/api/health`. Serviço e banco devem ficar na mesma região.

## Variáveis de ambiente

| Nome | Valor |
| --- | --- |
| DATABASE_URL | Internal Database URL do PostgreSQL do Render |
| NODE_VERSION | 24 |
| COOKIE_SECURE | true |
| TZ | America/Sao_Paulo (ajuste ao fuso da operação) |
| ADMIN_NAME | Nome do primeiro gestor |
| ADMIN_USERNAME | Usuário do primeiro gestor, sem espaços |
| ADMIN_PASSWORD | Senha exclusiva de 5 a 128 caracteres |

O primeiro gestor é criado somente quando o banco ainda não tem usuários. Essas
variáveis não alteram contas existentes. Após o primeiro acesso, remova
`ADMIN_PASSWORD` do ambiente; a senha cadastrada continua funcionando.
Nunca coloque a URL do banco ou senhas no Git. O arquivo `.env.example` contém
apenas exemplos; o servidor lê as variáveis configuradas no painel do Render.

As tabelas e os cadastros iniciais são criados automaticamente na inicialização.
As migrações preservam os registros existentes. O SQLite local **não é copiado**
para o PostgreSQL: uma instalação nova começa sem operações e sem os usuários locais.
O sistema recusa iniciar no Render sem `DATABASE_URL`, evitando gravar dados em
um arquivo temporário que seria perdido no próximo deploy.

## Validação e limites

Execute `npm --prefix backend test` e `npm --prefix backend run check`.
Para validar também no PostgreSQL real, defina `TEST_DATABASE_URL` com uma conexão
externa autorizada e execute os testes. A suíte usa um schema temporário exclusivo,
executa o fluxo de segurança e operações e remove esse schema ao terminar.
O usuário do banco precisa de permissão para criar schemas nesse teste.

A integração mantém as consultas síncronas do sistema existente, com a conexão
PostgreSQL em um worker dedicado. Use **uma instância** do Web Service. As consultas
são serializadas; escalar horizontalmente exige adaptar as transações e os limites
de alocação para concorrência entre instâncias. Não há retorno automático para
SQLite quando o PostgreSQL falha. Conexões externas Render usam TLS com validação
de certificado; conexões internas seguem as opções da URL fornecida pelo Render.

Após o push, acompanhe o deploy e confira nos logs `Banco PostgreSQL conectado.`.
Entre com o gestor definido nas variáveis e confira os cadastros antes de iniciar
as operações de produção.

## Logs do servidor

Em **Web Service → Logs**, cada requisição da API gera uma linha JSON com horário
UTC, `request_id`, método, rota, usuário identificado, resultado e `duration_ms`.
O mesmo identificador é retornado no cabeçalho `X-Request-Id`. O campo `action`
identifica login, início e fim de operação e de parada; outras gravações aparecem
como `record.change`, acompanhadas do método e da rota.

Procure `http.error` para falhas internas, `database.connect_failed` ou
`database.disconnected` para conexão, `database.query_failed` para consultas com
erro e `database.slow_query` para consultas com duração a partir de um segundo.
`http.request` registra também respostas 400/401/403/500. `server.ready` confirma
a inicialização. Health checks bem sucedidos são omitidos para reduzir ruído.
As consultas GET ao Ao vivo (`/api/live`) com sucesso em menos de um segundo
também são omitidas. Falhas, interrupções e consultas lentas continuam no log.

Corpos das requisições, filtros da URL, senhas, cookies e parâmetros SQL não são
registrados. Erros incluem tipo, código e localização no código, sem as mensagens
brutas que poderiam conter valores enviados. Logs novos aparecem somente após o
deploy desta versão; não recuperam ações anteriores e não enviam alertas automáticos.
