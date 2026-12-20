import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { openDb } from "../server/db.js";
const dir = mkdtempSync(tmpdir() + "/work-migration-");
try {
  const file = dir + "/old.db";
  const old = new DatabaseSync(file);
  old.exec(readFileSync("server/schema.sql", "utf8"));
  old.exec(`CREATE TABLE account(id INTEGER PRIMARY KEY,salt TEXT,hash BLOB);
 INSERT INTO account VALUES(1,'salt',X'01');
 CREATE TABLE session(hash TEXT PRIMARY KEY, expires INTEGER);
 CREATE TABLE oauth_grant(id INTEGER PRIMARY KEY);
 INSERT INTO oauth_grant VALUES(1);
 INSERT INTO project(name) VALUES('Original');
 UPDATE workspace SET theme='dark',active_project_id=1;
 INSERT INTO task(title,project_id,status_id,color_id) VALUES('Anterior',1,2,1);`);
  old.close();
  for (let i = 0; i < 2; i++) {
    const db = openDb(file);
    const s = db.forUser(1).state();
    assert.equal(s.username, "alexis");
    assert.equal(s.projects[0].owned, 1);
    assert.equal(s.tasks[0].title, "Anterior");
    assert.equal(s.activeProjectId, 1);
    assert.equal(s.theme, "dark");
    db.close();
  }
  const read = new DatabaseSync(file, { readOnly: true });
  assert.equal(read.prepare("SELECT person FROM oauth_grant").get().person, 1);
  assert.deepEqual(read.prepare("PRAGMA foreign_key_check").all(), []);
  read.close();
} finally {
  rmSync(dir, { recursive: true, force: true });
}
