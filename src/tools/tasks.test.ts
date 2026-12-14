import { test } from "node:test";
import assert from "node:assert/strict";
import type { VikunjaClient } from "../services/api.js";
import { bulkUpdateMerged, updateTaskMerged } from "./tasks.js";

function fakeClient(current: Record<string, unknown>) {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const client = {
    get: async () => current,
    post: async (path: string, body: Record<string, unknown>) => {
      posts.push({ path, body });
      return { ...current, ...body };
    },
  } as unknown as VikunjaClient;
  return { client, posts };
}

const michael = { id: 1, username: "michael", name: "Michael" };

test("partial update re-sends current assignees", async () => {
  const { client, posts } = fakeClient({
    id: 538,
    title: "T",
    priority: 3,
    assignees: [michael],
  });
  await updateTaskMerged(client, 538, { due_date: "2026-10-01T00:00:00Z" });
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body.assignees, [michael]);
  assert.equal(posts[0].body.priority, 3);
  assert.equal(posts[0].body.due_date, "2026-10-01T00:00:00Z");
});

test("completing a task keeps its assignees", async () => {
  const { client, posts } = fakeClient({ id: 5, title: "T", assignees: [michael] });
  await updateTaskMerged(client, 5, { done: true });
  assert.deepEqual(posts[0].body.assignees, [michael]);
  assert.equal(posts[0].body.done, true);
});

test("unassigned task sends no assignees key", async () => {
  const { client, posts } = fakeClient({ id: 6, title: "T", assignees: null });
  await updateTaskMerged(client, 6, { priority: 1 });
  assert.ok(!("assignees" in posts[0].body));
});

test("bulk update keeps assignees and description on every task", async () => {
  const { client, posts } = fakeClient({
    id: 7,
    title: "T",
    description: "<p>keep me</p>",
    priority: 1,
    assignees: [michael],
  });
  const { tasks, failed } = await bulkUpdateMerged(client, [7, 8], { priority: 4 });
  assert.equal(tasks.length, 2);
  assert.equal(failed.length, 0);
  assert.equal(posts.length, 2);
  for (const p of posts) {
    assert.ok(p.path === "/tasks/7" || p.path === "/tasks/8");
    assert.deepEqual(p.body.assignees, [michael]);
    assert.equal(p.body.description, "<p>keep me</p>");
    assert.equal(p.body.priority, 4);
  }
  assert.ok(!posts.some((p) => p.path === "/tasks/bulk"));
});

test("bulk update reports a failing task and carries on", async () => {
  const posts: string[] = [];
  const client = {
    get: async (path: string) => {
      if (path === "/tasks/2") throw new Error("Not found (404)");
      return { id: 1, title: "T" };
    },
    post: async (path: string, body: Record<string, unknown>) => {
      posts.push(path);
      return { id: Number(path.split("/").pop()), title: "T", ...body };
    },
  } as unknown as VikunjaClient;
  const { tasks, failed } = await bulkUpdateMerged(client, [1, 2, 3], { done: true });
  assert.equal(tasks.length, 2);
  assert.deepEqual(failed.map((f) => f.id), [2]);
  assert.deepEqual(posts, ["/tasks/1", "/tasks/3"]);
});
