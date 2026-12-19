/// <reference types="vite/client" />

// Typed `import.meta.env` — add every VITE_* variable the app reads here.
interface ImportMetaEnv {
  readonly VITE_API_BASE?: string;
  readonly VITE_OPERATOR_NAME?: string;
  readonly VITE_OPERATOR_ADDRESS?: string;
  readonly VITE_PRIVACY_EMAIL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
