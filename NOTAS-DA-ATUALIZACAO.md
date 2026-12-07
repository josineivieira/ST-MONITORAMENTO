# Atualização 1.1.0 — recuperação e integração

Base: ZIP original enviado pelo usuário. Referência: novo HTML da conversa Genspark.

- Recuperados integralmente README.md, SPEC.md, backend/assignments.js, backend/auth.js e backend/management.js; os cinco hashes SHA-256 coincidem com o manifesto recuperável da conversa.
- Preservados schema.sql, standalone.html e módulos de operação originais; aplicado ao servidor e frontend o conjunto de correções documentadas no README. professional.css foi reconstruído a partir das descrições e trechos disponíveis; não é o CSS original integral. O layout não é uma reprodução pixel a pixel.
- Atualizados package.json e package-lock.json; incluídas verificações de JSON inválido, limite do corpo, data impossível, cabeçalhos e entrega do CSS nos testes existentes.
- Validação local com Node 22.16.0: npm run check e npm test aprovados (3 testes, incluindo verificações adicionais). A interface não foi testada em navegador nesta recuperação. As verificações em Chromium descritas no README referem-se ao trabalho reportado na conversa original, não a esta reconstrução.
- O pacote não contém dependências instaladas, caches, históricos de navegador, fontes binárias, bancos ou backups. O PDF da versão anterior foi omitido para evitar conflito com SPEC.md atualizado. Se houver banco em uso, preserve seu arquivo rdao.db e respectivos backups antes de atualizar. Não apague o banco antigo.

## Executar

No terminal, dentro de backend: `npm ci`, `npm start`. Abra http://localhost:3000. Node.js 22 ou superior. Para verificar: `npm run check` e `npm test`.
