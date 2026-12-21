import assert from "node:assert/strict";
export async function validation(p, base) {
  const request = async (path, method, data, status) => {
    const result = await p.request.fetch(base + "/api/" + path, {
      method,
      data,
      headers: { Origin: base },
    });
    assert.equal(result.status(), status, path + " " + JSON.stringify(data));
  };
  for (const patch of [
    { title: "" },
    { body: 1 },
    { projectId: 0 },
    { status: "wrong" },
    { position: "abc" },
    { colorId: 0 },
    { colorId: 2 },
    { urgent: 42 },
    { assignment: "alexis" },
  ])
    await request("tasks/1", "PATCH", patch, 400);
  await request(
    "tasks/1",
    "PATCH",
    { body: "![x](/api/attachments/123456)" },
    403,
  );
  await request("tasks/999999", "DELETE", undefined, 404);
  await request("projects", "POST", { name: "PRUEBAS" }, 409);
  await request("projects/1", "DELETE", undefined, 409);
  await request("projects", "POST", { name: "x".repeat(61) }, 400);
  await request(
    "participants",
    "POST",
    { action: "invite", id: 1, username: "alexis" },
    409,
  );
  await request("participants", "POST", { action: "accept", id: 1 }, 404);
  await request(
    "participants",
    "POST",
    { action: "remove", id: 1, username: "alexis" },
    404,
  );
  await request("active-project", "PUT", { projectId: 999 }, 400);
  await request("theme", "PUT", { theme: "blue" }, 400);
  await request("tasks/1/timer", "PUT", { running: 2 }, 400);
  await request("attachments/999", "GET", undefined, 404);
  await request("attachments", "POST", { data: "abc" }, 415);
  await request(
    "login",
    "POST",
    { username: "alexis", password: "incorrect password" },
    401,
  );
  await request("login", "POST", {}, 401);
  await request("tasks", "POST", "invalid", 415);
  await request("bad", "GET", undefined, 404);
}
