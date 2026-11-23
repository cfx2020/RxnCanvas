const { execFileSync } = require("node:child_process")
const { createHash } = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")
const tls = require("node:tls")

const webRoot = path.resolve(__dirname, "..")
const buildRoot = path.join(webRoot, ".indigo-build")
const source = path.join(buildRoot, "source")
const ketcher = path.join(buildRoot, "ketcher")
const sdk = path.join(buildRoot, "emsdk")
const tools = path.join(buildRoot, "tools")
const native = path.join(buildRoot, "native")
const wasm = path.join(buildRoot, "wasm")
const vendor = path.join(webRoot, "vendor")
const patch = path.join(webRoot, "patches/indigo/indigo-1.43.0.patch")
const ketcherPatch = path.join(webRoot, "patches/indigo/ketcher-3.15.0.patch")
const regression = path.join(webRoot, "patches/indigo/layout-outline.test.cpp")
const indigoRevision = "cef4a114566e1c0d1d9909768954c3d73f656319"
const ketcherRevision = "c9ec64c2151ef36b2b10863e6a243b87cd1b7d12"
const sdkRevision = "a7c808831a666cc903fedb906c171a718cd97341"
const sdkVersion = "3.1.60"
const env = { ...process.env }

function run(command, args, cwd = webRoot, options = {}) {
  if (command === "git") args = ["-c", "http.version=HTTP/1.1", ...args]
  console.log([command, ...args].join(" "))
  return execFileSync(command, args, { cwd, env, stdio: "inherit", ...options })
}

function checkout(repository, directory, revision, patterns) {
  if (!fs.existsSync(path.join(directory, ".git"))) {
    run("git", ["clone", "--filter=blob:none", "--no-checkout", "--depth=1", repository, directory])
  }
  try {
    run("git", ["cat-file", "-e", `${revision}^{commit}`], directory, { stdio: "pipe" })
  } catch {
    run("git", ["fetch", "--depth=1", "origin", revision], directory)
  }
  if (patterns) run("git", ["sparse-checkout", "set", "--no-cone", ...patterns], directory)
  run("git", ["checkout", "--detach", revision], directory)
}

function sha256(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex")
}

function applyPatch(directory, file) {
  try {
    run("git", ["apply", "--check", file], directory, { stdio: "pipe" })
    run("git", ["apply", file], directory)
  } catch {
    run("git", ["apply", "--reverse", "--check", file], directory, { stdio: "pipe" })
  }
}

