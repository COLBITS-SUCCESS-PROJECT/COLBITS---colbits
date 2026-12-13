import '@testing-library/jest-dom'
import { transferableAbortController } from 'node:util'
import { vi } from 'vitest'

// jsdom replaces these globals, and on Node 24 fetch rejects a signal that is not Node's own.
const nodeController = transferableAbortController()
globalThis.AbortController = nodeController.constructor as typeof AbortController
globalThis.AbortSignal = nodeController.signal.constructor as typeof AbortSignal

vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8080')
vi.stubEnv('VITE_APP_ENV', 'development')
vi.stubEnv('VITE_ENABLE_MSW', 'false')

// jsdom has no ResizeObserver; Recharts' ResponsiveContainer needs one (it never reports a size, so charts stay empty).
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

// jsdom has no modal dialogs: components call showModal()/close() from effects and their cleanups,
// so both stay defined for the whole run (a per-test mock that deletes them breaks the unmount).
if (typeof HTMLDialogElement !== 'undefined') {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
}
