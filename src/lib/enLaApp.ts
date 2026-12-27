// ¿El campus está abierto dentro de la app de escritorio? La app pone window.genesisDesktop antes de cargar la página
// (desktop/src/preload.cjs). En un navegador no existe.
export const EN_LA_APP = typeof window !== 'undefined' && Boolean((window as unknown as { genesisDesktop?: unknown }).genesisDesktop);
