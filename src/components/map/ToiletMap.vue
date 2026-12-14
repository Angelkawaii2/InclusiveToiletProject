<script lang="ts" setup>
import {computed, onMounted, onUnmounted, ref, watch} from "vue";
import OlMap from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import OSM from "ol/source/OSM";
import {fromLonLat, toLonLat} from "ol/proj";
import {boundingExtent} from "ol/extent";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Cluster from "ol/source/Cluster";
import {Feature} from "ol";
import {Circle as CircleGeometry, Point} from "ol/geom";
import {Circle as CircleStyle, Fill, Stroke, Style, Text} from "ol/style";
import Icon from "ol/style/Icon";
import Translate from "ol/interaction/Translate";
import Select from "ol/interaction/Select";
import type {ToiletKind} from "@/domain/toilet/v6";
import type {BBox} from "@/domain/geo/distance";

export interface ToiletMapPoint {
  id?: string;
  lon: number;
  lat: number;
  kinds: ToiletKind[];
  hasAccessible?: boolean | null;
  reviewed?: boolean;
}

export type BasemapStyle = "mono" | "light" | "dark";

const props = withDefaults(defineProps<{
  basemapStyle?: BasemapStyle;
  editableMarker?: boolean;
  crosshairPick?: boolean;
  clusterPoints?: boolean;
  selectedPointId?: string;
}>(), {
  basemapStyle: "mono",
  editableMarker: false,
  crosshairPick: false,
  clusterPoints: true,
  selectedPointId: "",
});

const emit = defineEmits<{
  coordinateChange: [location: { lon: number; lat: number }];
  pointClick: [id: string];
  clusterOverlapClick: [ids: string[]];
  viewportChange: [bbox: BBox];
  mapContextAdd: [location: { lon: number; lat: number }];
}>();

const mapElement = ref<HTMLElement | null>(null);
const mapClasses = computed(() => ["map-container", `basemap-${props.basemapStyle}`]);

const markerStyleCache = new Map<string, Style>();

function getMarkerColor(kinds: ToiletKind[]): string {
  if (kinds.includes("allGender")) return "#29a36a";
  if (kinds.includes("male") && !kinds.includes("female")) return "#2f80ed";
  if (kinds.includes("female") && !kinds.includes("male")) return "#f26ba7";
  return "#8b6bdc";
}

function getMarkerStyle(
  kinds: ToiletKind[],
  selected = false,
  hasAccessible = false,
  reviewed = true
): Style {
  const color = getMarkerColor(kinds);
  const strokeColor = !reviewed ? "#f59e0b" : hasAccessible ? "#16a34a" : "#ffffff";
  const key = `${color}|${selected ? 1 : 0}|${strokeColor}`;
  const cached = markerStyleCache.get(key);
  if (cached) return cached;
  const style = new Style({
    image: new CircleStyle({
      radius: selected ? 11 : 7,
      fill: new Fill({color}),
      stroke: new Stroke({
        color: selected ? "#ffffff" : strokeColor,
        width: selected ? 4 : strokeColor === "#ffffff" ? 2 : 2.5,
      }),
    }),
  });
  markerStyleCache.set(key, style);
  return style;
}

