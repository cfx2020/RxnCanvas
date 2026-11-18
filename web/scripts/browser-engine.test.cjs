const assert = require("node:assert/strict")
const fs = require("node:fs/promises")
const http = require("node:http")
const test = require("node:test")
const { createBrowserEngineMiddleware } = require("./browser-engine.cjs")

async function startServer(t, runRequest, options = {}) {
  const middleware = createBrowserEngineMiddleware({ runRequest, ...options })
  const server = http.createServer((request, response) => {
    middleware(request, response, () => {
      response.writeHead(404).end()
    })
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return `http://127.0.0.1:${server.address().port}`
}

function upload(base, content, { name = "calculation.log", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(`${base}/api/import/preview?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "content-length": Buffer.byteLength(content),
        "x-rxncanvas-request": "1",
        origin: base,
        ...headers,
      },
    }, (response) => {
      const chunks = []
      response.on("data", (chunk) => chunks.push(chunk))
      response.on("error", reject)
      response.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: response.statusCode })))
    })
    request.on("error", reject)
    request.end(content)
  })
}

test("browser import sends the complete bytes to the Python command and removes the temporary source", async (t) => {
  const content = `${"head\n".repeat(15000)}SCF Done: E(RB3LYP) = -76.431 A.U.\n${"tail\n".repeat(120000)}`
  let uploadedPath
  const parse = { parsed: true, parserId: "gaussian-log-cclib+rxncanvas-text-full-file", energyGas: -76.431 }
  const base = await startServer(t, async (request) => {
    assert.equal(request.command, "import.preview")
    assert.equal(request.files.length, 1)
    assert.equal(request.files[0].name, "calculation.log")
    uploadedPath = request.files[0].sourcePath
    assert.equal(await fs.readFile(uploadedPath, "utf8"), content)
    return { ok: true, data: { files: [{ name: "calculation.log", parse }] } }
  })
  const response = await upload(base, content)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, data: { parse } })
  await assert.rejects(fs.stat(uploadedPath), { code: "ENOENT" })
})

test("browser import rejects cross-site requests, paths, and oversized files without invoking the engine", async (t) => {
  const base = await startServer(t, async () => assert.fail("Engine must not run"), { maxSourceBytes: 32 })
  assert.equal((await upload(base, "data", { headers: { origin: "https://untrusted.example" } })).status, 403)
  assert.equal((await upload(base, "data", { headers: { host: "untrusted.example" } })).status, 403)
  assert.equal((await upload(base, "data", { headers: { "sec-fetch-site": "same-site" } })).status, 403)
  assert.equal((await upload(base, "data", { headers: { "x-rxncanvas-request": "" } })).status, 403)
  assert.equal((await upload(base, "data", { name: "../private.log" })).status, 400)
  assert.equal((await upload(base, "data", { name: "C:\\private.log" })).status, 400)
  assert.equal((await upload(base, "x".repeat(33))).status, 413)
  const response = await fetch(`${base}/api/import/preview?name=a.log&sourcePath=/etc/passwd`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-rxncanvas-request": "1", origin: base },
    body: JSON.stringify({ sourcePath: "/etc/passwd" }),
  })
  assert.equal(response.status, 400)
})

test("browser import reports engine failure and cleans up its upload", async (t) => {
  let uploadedPath
  const base = await startServer(t, async (request) => {
    uploadedPath = request.files[0].sourcePath
    return { ok: false, error: { code: "engine_unavailable", message: "Python is unavailable." } }
  })
  const response = await upload(base, "source")
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, "engine_unavailable")
  await assert.rejects(fs.stat(uploadedPath), { code: "ENOENT" })
})

test("browser imports bound concurrent uploads and release capacity after a thrown engine error", async (t) => {
  const jobs = []
  let allStarted
  const started = new Promise((resolve) => { allStarted = resolve })
  const base = await startServer(t, (request) => new Promise((resolve, reject) => {
    jobs.push({ resolve, reject, sourcePath: request.files[0].sourcePath })
    if (jobs.length === 3) allStarted()
  }))
  const responses = Array.from({ length: 3 }, () => upload(base, "source"))
  await started
  try {
    assert.equal((await upload(base, "fourth")).status, 503)
  } finally {
    for (const job of jobs) job.reject(new Error("Engine exited."))
  }
  for (const response of await Promise.all(responses)) assert.equal(response.status, 500)
  for (const job of jobs) await assert.rejects(fs.stat(job.sourcePath), { code: "ENOENT" })
  const retry = upload(base, "retry")
  while (jobs.length < 4) await new Promise((resolve) => setTimeout(resolve, 5))
  jobs[3].resolve({ ok: false, error: { code: "engine_unavailable", message: "Offline." } })
  assert.equal((await retry).status, 503)
  assert.equal(jobs.length, 4)
})

test("structure perception only forwards geometry and source state through the local JSON endpoint", async (t) => {
  const atoms = [{ element: "N", x: 0, y: 0, z: 0 }]
  const vibrationMode = { frequencyCm1: -100, displacements: [{ atomIndex: 0, dx: 1, dy: 0, dz: 0 }] }
  const base = await startServer(t, async (request) => {
    assert.deepEqual(request, { command: "structure.perceive", atoms, charge: 0, spinMultiplicity: 2, vibrationMode })
    return { ok: true, data: { molfile: "perceived structure" } }
  })
  const options = {
    method: "POST",
    headers: { "content-type": "application/json", "x-rxncanvas-request": "1", origin: base },
    body: JSON.stringify({ atoms, charge: 0, spinMultiplicity: 2, vibrationMode, command: "project.save", sourcePath: "/private" }),
  }
  const response = await fetch(`${base}/api/structure/perceive`, options)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).data.molfile, "perceived structure")
  const forbidden = await fetch(`${base}/api/structure/perceive`, {
    ...options, headers: { ...options.headers, origin: "https://untrusted.example" },
  })
  assert.equal(forbidden.status, 403)
  const invalid = await fetch(`${base}/api/structure/perceive`, { ...options, body: "{" })
  assert.equal(invalid.status, 400)
})

function perceive(base, body, chunked = false) {
  return new Promise((resolve, reject) => {
    const request = http.request(`${base}/api/structure/perceive`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-rxncanvas-request": "1",
        origin: base,
        ...(chunked ? {} : { "content-length": Buffer.byteLength(body) }),
      },
    }, (response) => {
      const chunks = []
      response.on("data", (chunk) => chunks.push(chunk))
      response.on("error", reject)
      response.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: response.statusCode })))
    })
    request.on("error", reject)
    if (chunked) request.write(body)
    request.end(chunked ? undefined : body)
  })
}

test("structure perception rejects oversized declared and chunked input with a JSON error", async (t) => {
  const base = await startServer(t, async () => assert.fail("Engine must not run"))
  for (const chunked of [false, true]) {
    const response = await perceive(base, " ".repeat(1024 * 1024 + 1), chunked)
    assert.equal(response.status, 413)
    assert.equal((await response.json()).error.code, "invalid_input")
  }
})

test("structure perception bounds concurrency and releases capacity after failures", async (t) => {
  const jobs = []
  let allStarted
  const started = new Promise((resolve) => { allStarted = resolve })
  const base = await startServer(t, () => {
    if (jobs.length >= 3) return Promise.resolve({ ok: true, data: { molfile: "retry" } })
    return new Promise((_resolve, reject) => {
      jobs.push(reject)
      if (jobs.length === 3) allStarted()
    })
  })
  const responses = Array.from({ length: 3 }, () => perceive(base, "{}"))
  await started
  try {
    const response = await perceive(base, "{}")
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, "engine_busy")
  } finally {
    for (const reject of jobs) reject(new Error("Engine exited."))
  }
  for (const response of await Promise.all(responses)) assert.equal(response.status, 500)
  assert.equal((await perceive(base, "{}")).status, 200)
})
