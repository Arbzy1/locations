/** Dates follow the browser's language, so give every test the same one. */
Object.defineProperty(globalThis.navigator, "language", { value: "en-GB", configurable: true });
