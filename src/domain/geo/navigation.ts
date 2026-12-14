import type {LatLon} from "./distance";

export type NavigationProvider = "system" | "amap" | "baidu" | "tencent" | "apple" | "osm";

export const NAVIGATION_PROVIDER_OPTIONS: Array<{ label: string; value: NavigationProvider }> = [
    {label: "系统默认 (geo:)", value: "system"},
    {label: "高德地图", value: "amap"},
    {label: "百度地图", value: "baidu"},
    {label: "腾讯地图", value: "tencent"},
    {label: "Apple 地图", value: "apple"},
    {label: "OpenStreetMap", value: "osm"},
];

export interface NavigationTarget {
    lat: number;
    lon: number;
    name?: string;
}

export function buildNavigationUrl(
    target: NavigationTarget,
    provider: NavigationProvider,
    origin?: LatLon | null
): string {
    const lat = target.lat;
    const lon = target.lon;
    const label = encodeURIComponent(target.name || "卫生间");

    switch (provider) {
        case "amap":
            return `https://uri.amap.com/marker?position=${lon},${lat}&name=${label}&coordinate=wgs84&callnative=1`;
        case "baidu":
            return `https://api.map.baidu.com/marker?location=${lat},${lon}&title=${label}&coord_type=wgs84&output=html`;
        case "tencent":
            return `https://apis.map.qq.com/uri/v1/marker?marker=coord:${lat},${lon};title:${label}&referer=InclusiveToiletProject`;
        case "apple":
            return origin
                ? `https://maps.apple.com/?saddr=${origin.lat},${origin.lon}&daddr=${lat},${lon}&q=${label}`
                : `https://maps.apple.com/?daddr=${lat},${lon}&q=${label}`;
        case "osm":
            return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`;
        case "system":
        default:
            return `geo:${lat},${lon}?q=${lat},${lon}(${label})`;
    }
}

export function openNavigation(
    target: NavigationTarget,
    options: { provider?: NavigationProvider; origin?: LatLon | null } = {}
) {
    const provider = options.provider ?? "system";
    const url = buildNavigationUrl(target, provider, options.origin);
    if (provider !== "system") {
        window.open(url, "_blank", "noopener,noreferrer");
        return;
    }
    const fallbackUrl = buildNavigationUrl(target, "apple", options.origin);
    const openedAt = Date.now();
    window.location.href = url;
    window.setTimeout(() => {
        if (document.hidden || Date.now() - openedAt > 1600) return;
        window.open(fallbackUrl, "_blank", "noopener,noreferrer");
    }, 700);
}
