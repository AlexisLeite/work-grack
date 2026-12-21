import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const dir = fs.mkdtempSync(os.tmpdir() + "/work-check-");
fs.writeFileSync(dir + "/key", "testkey");
const base = "http://127.0.0.1:14189",
  resource = base + "/mcp",
  redirect = "http://127.0.0.1:14200/callback";
const child = spawn("node", ["server/index.js"], {
  env: {
    ...process.env,
    APP_ORIGIN: base,
    NODE_V8_COVERAGE: process.env.COVERAGE_DIR,
    PORT: "14189",
    DB_PATH: dir + "/db",
    ACTIVATION_FILE: dir + "/key",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("startup");
    }),
  ]);
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  const p = await browser.newPage();
  await globalThis.trackPage?.(p);
  p.setDefaultTimeout(5000);
  p.on("pageerror", console.error);
  await p.route(redirect + "**", (r) => r.fulfill({ body: "ok" }));
  await p.goto(base + "/#activar=testkey");
  const password = crypto.randomUUID();
  await p.locator("[name=username]").fill("alexis");
  await p.locator("[name=password]").fill(password);
  await p.locator("[name=repeat]").fill(password);
  await globalThis.snapshot?.(p);
  await p.locator("button").click();
  await p.getByLabel("Nombre del proyecto").fill("Pruebas");
  await p.getByText("Crear proyecto", { exact: true }).click();
  await p.getByTitle("Cambiar proyecto activo").waitFor();
  assert.equal((await p.request.get(resource)).status(), 401);
  const client = await (
    await fetch(base + "/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Test",
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
      }),
    })
  ).json();
  assert.ok(client.client_id, JSON.stringify(client));
  const verifier = randomBytes(32).toString("base64url");
  const params = {
    client_id: client.client_id,
    redirect_uri: redirect,
    resource,
  };
  const url =
    base +
    "/authorize?" +
    new URLSearchParams({
      ...params,
      response_type: "code",
      state: "test",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
  async function token(data) {
    return fetch(base + "/token", {
      method: "POST",
      body: new URLSearchParams({ ...params, ...data }),
    });
  }
  async function approve(duration) {
    await globalThis.snapshot?.(p);
    await p.goto(url);
    await p.locator("select").selectOption(duration);
    await globalThis.snapshot?.(p);
    await p.getByText("Autorizar", { exact: true }).click();
    await p.waitForURL(redirect + "**");
    const q = new URL(p.url()).searchParams;
    assert.equal(q.get("state"), "test");
    const form = {
      code: q.get("code"),
      code_verifier: verifier,
      grant_type: "authorization_code",
    };
    assert.equal(
      (await token({ ...form, code_verifier: "a".repeat(43) })).status,
      400,
    );
    const t = await (await token(form)).json();
    assert.ok(t.access_token, t.error_description);
    assert.equal((await token(form)).status, 400);
    return t;
  }
  await globalThis.snapshot?.(p);
  await p.goto(url);
  await p.getByText("Cancelar", { exact: true }).click();
  await p.waitForURL(redirect + "**");
  assert.equal(new URL(p.url()).searchParams.get("error"), "access_denied");
  const t = await approve("month");
  console.log("Autorización completada");
  const sdk = new Client({ name: "test", version: "1" });
  await sdk.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { Authorization: "Bearer " + t.access_token } },
    }),
  );
  assert.match(sdk.getInstructions(), /list_projects/);
  assert.match(sdk.getInstructions(), /update_task/);
  assert.match(sdk.getInstructions(), /todas las casillas estén marcadas/);
  assert.doesNotMatch(sdk.getInstructions(), /delete_task/);
  const tools = (await sdk.listTools()).tools;
  assert.ok(!tools.some((x) => x.name === "delete_task"));
  const call = async (name, args = {}) => {
    const r = await sdk.callTool({ name, arguments: args });
    assert.ok(!r.isError, r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  await globalThis.snapshot?.(p);
  await p.goto(base);
  await p.locator("nav").waitFor();
  const { projects } = await call("list_projects");
  const { id } = await call("create_task", {
    title: "MCP Test",
    projectId: projects[0].id,
  });
  await p.getByText("MCP Test").first().waitFor();
  assert.equal((await call("list_tasks")).total, 1);
  assert.equal((await call("list_tasks", { responsibility: "unassigned" })).total, 1);
  const claimed = await call("update_task", { id, assignment: "claim", urgent: true });
  assert.equal(claimed.assignee, "alexis");
  assert.equal((await call("list_tasks", { responsibility: "mine", urgent: true })).total, 1);
  assert.equal((await call("list_tasks", { responsibility: "unassigned" })).total, 0);
  await call("update_task", { id, assignment: "release", urgent: false });
  assert.equal((await call("search_tasks", { query: "MCP" })).total, 1);
  assert.equal((await call("get_task", { id })).title, "MCP Test");
  await call("update_task", { id, body: "- [x] Probado" });
  await call("start_timer", { id });
  await call("stop_timer", { id });
  await call("get_time_report", {
    from: "2025-01-01T00:00:00Z",
    to: "2029-01-01T00:00:00Z",
  });
  await call("complete_task", { id });
  await sdk.close();
  const refresh = {
    grant_type: "refresh_token",
    refresh_token: t.refresh_token,
  };
  const next = await (await token(refresh)).json();
  assert.ok(next.access_token);
  assert.equal((await token(refresh)).status, 400);
  await p.getByTitle("Integraciones MCP").click();
  await p.getByText("Revocar acceso").click();
  await p.getByText("No hay aplicaciones autorizadas.").waitFor();
  const status = async (t) =>
    (
      await fetch(resource, {
        headers: { authorization: "Bearer " + t.access_token },
      })
    ).status;
  assert.equal(await status(next), 401);
  await p.keyboard.press('Escape');
  await p.locator('.integrations').waitFor({state:'detached'});
  for (const [name, sign] of [['Proyectos',1],['Usuarios',1],['Proyectos',-1],['Lista de tareas',-1],['Usuarios',1],['Trabajo',-1]]) {
    await p.getByRole('link',{name,exact:true}).click();
    await p.waitForFunction(() => document.getAnimations().some(a=>a.animationName==='page-in'));
    const distance=await p.evaluate(()=>new DOMMatrix(document.getAnimations().find(a=>a.animationName==='page-in').effect.getKeyframes()[0].transform).m41);
    assert.equal(Math.sign(distance),sign,name);
    await p.waitForFunction(()=>!document.documentElement.dataset.tab);
  }
  await (await import("./board.mjs")).checkBoard(p);
  const legacy = new DatabaseSync(dir + "/db");
  legacy
    .prepare("INSERT INTO registration(token,expires) VALUES(?,?)")
    .run("0".repeat(56) + "abcdef12", Date.now() + 600000);
  legacy.close();
  await (await import("./projects.mjs")).checkProjects(p, browser, base);
  await (await import("./interactions.mjs")).interactions(p);
  await (await import("./validation.mjs")).validation(p, base);
  const session = await approve("session");
  assert.equal(await status(session), 405);
  await globalThis.snapshot?.(p);
  await p.goto(base);
  await p.getByTitle("Cerrar sesión").click();
  await p.locator("[name=password]").waitFor();
  assert.equal(await status(session), 401);
  await globalThis.snapshot?.(p);
  await p.goto(url);
  await p.locator("[name=username]").fill("alexis");
  await p.locator("[name=password]").fill(password);
  await p.getByText("Entrar", { exact: true }).click();
  await p.getByText("Autorizar", { exact: true }).waitFor();
  console.log(
    "OAuth, PKCE, MCP, SSE, refresh, revocación y cierre de sesión OK",
  );
} finally {
  await globalThis.endCoverage?.();
  await browser?.close();
  child.kill();
  if (child.exitCode === null) await once(child, "exit");
  fs.rmSync(dir, { recursive: true, force: true });
}
