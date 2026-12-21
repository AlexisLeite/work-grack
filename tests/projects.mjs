import assert from "node:assert/strict";
export async function checkProjects(p, browser, base) {
  const projects = (page) =>
    page.getByRole("link", { name: "Proyectos" }).click();
  await projects(p);
  const toggles = p.locator(".project-toggle");
  await toggles.first().click();
  await toggles.nth(1).click();
  assert.equal(await p.locator(".members[data-open=true]").count(), 2);
  await toggles.first().click();
  assert.equal(await p.locator(".members[data-open=true]").count(), 1);
  await p.getByRole("button", { name: "Nuevo proyecto" }).click();
  await p.mouse.click(5, 5);
  await p.locator(".project-dialog").waitFor({ state: "detached" });
  const users = () => p.getByRole("link", { name: "Usuarios" }).click();
  await globalThis.snapshot?.(p);
  await users();
  await p.getByText("Enlace · …abcdef12").waitFor();
  p.once("dialog", (d) => d.accept());
  await p.getByText("Reemplazar").click();
  await p.getByRole("textbox", { name: "Enlace de registro" }).waitFor();
  p.once("dialog", (d) => d.accept());
  await p.getByTitle("Revocar enlace").click();
  await p.getByText("No hay enlaces activos.").waitFor();
  await p.getByText("Generar enlace").click();
  const link = await p
    .getByRole("textbox", { name: "Enlace de registro" })
    .inputValue();
  await p.reload();
  assert.equal(
    await p.getByRole("textbox", { name: "Enlace de registro" }).inputValue(),
    link,
  );
  await p.getByText("Generar enlace").click();
  await p.getByTitle("Revocar enlace").nth(1).waitFor();
  p.once("dialog", (d) => d.accept());
  await p.getByTitle("Revocar enlace").first().click();
  await p.getByTitle("Revocar enlace").nth(1).waitFor({ state: "detached" });
  const other = await browser.newPage();
  await globalThis.trackPage?.(other);
  other.setDefaultTimeout(5000);
  await other.goto(link);
  const password = crypto.randomUUID();
  await other.locator("[name=username]").fill("carla");
  await other.locator("[name=password]").fill(password);
  await other.locator("[name=repeat]").fill(password);
  await other.locator("button").click();
  await other.getByText("Creá tu primer proyecto").waitFor();
  const req = (page, path, method = "GET", data) =>
    page.request.fetch(base + "/api/" + path, {
      method,
      data,
      headers: { Origin: base },
    });
  const state = async (page) => (await req(page, "state")).json();
  assert.deepEqual((await state(other)).projects, []);
  assert.equal((await req(other, "registration", "POST", {})).status(), 403);
  assert.equal(
    (
      await req(other, "login", "POST", {
        username: "otra",
        password,
        registration: link.split("=")[1],
      })
    ).status(),
    403,
  );
  assert.equal(await other.getByRole("link", { name: "Usuarios" }).count(), 0);
  assert.equal((await req(other, "users")).status(), 403);
  assert.equal(
    (await req(other, "users", "PATCH", { id: 2, role: "owner" })).status(),
    403,
  );
  assert.equal((await req(other, "candidates?project=1&q=ale")).status(), 403);
  await p.getByText("No hay enlaces activos.").waitFor();
  for (const role of ["owner", "user"]) {
    p.once("dialog", (d) => d.accept());
    await p.getByLabel("Rol de carla").selectOption(role);
    await other.waitForFunction(
      async (role) => (await (await fetch("/api/state")).json()).role === role,
      role,
    );
    assert.equal((await req(other, "registration", "POST", {})).status(), 403);
  }
  await projects(p);
  const invite = async (name) => {
    if (!(await p.locator(".project-dialog").count()))
      await p.getByRole("button", { name: "Invitar a Pruebas" }).click();
    await p
      .getByLabel("Usuario registrado")
      .fill(name === "carla" ? "arl" : name);
    if (name === "carla") {
      await p.getByRole("option", { name: "carla" }).waitFor();
      await p.getByLabel("Usuario registrado").press("ArrowDown");
    }
    await p.getByLabel("Usuario registrado").press("Enter");
  };
  await invite("inexistente");
  await p.getByText("Ese usuario todavía no está registrado.").waitFor();
  await invite("carla");
  await p.getByText("Invitación pendiente").waitFor();
  assert.equal((await req(p, "tasks/1", "PATCH", { assignTo: "carla" })).status(), 400);
  await projects(other);
  await other.getByText("Aceptar").waitFor();
  assert.equal(await other.getByText("Enlace de registro").count(), 0);
  assert.deepEqual((await state(other)).tasks, []);
  assert.equal(
    (await req(other, "tasks/1", "PATCH", { title: "Ajena" })).status(),
    403,
  );
  await other.getByText("Rechazar").click();
  await p.getByText("Invitación pendiente").waitFor({ state: "detached" });
  await invite("carla");
  await other.getByText("Aceptar").click();
  await other.locator(".project-toggle").click();
  await other.getByText("Participante", { exact: true }).waitFor();
  assert.equal((await state(other)).projects.length, 1);
  assert.equal(
    (await req(other, "projects/1", "PATCH", { name: "Otro" })).status(),
    403,
  );
  assert.equal(
    (await req(other, "tasks/1", "PATCH", { title: "Compartida" })).status(),
    200,
  );
  assert.equal(
    (
      await req(other, "tasks", "POST", { title: "Ajena", projectId: 2 })
    ).status(),
    400,
  );
  assert.deepEqual(await (await req(other, "integrations")).json(), []);

  const original = (await state(other)).tasks.find(t => t.id === 1);
  const change = async patch => {
    assert.equal((await req(p, "tasks/1", "PATCH", patch)).status(), 200);
  };
  await other.getByRole("link", { name: "Trabajo" }).click();
  await change({ status: "in_progress", body: "Primera nota" });
  const card = other.locator('.card[data-id="1"]');
  await card.getByText("Primera nota").waitFor({ state: "attached" });
  await card.hover();
  const assign = card.getByRole("button", {name: "Asignar a"});
  await assign.click();
  const picker = other.getByRole("dialog", {name: "Asignar a"});
  await picker.getByRole("button", {name: "carla"}).waitFor();
  await other.mouse.click(4,4);
  await picker.waitFor({state: "detached"});
  await card.hover();
  await assign.click();
  await picker.getByRole("button", {name: "alexis"}).click();
  await card.getByTitle("alexis").waitFor();
  assert.equal((await state(p)).tasks.find(t => t.id === 1).assignee, "alexis");
  await change({ urgent: true });
  await card.getByTitle("alexis").waitFor();
  await card.hover();
  await card.getByLabel("Tomar tarea").click();
  await card.getByTitle("carla").waitFor();
  assert.equal((await req(p, "tasks/1", "PATCH", { assignment: "release" })).status(), 409);
  await change({ body: "Segunda nota", urgent: false });
  await card.getByText("Segunda nota").waitFor({ state: "attached" });
  await change({ status: "done" });
  await card.waitFor({ state: "detached" });
  await other.getByRole("link", { name: "Lista de tareas" }).click();
  await other.getByLabel("Buscar tareas").fill("Compartida");
  await other.getByText("Segunda nota").waitFor();
  await other.getByText("@carla").waitFor();
  await change({ status: "in_progress", body: "**Tercera nota**" });
  await other.locator('tr[data-status=in_progress]').getByText("Tercera nota").waitFor();
  await other.getByRole("button", { name: "Compartida", exact: true }).click();

  await other.locator(".title-input").fill("Título local");
  await change({ body: "Nota remota" });
  const editor = other.locator(".ProseMirror");
  await editor.getByText("Nota remota").waitFor();
  assert.equal(await other.locator(".title-input").inputValue(), "Título local");
  await editor.fill("Borrador");
  await change({ body: "Versión concurrente" });
  await other.getByText("Usar cambios remotos").waitFor();
  assert.equal(await editor.innerText(), "Borrador");
  await other.getByText("Usar cambios remotos").click();
  await editor.getByText("Versión concurrente").waitFor();
  await other.getByText("Guardar cambios").click();
  await other.locator(".drawer").waitFor({ state: "detached" });
  await other.getByLabel("Buscar tareas").fill("");
  const saved = (await state(p)).tasks.find(t => t.id === 1);
  assert.equal(saved.title, "Título local");
  assert.equal(saved.body, "Versión concurrente");
  await change({ title: original.title, status: original.status, body: original.body });
  await projects(other);
  await other.locator(".project-toggle").click();
  await other.getByText("Participante", { exact: true }).waitFor();

  await p.getByText("Retirar", { exact: true }).click();
  await p.getByText("Confirmar", { exact: true }).click();
  await other
    .getByText("Participante", { exact: true })
    .waitFor({ state: "detached" });
  assert.deepEqual((await state(other)).tasks, []);
  assert.equal((await req(other, "tasks/1", "DELETE")).status(), 403);
  assert.equal((await state(p)).tasks.find(t => t.id === 1).assignee, null);
  await p.getByRole("link", { name: "Trabajo" }).click();
}