const editablePinStyle = new Style({
  image: new Icon({
    anchor: [0.5, 1],
    src: `data:image/svg+xml,${encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" width="48" height="60" viewBox="0 0 48 60">
        <path d="M24 58C21 48 7 38 7 22C7 12.6 14.6 5 24 5s17 7.6 17 17c0 16-14 26-17 36Z" fill="#e34d59" stroke="#ffffff" stroke-width="3"/>
        <circle cx="24" cy="22" r="8" fill="#ffffff"/>
      </svg>
    `)}`,
  }),
});

const emptyStyle = new Style();

const vectorSource = new VectorSource();
const pointFeaturesById = new Map<string, Feature>();
const vectorLayer = new VectorLayer({
  source: vectorSource,
  style: (feature) => {
    if (feature.get("editable")) {
      return props.crosshairPick ? emptyStyle : editablePinStyle;
    }
    return getMarkerStyle(
      feature.get("kinds") || [],
      feature.get("selected") === true,
      feature.get("hasAccessible") === true,
      feature.get("reviewed") !== false
    );
  },
});
vectorLayer.setZIndex(10);

const clusterSource = new Cluster({
  distance: 52,
  minDistance: 16,
  source: vectorSource,
});

const clusterStyles = new Map<number, Style>();

function getClusterStyle(feature: Feature) {
  const clusteredFeatures = feature.get("features") as Feature[] | undefined;
  if (!clusteredFeatures?.length) return getMarkerStyle([]);
  if (clusteredFeatures.length === 1) {
    const point = clusteredFeatures[0];
    return point.get("editable")
      ? editablePinStyle
      : getMarkerStyle(
          point.get("kinds") || [],
          point.get("selected") === true,
          point.get("hasAccessible") === true,
          point.get("reviewed") !== false
        );
  }
  const count = clusteredFeatures.length;
  const cachedStyle = clusterStyles.get(count);
  if (cachedStyle) return cachedStyle;
  const style = new Style({
    image: new CircleStyle({
      radius: Math.min(22, 12 + Math.log2(count) * 3),
      fill: new Fill({color: "#2f80ed"}),
      stroke: new Stroke({color: "#ffffff", width: 2}),
    }),
    text: new Text({
      text: String(count),
      fill: new Fill({color: "#ffffff"}),
      font: "600 12px sans-serif",
    }),
  });
  clusterStyles.set(count, style);
  return style;
}

const clusterLayer = new VectorLayer({
  source: clusterSource,
  style: getClusterStyle,
});
clusterLayer.setZIndex(10);

const userLocationSource = new VectorSource();
const userAccuracyStyle = new Style({
  fill: new Fill({color: "rgba(96, 165, 250, 0.18)"}),
  stroke: new Stroke({color: "rgba(96, 165, 250, 0.78)", width: 2}),
});
const userCenterStyles = [
  new Style({
    image: new CircleStyle({
      radius: 10,
      fill: new Fill({color: "#ffffff"}),
    }),
  }),
  new Style({
    image: new CircleStyle({
      radius: 7,
      fill: new Fill({color: "#1a73e8"}),
    }),
  }),
];
const minimumAccuracyRingPixels = 18;

function getUserLocationStyle(feature: Feature, resolution: number) {
  const type = feature.get("type");
  if (type === "accuracy") return userAccuracyStyle;
  if (type === "center") return userCenterStyles;
  if (type === "minimum-accuracy-ring") {
    const accuracy = feature.get("accuracy");
    return typeof accuracy === "number" && accuracy / resolution < minimumAccuracyRingPixels
      ? userCenterStyles
      : null;
  }
  return null;
}

const userLocationLayer = new VectorLayer({
  source: userLocationSource,
  style: getUserLocationStyle,
});
userLocationLayer.setZIndex(20);

let map: OlMap | null = null;
let translateInteraction: Translate | null = null;
let selectInteraction: Select | null = null;
let selectedPointFeature: Feature | null = null;
let suppressNextMoveEnd = false;
let contextMenuListener: ((event: MouseEvent) => void) | null = null;

function getViewportBBox(): BBox | null {
  if (!map) return null;
  const size = map.getSize();
  if (!size || size[0] <= 0 || size[1] <= 0) return null;
  const extent = map.getView().calculateExtent(size);
  const [minLon, minLat] = toLonLat([extent[0], extent[1]]);
  const [maxLon, maxLat] = toLonLat([extent[2], extent[3]]);
  if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) return null;
  return [minLon, minLat, maxLon, maxLat];
}

function getCenterLonLat(): { lon: number; lat: number } | null {
  if (!map) return null;
  const center = map.getView().getCenter();
  if (!center) return null;
  const [lon, lat] = toLonLat(center);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return {
    lon: Number(lon.toFixed(6)),
    lat: Number(lat.toFixed(6)),
  };
}

function handleClusterSelection(feature: Feature) {
  const clusteredFeatures = feature.get("features") as Feature[] | undefined;
  if (!clusteredFeatures?.length) return;
  if (clusteredFeatures.length > 1) {
    const currentZoom = map?.getView().getZoom() || 0;
    const ids = clusteredFeatures
      .map((item) => item.get("id"))
      .filter((id): id is string => typeof id === "string");

    // Check if points are tightly overlapping or already zoomed in close
    const extent = boundingExtent(
      clusteredFeatures
        .map((item) => item.getGeometry())
        .filter((geom): geom is Point => geom instanceof Point)
        .map((geom) => geom.getCoordinates())
    );
    const span = Math.max(extent[2] - extent[0], extent[3] - extent[1]);

    if (currentZoom >= 17 || span < 15) {
      if (ids.length > 0) emit("clusterOverlapClick", ids);
      return;
    }

    const geometry = feature.getGeometry();
    if (!(geometry instanceof Point) || !map) return;
    map.getView().animate({
      center: geometry.getCoordinates(),
      zoom: Math.min(18, currentZoom + 2),
      duration: 240,
    });
    return;
  }
  const recordId = clusteredFeatures[0].get("id");
  if (typeof recordId === "string") emit("pointClick", recordId);
}

function updateEditablePinCoordinate(lon: number, lat: number) {
  const coord = fromLonLat([lon, lat]);
  const firstEditable = [...pointFeaturesById.values()].find((item) => item.get("editable"));
  if (firstEditable) {
    firstEditable.setGeometry(new Point(coord));
    firstEditable.set("lon", lon, true);
    firstEditable.set("lat", lat, true);
  }
  emit("coordinateChange", {
    lon: Number(lon.toFixed(6)),
    lat: Number(lat.toFixed(6)),
  });
}

onMounted(() => {
  if (!mapElement.value) return;
  const pointLayer = props.clusterPoints ? clusterLayer : vectorLayer;
  map = new OlMap({
    target: mapElement.value,
    layers: [
      new TileLayer({
        className: "ol-layer osm-basemap-layer",
        source: new OSM(),
      }),
      pointLayer,
      userLocationLayer,
    ],
    view: new View({
      center: fromLonLat([121.47, 31.23]),
      zoom: 11,
    }),
  });

  map.on("moveend", () => {
    const bbox = getViewportBBox();
    if (bbox) emit("viewportChange", bbox);
    if (props.crosshairPick) {
      if (suppressNextMoveEnd) {
        suppressNextMoveEnd = false;
        return;
      }
      const center = getCenterLonLat();
      if (center) emit("coordinateChange", center);
    }
  });

  if (props.editableMarker) {
    translateInteraction = new Translate({
      layers: [vectorLayer],
      hitTolerance: 12,
    });
    translateInteraction.on("translateend", (event) => {
      const feature = event.features.item(0);
      const geometry = feature?.getGeometry();
      if (!(geometry instanceof Point)) return;
      const [lon, lat] = toLonLat(geometry.getCoordinates());
      emit("coordinateChange", {
        lon: Number(lon.toFixed(6)),
        lat: Number(lat.toFixed(6)),
      });
    });
    map.addInteraction(translateInteraction);

    // Click anywhere on editable map to drop/move pin
    map.on("singleclick", (event) => {
      if (props.crosshairPick) return;
      const [lon, lat] = toLonLat(event.coordinate);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
      updateEditablePinCoordinate(lon, lat);
    });
  }

  if (props.clusterPoints) {
    selectInteraction = new Select({
      layers: [clusterLayer],
      hitTolerance: 12,
      style: null,
    });
    selectInteraction.on("select", (event) => {
      const selectedFeature = event.selected[0];
      if (selectedFeature) handleClusterSelection(selectedFeature);
      selectInteraction?.getFeatures().clear();
    });
    map.addInteraction(selectInteraction);

    contextMenuListener = (event: MouseEvent) => {
      if (!map) return;
      event.preventDefault();
      const pixel = map.getEventPixel(event);
      const coordinate = map.getCoordinateFromPixel(pixel);
      if (!coordinate) return;
      const [lon, lat] = toLonLat(coordinate);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
      emit("mapContextAdd", {
        lon: Number(lon.toFixed(6)),
        lat: Number(lat.toFixed(6)),
      });
    };
    map.getViewport().addEventListener("contextmenu", contextMenuListener);
  }
});

function setPoints(points: ToiletMapPoint[]) {
  const shouldFit = pointFeaturesById.size === 0;
  const incomingIds = new Set<string>();
  const featuresToAdd: Feature[] = [];
  let stylesChanged = false;

  points.forEach((item, index) => {
    const pointKey = item.id ?? `__point-${index}`;
    const kindsKey = `${item.kinds.join("|")}|${item.hasAccessible ? 1 : 0}|${item.reviewed === false ? 0 : 1}`;
    incomingIds.add(pointKey);
    const existing = pointFeaturesById.get(pointKey);
    if (existing) {
      if (existing.get("lon") !== item.lon || existing.get("lat") !== item.lat) {
        existing.setGeometry(new Point(fromLonLat([item.lon, item.lat])));
        existing.set("lon", item.lon, true);
        existing.set("lat", item.lat, true);
      }
      if (existing.get("kindsKey") !== kindsKey) {
        existing.set("kinds", item.kinds, true);
        existing.set("hasAccessible", item.hasAccessible === true, true);
        existing.set("reviewed", item.reviewed !== false, true);
        existing.set("kindsKey", kindsKey, true);
        stylesChanged = true;
      }
      return;
    }
    const feature = new Feature({
      geometry: new Point(fromLonLat([item.lon, item.lat])),
      id: item.id,
      lon: item.lon,
      lat: item.lat,
      kinds: item.kinds,
      hasAccessible: item.hasAccessible === true,
      reviewed: item.reviewed !== false,
      kindsKey,
      editable: props.editableMarker,
    });
    pointFeaturesById.set(pointKey, feature);
    featuresToAdd.push(feature);
  });

  const featuresToRemove: Feature[] = [];
  for (const [id, feature] of pointFeaturesById) {
    if (incomingIds.has(id)) continue;
    pointFeaturesById.delete(id);
    featuresToRemove.push(feature);
  }
  if (featuresToRemove.length > 0) vectorSource.removeFeatures(featuresToRemove);
  if (featuresToAdd.length > 0) vectorSource.addFeatures(featuresToAdd);
  if (stylesChanged) {
    vectorLayer.changed();
    clusterLayer.changed();
  }
  setSelectedPoint(props.selectedPointId);

  if (!map || points.length === 0 || !shouldFit) return;
  suppressNextMoveEnd = true;
  map.getView().fit(vectorSource.getExtent(), {
    padding: [36, 36, 36, 36],
    maxZoom: 15,
    duration: 220,
  });
}

function setSelectedPoint(id = "") {
  const nextFeature = id ? pointFeaturesById.get(id) ?? null : null;
  if (selectedPointFeature === nextFeature) return;
  selectedPointFeature?.set("selected", false, true);
  nextFeature?.set("selected", true, true);
  selectedPointFeature = nextFeature;
  vectorLayer.changed();
  clusterLayer.changed();
}

function focusPoint(lon: number, lat: number, zoom = 17) {
  if (!map) return;
  suppressNextMoveEnd = true;
  map.getView().animate({
    center: fromLonLat([lon, lat]),
    zoom,
    duration: 260,
  });
}

function setUserLocation(location: { lon: number; lat: number; accuracy?: number | null } | null) {
  userLocationSource.clear();
  if (!location) return;
  const center = fromLonLat([location.lon, location.lat]);
  const accuracy = Number.isFinite(location.accuracy) && (location.accuracy || 0) > 0
    ? location.accuracy!
    : 40;
  userLocationSource.addFeature(new Feature({
    geometry: new CircleGeometry(center, accuracy),
    type: "accuracy",
  }));
  userLocationSource.addFeature(new Feature({
    geometry: new Point(center),
    type: "minimum-accuracy-ring",
    accuracy,
  }));
  if (accuracy <= 40) {
    userLocationSource.addFeature(new Feature({
      geometry: new Point(center),
      type: "center",
    }));
  }
}

function fitAroundLocation(location: { lon: number; lat: number }, points: Array<{ lon: number; lat: number }> = []) {
  if (!map) return;
  const coordinates = [
    fromLonLat([location.lon, location.lat]),
    ...points.map((point) => fromLonLat([point.lon, point.lat])),
  ];
  if (coordinates.length === 1) {
    map.getView().animate({
      center: coordinates[0],
      zoom: 16,
      duration: 260,
    });
    return;
  }
  map.getView().fit(boundingExtent(coordinates), {
    padding: [96, 96, 96, 96],
    minResolution: 1.2,
    maxZoom: 16,
    duration: 300,
  });
}

watch(() => props.crosshairPick, () => {
  vectorLayer.changed();
});

defineExpose({
  setPoints,
  setSelectedPoint,
  focusPoint,
  setUserLocation,
  fitAroundLocation,
  getViewportBBox,
  getCenterLonLat,
});

watch(() => props.selectedPointId, (id) => {
  setSelectedPoint(id);
}, {immediate: true});

onUnmounted(() => {
  if (map && contextMenuListener) {
    map.getViewport().removeEventListener("contextmenu", contextMenuListener);
  }
  if (map && translateInteraction) map.removeInteraction(translateInteraction);
  if (map && selectInteraction) map.removeInteraction(selectInteraction);
  contextMenuListener = null;
  translateInteraction = null;
  selectInteraction = null;
  selectedPointFeature = null;
  pointFeaturesById.clear();
  vectorSource.clear();
  map?.setTarget(undefined);
  map = null;
});
</script>

<template>
  <div class="map-shell">
    <div ref="mapElement" :class="mapClasses"></div>
    <div v-if="crosshairPick" class="map-crosshair" aria-hidden="true">
      <svg width="36" height="44" viewBox="0 0 48 60">
        <path d="M24 58C21 48 7 38 7 22C7 12.6 14.6 5 24 5s17 7.6 17 17c0 16-14 26-17 36Z" fill="#e34d59" stroke="#ffffff" stroke-width="3"/>
        <circle cx="24" cy="22" r="8" fill="#ffffff"/>
      </svg>
    </div>
  </div>
</template>

<style scoped>
.map-shell {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 360px;
}

.map-container {
  width: 100%;
  min-height: 360px;
  height: 100%;
}

.map-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -100%);
  pointer-events: none;
  z-index: 15;
  filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.28));
}

.map-container.basemap-mono :deep(.osm-basemap-layer canvas) {
  filter: grayscale(1) saturate(0) contrast(0.95) brightness(1.05);
}

.map-container.basemap-light :deep(.osm-basemap-layer canvas) {
  filter: saturate(0.55) contrast(0.82) brightness(1.14);
}

.map-container.basemap-dark :deep(.osm-basemap-layer canvas) {
  filter: invert(0.92) hue-rotate(180deg) saturate(0.48) contrast(0.88) brightness(0.9);
}
</style>
