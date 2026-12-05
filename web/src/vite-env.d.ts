/// <reference types="vite/client" />

declare module "ketcher-standalone/dist/binaryWasmNoRender" {
  import type { StructService, StructServiceOptions } from "ketcher-core"

  export class StandaloneStructServiceProvider {
    createStructService(options: StructServiceOptions): StructService
  }
}
