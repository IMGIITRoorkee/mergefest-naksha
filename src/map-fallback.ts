export const BASEMAP_TIMEOUT = 10_000;
export const FALLBACK_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: 'background', type: 'background' as const, paint: { 'background-color': '#e9e6df' } }],
};

export function fallbackPlaceNames(places: { features: { properties: { name: string } }[] }): string[] {
  return places.features.map(({ properties }) => properties.name);
}

export function ensurePlaceLayers<TSource, TLayer extends { id: string }>(
  hasSource: () => boolean,
  addSource: (source: TSource) => void,
  hasLayer: (id: string) => boolean,
  addLayer: (layer: TLayer) => void,
  source: TSource,
  layers: TLayer[],
): void {
  if (!hasSource()) addSource(source);
  layers.forEach((layer) => {
    if (!hasLayer(layer.id)) addLayer(layer);
  });
}

export interface BasemapLoaderOptions<TStyle> {
  fetchStyle(signal: AbortSignal): Promise<TStyle>;
  applyStyle(style: TStyle): Promise<void>;
  restoreFallback(): void;
  setError(visible: boolean): void;
  setBusy?(busy: boolean): void;
  requestTimeout?: number;
  styleTimeout?: number;
}

export class BasemapLoader<TStyle> {
  private attempt = 0;
  private controller?: AbortController;
  private readonly options: BasemapLoaderOptions<TStyle>;

  constructor(options: BasemapLoaderOptions<TStyle>) {
    this.options = options;
  }

  async load(): Promise<boolean> {
    const attempt = ++this.attempt;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.options.restoreFallback();
    this.options.setBusy?.(true);

    try {
      const style = await withTimeout(
        this.options.fetchStyle(controller.signal),
        this.options.requestTimeout ?? BASEMAP_TIMEOUT,
        'Background style request timed out',
        () => controller.abort(),
      );
      if (attempt !== this.attempt) return false;
      await withTimeout(
        this.options.applyStyle(style),
        this.options.styleTimeout ?? BASEMAP_TIMEOUT,
        'Background style application timed out',
      );
      if (attempt !== this.attempt) return false;
      this.options.setError(false);
      return true;
    } catch {
      if (attempt !== this.attempt) return false;
      this.options.restoreFallback();
      this.options.setError(true);
      return false;
    } finally {
      if (attempt === this.attempt) {
        this.controller = undefined;
        this.options.setBusy?.(false);
      }
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout?.();
      reject(new Error(message));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function supportsWebGL2(createCanvas: () => { getContext(type: string): unknown }): boolean {
  return Boolean(createCanvas().getContext('webgl2'));
}
