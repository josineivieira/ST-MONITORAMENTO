'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {translate,splitStatements}=require('../postgres-sql');
test('SQL PostgreSQL preserva literais, parâmetros e conflitos',()=>{
  assert.equal(translate("SELECT '?' literal, name FROM service_types WHERE name=? COLLATE NOCASE"),"SELECT '?' literal, name FROM service_types WHERE lower(name)=lower($1)");
  assert.equal(translate("INSERT OR IGNORE INTO causes(code) VALUES (?)"),'INSERT INTO causes(code) VALUES ($1) ON CONFLICT DO NOTHING');
  assert.deepEqual(splitStatements("INSERT INTO x VALUES ('a;b'); SELECT 'd'';e';"),["INSERT INTO x VALUES ('a;b')","SELECT 'd'';e'"]);
  assert.match(translate('CREATE TABLE users(id INTEGER PRIMARY KEY, expires_at INTEGER)'),/id SERIAL PRIMARY KEY, expires_at BIGINT/);
});
