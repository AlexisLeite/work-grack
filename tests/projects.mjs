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

  await p.getByText("Retirar", { exact: true }).click();
  await p.getByText("Confirmar", { exact: true }).click();
  await other
    .getByText("Participante", { exact: true })
    .waitFor({ state: "detached" });
  assert.deepEqual((await state(other)).tasks, []);
  assert.equal((await req(other, "tasks/1", "DELETE")).status(), 403);
  await p.getByRole("link", { name: "Trabajo" }).click();
}
