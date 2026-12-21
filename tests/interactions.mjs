import assert from "node:assert/strict";
export async function interactions(p) {
  await p.setViewportSize({ width: 1280, height: 820 });
  await p.getByRole("link", { name: "Trabajo" }).click();
  await p.locator(".card").first().waitFor();
  await globalThis.snapshot?.(p);
  let resume;
  const gate = new Promise((r) => (resume = r));
  await p.route(
    "**/api/state",
    async (r) => {
      await gate;
      await r.continue();
    },
    { times: 1 },
  );
  await p.reload({ waitUntil: "domcontentloaded" });
  const pos = async () =>
    p
      .locator("nav > button.icon")
      .evaluateAll((items) =>
        items.slice(-2).map((el) => el.getBoundingClientRect().x),
      );
  await p.getByTitle("Cerrar sesión").waitFor();
  const before = await pos();
  resume();
  await p.getByTitle("Cambiar proyecto activo").waitFor();
  assert.deepEqual(await pos(), before);
  await p.locator("nav > button[title^=Tema]").click();
  const switcher = p.getByTitle("Cambiar proyecto activo");
  await switcher.click();
  await p.getByText("Nuevo proyecto", { exact: true }).click();
  await p.getByLabel("Nombre del proyecto", { exact: true }).fill("Temporal");
  await p.getByLabel("Nombre del proyecto", { exact: true }).press("Enter");
  await p.locator(".switcher h1").getByText("Temporal").waitFor();
  await switcher.click();
  await p.getByLabel("Renombrar Temporal").click();
  await p.locator(".project-form input").fill("Borrar");
  await p.locator(".project-form input").press("Enter");
  await p.getByLabel("Eliminar Borrar").click();
  await p.getByLabel("Eliminar Borrar").waitFor({ state: "detached" });
  await p.keyboard.press("Escape");
  const cards = p.locator(".card");
  await cards.nth(1).waitFor();
  const first = await cards.first().getAttribute("data-id");
  await cards.first().dragTo(cards.nth(1), { steps: 10 });
  await p.waitForFunction(
    (id) => document.querySelector(".card").dataset.id !== id,
    first,
  );
  await cards.first().locator("h2 button").press("Alt+ArrowRight");
  const card = p.locator('.card[data-id="' + first + '"]');
  await card.hover();
  await card.getByLabel("Cronometrar dedicación").click();
  await card.getByLabel("Pausar cronómetro").click();
  assert.equal(await card.getByLabel("Cambiar color").count(), 0);
  await card.getByLabel("Marcar como urgente").click();
  await card.getByLabel("Quitar prioridad").click();
  await card.getByLabel("Adquirir tarea").click();
  await card.locator(".assignee").waitFor();
  const filter = async text => {
    await p.locator(".responsibility > button").click();
    await p.getByRole("button", { name: text, exact: true }).click();
  };
  await filter("Mis tareas");
  await p.waitForFunction(() => document.querySelectorAll(".card").length === 1);
  await filter("Sin asignar");
  await card.waitFor({state:"detached"});
  await filter("Todas las tareas");
  await card.hover();
  await card.getByLabel("Liberar tarea").click();
  await card.locator(".assignee").waitFor({state:"detached"});
  await p.mouse.move(2, 2);
  await card.hover();
  await card.getByLabel("Enviar a pendientes").click();
  await p.getByText("Deshacer", { exact: true }).click();
  await card.locator("h2 button").press("Enter");
  await p.locator(".title-input").fill("Edición");
  await p.getByLabel("Cerrar", { exact: true }).click();
  await p.getByText("Descartar").click();
  await p.locator(".drawer").waitFor({ state: "detached" });
  await card.locator("h2 button").press("Enter");
  await p.locator(".title-input").fill("Edición");
  await p.locator("select[title=Proyecto]").selectOption("new");
  await p.getByLabel("Nombre del proyecto nuevo").fill("Desde editor");
  await p.getByLabel("Nombre del proyecto nuevo").press("Enter");
  await p.locator("select[title=Proyecto]").waitFor();
  const editor = p.locator(".ProseMirror");
  await editor.focus();
  await p.keyboard.type("**Texto** ");
  await p.keyboard.press("Shift+Enter");
  await p.keyboard.type("Ejemplo");
  await p.getByTitle("Lista numerada", { exact: true }).click();
  await p.getByTitle("Lista de tareas (Ctrl+Shift+9 o «[ ] »)").click();
  await editor.locator("input[type=checkbox]").first().waitFor();
  await p.getByTitle("Lista de tareas (Ctrl+Shift+9 o «[ ] »)").click();
  await p.keyboard.press("Enter");
  await p.keyboard.type("[ ] Revisar");
  await editor.locator("input").first().check();
  await p.keyboard.press("Enter");
  await p.keyboard.type("Otra");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Enter");
  await p.getByTitle("Negrita").focus();
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Home");
  await p.keyboard.press("End");
  await p.getByTitle("Enlace").click();
  await p.getByLabel("Dirección del enlace").fill("example.org");
  await p.getByLabel("Dirección del enlace").press("Enter");
  await p
    .locator("input[type=file]")
    .setInputFiles({
      name: "test.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
  await editor.locator("img[alt=test]").waitFor();
  await p.getByText("Guardar cambios").click();
  await p.locator(".drawer").waitFor({ state: "detached" });
  await p.getByRole("link", { name: "Lista de tareas" }).click();
  await p.getByTitle("Filtrar por estado").click();
  await p.getByText("Todos los estados").click();
  await p.keyboard.press("Escape");
  await p.getByLabel("Buscar tareas").fill("Edición");
  await p.getByLabel("Completar: Edición").click();
  await p.getByLabel("Enviar a en progreso: Edición").click();
  await p.getByLabel("Eliminar: Edición").click();
  await p.getByRole("button", { name: "Eliminar", exact: true }).click();
  await p.getByText("Quitar filtros").click();
}
