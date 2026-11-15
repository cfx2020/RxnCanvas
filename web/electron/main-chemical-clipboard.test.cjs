const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const test = require("node:test")
const vm = require("node:vm")

const mainSource = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8")
const clipboardSource = mainSource.slice(
  mainSource.indexOf("const chemicalClipboardFormatPattern"),
  mainSource.indexOf("function installRuntimeSmokeExit"),
)

const molfile = "\n  -INDIGO-01000000002D\n\n  0  0  0  0  0  0  0  0  0  0  0 V3000\nM  V30 BEGIN CTAB\nM  V30 COUNTS 0 0 0 0 0\nM  V30 END CTAB\nM  END\n"

function macClipboardWriter() {
  const requests = []
  const clipboard = {
    clear: () => assert.fail("A chemical copy must not clear the pasteboard before preparing its representations"),
    writeText: () => assert.fail("Separate clipboard writes replace earlier representations"),
    writeBuffer: () => assert.fail("Separate clipboard writes replace earlier representations"),
  }
  const { write, decode } = vm.runInNewContext(`${clipboardSource}\n({ write: writeChemicalClipboardPayload, decode: decodeClipboardBuffer })`, {
    Buffer,
    clipboard,
    process: { platform: "darwin" },
    execFile: (command, args, options, callback) => {
      const request = { command, args, options, callback }
      requests.push(request)
      return {
        stdin: {
          on: () => {},
          end: (input) => { request.entries = JSON.parse(input) },
        },
      }
    },
  })
  return { write, decode, requests }
}

function nativeClipboardReader(buffers, platform = "darwin") {
  return vm.runInNewContext(`${clipboardSource}\nchemicalClipboardPayloads`, {
    Buffer,
    clipboard: { readBuffer: (format) => buffers.get(format) || Buffer.alloc(0) },
    process: { platform },
  })
}

test("macOS chemical reads recover native CDX, Molfile and KET omitted by Electron's format list", () => {
  const cdx = Buffer.concat([Buffer.from("VjCD0100", "ascii"), Buffer.from([0, 255, 128, 1])])
  const ket = '{"root":{"nodes":[]}}'
  const read = nativeClipboardReader(new Map([
    ["com.revvity.chemdraw.cdx-clipboard", cdx],
    ["com.revvity.external.mdl3000", Buffer.from(molfile)],
    ["com.rxncanvas.ket", Buffer.from(ket)],
  ]))
  const payloads = new Map(read(["image/png"]).map(({ format, text }) => [format, text]))
  assert.equal(payloads.get("com.revvity.chemdraw.cdx-clipboard"), cdx.toString("base64"))
  assert.equal(payloads.get("com.revvity.external.mdl3000"), molfile)
  assert.equal(payloads.get("com.rxncanvas.ket"), ket)
  assert.equal(payloads.size, 3)
})

test("an image-only macOS clipboard does not become a chemical payload", () => {
  const read = nativeClipboardReader(new Map([["image/png", Buffer.from([137, 80, 78, 71])]]))
  assert.equal(read(["image/png"]).length, 0)
})

test("other platforms read only the clipboard formats they advertise", () => {
  const cdx = Buffer.from("VjCD0100native-cdx", "ascii")
  const format = "com.revvity.chemdraw.cdx-clipboard"
  const read = nativeClipboardReader(new Map([[format, cdx]]), "win32")
  assert.equal(read(["image/png"]).length, 0)
  assert.equal(read([format])[0].text, cdx.toString("base64"))
})

test("macOS chemical copy publishes text, XML, Molfile, KET and binary CDX in one batch", async () => {
  const { write, requests } = macClipboardWriter()
  const cdx = Buffer.concat([Buffer.from("VjCD0100", "ascii"), Buffer.from([0, 255, 128, 1])])
  const payload = {
    text: "<CDXML>structure</CDXML>",
    cdxml: "<CDXML>structure</CDXML>",
    molfile,
    ket: '{"root":{"nodes":[]}}',
    cdx: cdx.toString("base64"),
  }
  const pending = write(payload)
  await Promise.resolve()
  assert.equal(requests.length, 1)
  const request = requests[0]
  assert.equal(request.command, "/usr/bin/osascript")
  assert.deepEqual(Array.from(request.args.slice(0, 2)), ["-l", "JavaScript"])
  assert.ok(request.entries.every(({ format }) => /^[a-z0-9.-]+$/i.test(format) && format.includes(".")), "macOS representations require UTI identifiers, not MIME or OSType names")
  const representations = new Map(request.entries.map(({ format, data }) => [format, Buffer.from(data, "base64")]))
  assert.equal(representations.get("public.utf8-plain-text").toString("utf8"), payload.text)
  assert.equal(representations.get("com.revvity.cdxml").toString("utf8"), payload.cdxml)
  assert.equal(representations.get("com.revvity.external.mdl3000").toString("utf8"), payload.molfile)
  assert.equal(representations.get("com.rxncanvas.ket").toString("utf8"), payload.ket)
  assert.deepEqual(representations.get("com.revvity.cdx"), cdx)
  assert.equal(representations.size, request.entries.length)
  request.callback(null, "", "")
  const formats = await pending
  assert.ok(formats.includes("text/plain"))
  assert.ok(formats.includes("com.revvity.cdxml"))
  assert.ok(formats.includes("com.revvity.cdx"))
})

test("native chemical text decoding preserves blank Molfile header lines", () => {
  const { decode } = macClipboardWriter()
  for (const buffer of [
    Buffer.from(molfile, "utf8"),
    Buffer.from(`\ufeff${molfile}`, "utf16le"),
    Buffer.from(`\ufeff${molfile}`, "utf16le").swap16(),
  ]) {
    assert.equal(decode(buffer), molfile)
  }
  assert.equal(decode(Buffer.from(" \n\t")), "")
})

test("macOS chemical copies keep request order and recover after a failed write", async () => {
  const { write, requests } = macClipboardWriter()
  const first = write({ text: "first" })
  const failure = assert.rejects(first, /clipboard unavailable/)
  const second = write({ text: "second" })
  await Promise.resolve()
  assert.equal(requests.length, 1)
  requests[0].callback(new Error("clipboard unavailable"), "", "")
  await failure
  await Promise.resolve()
  assert.equal(requests.length, 2)
  assert.equal(Buffer.from(requests[1].entries[0].data, "base64").toString("utf8"), "second")
  requests[1].callback(null, "", "")
  assert.ok((await second).includes("text/plain"))
})

test("an empty chemical copy leaves the current clipboard untouched", async () => {
  const { write, requests } = macClipboardWriter()
  await assert.rejects(write({ cdxml: " ", cdx: null }), /no structure/i)
  assert.equal(requests.length, 0)
})
