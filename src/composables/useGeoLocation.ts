import {ref} from "vue";
import {ElMessage, ElNotification} from "element-plus";
import {getLocationPermissionState} from "@/domain/geo/locationPermission";
import {type CurrentLocation, requestCurrentLocation} from "@/domain/geo/currentLocation";

export interface LocateOptions {
    forceRefresh?: boolean;
    timeout?: number;
    showPermissionHint?: boolean;
    notifyStyle?: "message" | "notification" | "silent";
    reason?: string;
}

export function useGeoLocation() {
    const isLocating = ref(false);
    const locationError = ref("");

    function emitHint(message: string, style: LocateOptions["notifyStyle"]) {
        if (style === "silent") return;
        if (style === "notification") {
            ElNotification.info({
                title: "需要位置权限",
                message,
                position: "top-right",
                duration: 2600,
            });
            return;
        }
        ElMessage.info(message);
    }

    function emitError(message: string, style: LocateOptions["notifyStyle"]) {
        locationError.value = message;
        if (style === "message") ElMessage.error(message);
    }

    async function locate(options: LocateOptions = {}): Promise<CurrentLocation | null> {
        const {
            forceRefresh = false,
            timeout = 8000,
            showPermissionHint = true,
            notifyStyle = "message",
            reason = "用户主动定位",
        } = options;

        locationError.value = "";
        if (!navigator.geolocation) {
            emitError("当前浏览器不支持定位，请使用支持位置权限的浏览器。", notifyStyle);
            return null;
        }
        const permissionState = await getLocationPermissionState();
        if (permissionState === "denied") {
            emitError("定位权限未开启，请在浏览器或系统设置中允许访问位置后重试。", notifyStyle);
            return null;
        }
        if (showPermissionHint && permissionState === "prompt") {
            emitHint("请在浏览器授权弹窗中允许使用当前位置。", notifyStyle);
        }

        isLocating.value = true;
        try {
            const location = await requestCurrentLocation({forceRefresh, timeout, reason});
            if (!location) {
                emitError("定位失败或超时，请确认已开启定位服务和浏览器位置权限后重试。", notifyStyle);
                return null;
            }
            return location;
        } finally {
            isLocating.value = false;
        }
    }

    return {
        isLocating,
        locationError,
        locate,
    };
}
