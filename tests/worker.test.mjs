import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../service/worker.mjs";

const config = {
  PILOT_ENABLED: "true",
  PILOT_CONTACT: "test@example.org",
  SUPABASE_URL: "https://fixture.invalid",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
};
function request(path, method = "GET", auth = "") {
  return new Request("http://localhost" + path, {
    method,
    headers: auth ? { Authorization: "Bearer " + auth } : {},
  });
}

test("public service runs without accounts or credentials", async () => {
  assert.deepEqual(await (await handle(request("/healthz"), {})).json(), {
    status: "ok",
  });
  assert.deepEqual(await (await handle(request("/api/pilot"), {})).json(), {
    enabled: false,
    contact: null,
  });
  assert.equal((await handle(request("/api/backup-interest"), {})).status, 503);
});

test("incomplete pilot settings fail closed without exposing secrets", async () => {
  for (const overrides of [
    { SUPABASE_PUBLISHABLE_KEY: "sb_secret_fixture" },
    { SUPABASE_URL: "http://fixture.invalid" },
    { PILOT_CONTACT: "" },
  ]) {
    const response = await handle(request("/api/pilot"), {
      ...config,
      ...overrides,
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: "pilot_configuration_incomplete",
    });
  }
});

test("only supported authenticated operations reach storage", async () => {
  let calls = 0;
  const unexpected = () => {
    calls++;
    throw new Error();
  };
  assert.equal(
    (await handle(request("/api/backup-interest"), config, unexpected)).status,
    401,
  );
  assert.equal(
    (
      await handle(
        request("/api/backup-interest", "POST", "fixture"),
        config,
        unexpected,
      )
    ).status,
    405,
  );
  assert.equal(
    (await handle(request("/api/absent"), config, unexpected)).status,
    404,
  );
  assert.equal(calls, 0);
});

test("maps preferences to fixed account-scoped RPCs", async () => {
  for (const method of ["GET", "PUT", "DELETE"]) {
    const response = await handle(
      request("/api/backup-interest?user_id=other", method, "user-session"),
      config,
      async (url, options) => {
        assert.equal(
          url,
          config.SUPABASE_URL +
            "/rest/v1/rpc/" +
            (method === "GET" ? "get" : "set") +
            "_backup_interest",
        );
        assert.equal(options.headers.Authorization, "Bearer user-session");
        assert.equal(options.headers.apikey, config.SUPABASE_PUBLISHABLE_KEY);
        assert.equal(options.redirect, "error");
        assert.deepEqual(
          JSON.parse(options.body),
          method === "GET" ? {} : { interested: method === "PUT" },
        );
        return Response.json(method !== "DELETE");
      },
    );
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await response.json(), {
      interested: method !== "DELETE",
    });
  }
});

test("upstream errors do not disclose request details or imply success", async () => {
  for (const [upstream, expected] of [
    [() => Response.json("private", { status: 401 }), 401],
    [() => Response.json("private", { status: 403 }), 403],
    [() => Response.json("private", { status: 500 }), 503],
    [() => Response.json({ token: "private" }), 502],
    [
      () => {
        throw new Error("private");
      },
      503,
    ],
  ]) {
    const response = await handle(
      request("/api/backup-interest", "PUT", "fixture"),
      config,
      upstream,
    );
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /private/);
  }
});
