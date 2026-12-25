// Image imports (Vite turns them into URLs). tsconfig has no Vite client types ("types": []).
declare module '*.png' {
  const src: string;
  export default src;
}

// Style sheets and font packages, imported for their effect (Vite puts them into the page).
declare module '*.css';

// The hub's third-party notices (scripts/generate-licenses.ts), imported lazily by the hub window.
// Declared here so the compiler does not type the large JSON itself.
declare module '*/third-party-licenses.json' {
  const data: import('./admin/licenseTypes').ThirdPartyLicenses;
  export default data;
}

/** The hub's version (hub/Cargo.toml), set by the Vite configs of the hub window. */
declare const __HUB_VERSION__: string;
