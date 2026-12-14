import {defineStore} from "pinia";
import type {ToiletPlace} from "@/domain/toilet/v6";
import type {LatLon} from "@/domain/geo/distance";

export type WorkspaceTab = "search" | "maintenance" | "data-transfer" | "settings";

export const useWorkspaceStore = defineStore("workspace", {
    state: () => ({
        activeTab: "search" as WorkspaceTab,
        selectedToilet: null as ToiletPlace | null,
        captureOpen: false,
        captureInitialCoords: null as LatLon | null,
        editOpen: false,
    }),
    actions: {
        openSearch() {
            this.activeTab = "search";
        },
        openCapture(coords?: LatLon | null) {
            this.captureInitialCoords = coords ? {lat: coords.lat, lon: coords.lon} : null;
            this.captureOpen = true;
        },
        closeCapture() {
            this.captureOpen = false;
            this.captureInitialCoords = null;
        },
        openMaintenance() {
            this.activeTab = "maintenance";
        },
        editToilet(toilet: ToiletPlace) {
            this.selectedToilet = toilet;
            this.captureOpen = false;
            this.editOpen = true;
        },
        closeEditor() {
            this.editOpen = false;
        },
        selectToilet(toilet: ToiletPlace) {
            this.selectedToilet = toilet;
        }
    }
});
