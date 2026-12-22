export interface PlacePreviewReadiness {
  idle: boolean;
  styleLoaded: boolean;
  tilesLoaded: boolean;
  sourceLoaded: boolean;
  roadFeatureCount: number;
  buildingFeatureCount: number;
  error?: string;
}

export function placePreviewReadinessError(state: PlacePreviewReadiness, vectorTileResponses: number): string | undefined {
  if (state.error) return state.error;
  if (!state.idle) return 'Map did not reach idle';
  if (!state.styleLoaded) return 'Map style is not loaded';
  if (!state.tilesLoaded) return 'Visible map tiles are still loading';
  if (!state.sourceLoaded) return 'The OSM vector tile source is still loading';
  if (vectorTileResponses === 0) return 'No OSM vector tile responses succeeded';
  if (state.roadFeatureCount === 0) return 'No road features are visible in the preview viewport';
  if (state.buildingFeatureCount === 0) return 'No building features are visible in the preview viewport';
  return undefined;
}
