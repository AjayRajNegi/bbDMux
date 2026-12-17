/**
 * Node-only entry point for `@bbdmux/shared`.
 *
 * Configuration loading and other helpers that depend on Node built-ins live
 * here so the main entry stays safe to import from the browser.
 */
export * from "./aws";
export * from "./config";
