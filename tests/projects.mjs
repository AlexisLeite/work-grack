import assert from "node:assert/strict";
export async function checkProjects(p, browser, base) {
  const projects = (page) =>
    page.getByRole("link", { name: "Proyectos" }).click();
  await projects(p);
  await p.getByText("Enlace de registro").click();
  await p.getByText("Generar enlace").click();
  const link = await p
    .getByRole("textbox", { name: "Enlace de registro" })
    .inputValue();
  await p.keyboard.press("Escape");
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
  const invite = async (name) => {
    if (!(await p.locator(".project-dialog").count()))
      await p.getByRole("button", { name: "Invitar a Pruebas" }).click();
    await p.getByLabel("Usuario registrado").fill(name);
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
