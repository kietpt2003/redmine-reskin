declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

/** Read from Git at build time, see scripts/app-version.mjs. */
export const appVersion = `v${__APP_VERSION__}${__APP_COMMIT__ ? ` · ${__APP_COMMIT__}` : ''}`;
