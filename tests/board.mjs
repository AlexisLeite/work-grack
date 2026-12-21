import assert from "node:assert/strict";

export async function checkBoard(p) {
  await p.evaluate(async () => {
    const post = async (path, body) => {
      const result = await fetch("/api/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!result.ok) throw Error(await result.text());
    };
    await post("projects", { name: "Segundo" });
    for (let i = 0; i < 15; i++)
      await post("tasks", {
        title: "Fila " + i,
        body: i === 2 ? "- [ ] Pendiente\n- [x] Terminada" + "\n\nMás detalles".repeat(12) : "",
        projectId: 1,
        status: i === 0 ? "done" : i === 1 ? "pending" : "in_progress",
      });
  });
  await globalThis.snapshot?.(p);
  await p.reload();
  const button = (name) => p.getByRole("button", { name, exact: true });
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  async function copyPrompt(title, project) {
    const card = p.locator(".card").filter({ has: p.getByText(title, { exact: true }) });
    await card.hover();
    await card.getByRole("button", { name: "Copiar prompt" }).click();
    await p.getByText("Prompt copiado").waitFor();
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()),
      "Arregla la tarea `" + title + "` del mcp de work stuff uy, del proyecto `" + project + "`. Al terminar haz commit y push y marca la tarjeta como completada");
    assert.equal(await p.locator(".drawer").count(), 0);
    return card;
  }
  const card = await copyPrompt("Fila 2", "Pruebas");
  assert.equal(await card.locator(".task-progress").textContent(), "1/2");
  const boxes = await card.locator("li.task").evaluateAll(items => items.map(item => {
    const box = item.querySelector("input");
    const rect = box.getBoundingClientRect();
    const line = item.querySelector("p").getBoundingClientRect();
    return { checked: box.checked, aligned: Math.abs(rect.y + rect.height / 2 - line.y - line.height / 2) < 2,
      square: Math.abs(rect.width - rect.height) < 1 };
  }));
  assert.deepEqual(boxes, [false, true].map(checked => ({ checked, aligned: true, square: true })));
  await p.evaluate(() => scrollTo(0, 0));
  const heading = card.locator("h2");
  await heading.hover();
  assert.equal(await card.locator(".card-text").evaluate(el => getComputedStyle(el).opacity), "0");
  const y = await p.evaluate(() => scrollY);
  await p.mouse.wheel(0, 100);
  await card.locator(".card-text:not([inert])").waitFor();
  await p.waitForFunction(() => {
    const el = document.querySelector(".card[data-open] .card-text");
    return el && getComputedStyle(el).opacity === "1" && !el.getAnimations().length;
  });
  assert.equal(await p.evaluate(() => scrollY), y);
  await p.mouse.wheel(0, 80);
  await p.waitForFunction(() => document.querySelector(".card[data-open] .card-text")?.scrollTop > 0);
  await p.mouse.move(1, 1);
  await card.locator(".card-text[inert]").waitFor({state: "attached"});
  await heading.locator("button").press("ArrowDown");
  await card.locator(".card-text:not([inert])").waitFor();
  await p.keyboard.press("Escape");
  await p.evaluate(() => scrollTo(0, 0));
  await p.locator(".card").first().hover({position:{x:60,y:50}});
  await p.mouse.wheel(0, 500);
  await p.waitForFunction(() => scrollY > 0);
  assert.equal((await p.locator("nav").boundingBox()).y, 0);
  await p.evaluate(() => scrollTo(0, 0));
  await p.getByTitle("Cambiar proyecto activo").click();
  await p.locator(".project-option").filter({ hasText: "Segundo" }).click();
  await p.locator(".empty").waitFor();
  for (const shortcut of ["Control+s", "Control+Enter"]) {
    await button("Nueva tarea").click();
    await p.locator(".title-input").fill(shortcut);
    await p.locator(".ProseMirror").press(shortcut);
    await p.locator(".drawer").waitFor({ state: "detached" });
    await p.getByText(shortcut, { exact: true }).waitFor();
  }
  await copyPrompt("Control+s", "Segundo");
  await button("Nueva tarea").click();
  await p.keyboard.press("Escape");
  await p.locator(".drawer[data-closing]").waitFor({ state: "attached" });
  await p.locator(".drawer").waitFor({ state: "detached" });
  await p.getByText("Lista de tareas", { exact: true }).click();
  await p.locator("tbody").waitFor();
  assert.equal(await p.locator("tbody tr").count(), 2);
  await p.getByTitle("Cambiar proyecto activo").click();
  await p
    .locator(".project-option")
    .filter({ hasText: "Todos los proyectos" })
    .click();
  await p.locator("tbody tr").nth(9).waitFor();
  assert.equal(await p.locator("tbody tr").count(), 10);
  await button("Página siguiente").click();
  assert.equal(await p.locator("tbody tr").count(), 8);
  await button("Filtrar por estado").click();
  await p.locator(".state-filter label").first().click();
  await p.getByRole("checkbox").last().check();
  assert.equal(await p.locator("tbody tr").count(), 3);
  await p.keyboard.press("Escape");
  await globalThis.snapshot?.(p);
  await p.reload();
  await p.locator("tbody").waitFor();
  assert.equal(await p.locator("tbody tr").count(), 3);
  await p.setViewportSize({ width: 375, height: 760 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
}