function main() {
  if (!["darwin", "linux"].includes(process.platform)) {
    throw new Error("Rebuild Indigo on macOS or Linux. The generated WASM package works on all application platforms.")
  }
  fs.mkdirSync(buildRoot, { recursive: true })
  const certificateFile = env.NODE_EXTRA_CA_CERTS || env.SSL_CERT_FILE
  if (certificateFile && !env.NPM_CONFIG_CAFILE && !env.npm_config_cafile) {
    const certificateBundle = path.join(buildRoot, "npm-build-ca.pem")
    fs.writeFileSync(certificateBundle, [...tls.rootCertificates, fs.readFileSync(certificateFile, "utf8")].join("\n"))
    env.NPM_CONFIG_CAFILE = certificateBundle
  }
  env.NPM_CONFIG_FETCH_RETRIES = "0"
  env.EMSDK_KEEP_DOWNLOADS = "1"

  const toolBin = path.join(tools, "bin")
  const python = path.join(toolBin, "python")
  const cmake = path.join(toolBin, "cmake")
  const ninja = path.join(toolBin, "ninja")
  if (!fs.existsSync(cmake)) {
    run("python3", ["-m", "venv", tools])
    run(python, ["-m", "pip", "install", "cmake==3.31.6", "ninja==1.11.1.4"])
  }
  env.PATH = [toolBin, path.join(sdk, "upstream/emscripten"), env.PATH].join(path.delimiter)

  checkout("https://github.com/epam/Indigo.git", source, indigoRevision, [
    "/*", "!/*/", "/cmake/", "/core/", "/third_party/",
    "/api/*", "!/api/*/", "/api/c/", "/api/cpp/", "/api/wasm/",
    "/data/molecules/resonance/resonance.sdf", "/data/molecules/basic/ket_with_query_properties.ket",
    "/data/molecules/basic/monomer_library.ket", "/data/molecules/basic/idt_mixed_std.ket",
    "/data/molecules/basic/chem_peptide.mol", "/data/reactions/basic/wrong_stereochemistry_2739.cdxml",
    "/data/molecules/basic/peptide_collapsed.ket", "/data/molecules/basic/peptide_expanded.mol",
    "/data/molecules/basic/best_allign.txt",
  ])
  run("git", ["fetch", "--depth=1", "origin", "tag", "indigo-1.43.0"], source)
  applyPatch(source, patch)
  fs.copyFileSync(regression, path.join(source, "core/indigo-core/tests/tests/rxncanvas_layout_outline.cpp"))

  const commonOptions = [
    "-G", "Ninja", `-DCMAKE_MAKE_PROGRAM=${ninja}`, "-DCMAKE_BUILD_TYPE=Release",
    "-DBUILD_INDIGO=ON", "-DBUILD_INDIGO_WRAPPERS=OFF", "-DBUILD_INDIGO_UTILS=OFF",
    "-DBUILD_BINGO=OFF", "-DBUILD_BINGO_ELASTIC=OFF",
  ]
  run(cmake, ["-S", source, "-B", native, ...commonOptions])
  run(cmake, ["--build", native, "--target", "indigo-core-unit-tests", "--parallel", "4"])
  const testExecutable = path.join(native, "bin", "indigo-core-unit-tests")
  run(testExecutable, [`--gtest_output=xml:${path.join(native, "core-tests.xml")}`], native, { timeout: 15000 })

  checkout("https://github.com/emscripten-core/emsdk.git", sdk, sdkRevision)
  const sdkCommand = path.join(sdk, "emsdk")
  run(sdkCommand, ["install", sdkVersion], sdk)
  run(sdkCommand, ["activate", sdkVersion, "--embedded"], sdk)
  env.EM_CONFIG = path.join(sdk, ".emscripten")
  run(path.join(sdk, "upstream/emscripten/emcmake"), [cmake, "-S", source, "-B", wasm, ...commonOptions])
  run(cmake, ["--build", wasm, "--target", "indigo-ketcher-package", "--parallel", "4"])
  const indigoPackageVersion = JSON.parse(fs.readFileSync(path.join(source, "api/wasm/indigo-ketcher/package.json"), "utf8")).version
  const indigoPackage = path.join(source, "dist", `indigo-ketcher-${indigoPackageVersion}.tgz`)

  checkout("https://github.com/epam/ketcher.git", ketcher, ketcherRevision, [
    "/*", "!/*/", "/packages/ketcher-standalone/",
  ])
  applyPatch(ketcher, ketcherPatch)
  const standalone = path.join(ketcher, "packages/ketcher-standalone")
  run("npm", ["install", "--ignore-scripts", "--workspaces=false", "--no-save", "--package-lock=false", indigoPackage, "ketcher-core@3.15.0"], standalone)
  fs.mkdirSync(path.join(ketcher, "node_modules"), { recursive: true })
  fs.cpSync(path.join(standalone, "node_modules/indigo-ketcher"), path.join(ketcher, "node_modules/indigo-ketcher"), { recursive: true })
  run("npm", ["run", "build", "--workspaces=false"], standalone)
  fs.copyFileSync(path.join(ketcher, "LICENSE"), path.join(standalone, "LICENSE"))
  fs.copyFileSync(path.join(ketcher, "NOTICE"), path.join(standalone, "dist/KETCHER-NOTICE"))
  fs.copyFileSync(path.join(source, "LICENSE"), path.join(standalone, "dist/INDIGO-LICENSE"))

  fs.mkdirSync(vendor, { recursive: true })
  const packed = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", vendor, "--workspaces=false"], standalone, { stdio: "pipe", encoding: "utf8" }))
  const standalonePackage = path.join(vendor, "ketcher-standalone-3.15.0-rxncanvas.tgz")
  fs.renameSync(path.join(vendor, packed[0].filename), standalonePackage)
  const dist = path.join(standalone, "dist")
  const assets = [
    "main.js",
    `binaryWasm/indigo-ketcher-${indigoPackageVersion}.wasm`,
    `binaryWasmNoRender/indigo-ketcher-norender-${indigoPackageVersion}.wasm`,
  ]
  const provenance = {
    indigoRevision, indigoPackageVersion, ketcherRevision, sdkRevision, sdkVersion,
    patchSha256: sha256(patch), regressionSha256: sha256(regression),
    ketcherPatchSha256: sha256(ketcherPatch),
    indigoPackageSha256: sha256(indigoPackage), standalonePackageSha256: sha256(standalonePackage),
    assets: Object.fromEntries(assets.map((asset) => [asset, sha256(path.join(dist, asset))])),
  }
  fs.writeFileSync(path.join(vendor, "indigo-build.json"), `${JSON.stringify(provenance, null, 2)}\n`)
  console.log(`Built ${standalonePackage}`)
}

if (require.main === module) main()
