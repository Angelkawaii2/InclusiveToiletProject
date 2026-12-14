import type {MediaAsset} from "@/domain/toilet/v6";
import {getMediaBlob, putMediaBlob} from "@/domain/storage/itpDb";

export const IDB_MEDIA_PREFIX = "idb://media/";

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
    if (typeof crypto !== "undefined" && crypto.subtle) {
        const digest = await crypto.subtle.digest("SHA-256", buffer);
        return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    return `fallback-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = (err) => {
            URL.revokeObjectURL(url);
            reject(err);
        };
        img.src = url;
    });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mimeType, quality));
}

export interface ProcessedCaptureImage {
    asset: MediaAsset;
    sizeBytes: number;
    width: number;
    height: number;
}

/**
 * Resizes image to maxEdge (default 1280px), strips EXIF metadata by re-encoding
 * on canvas to WebP (fallback JPEG), deduplicates by SHA-256, and stores the Blob in IndexedDB.
 */
export async function processCaptureImage(
    file: File,
    options: { maxEdge?: number; quality?: number; caption?: string } = {}
): Promise<ProcessedCaptureImage> {
    const maxEdge = options.maxEdge ?? 1280;
    const quality = options.quality ?? 0.76;

    const img = await loadImageElement(file);
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建图片压缩画布");
    ctx.drawImage(img, 0, 0, width, height);

    let blob = await canvasToBlob(canvas, "image/webp", quality);
    let mimeType = "image/webp";
    if (!blob || blob.type !== "image/webp") {
        blob = await canvasToBlob(canvas, "image/jpeg", quality);
        mimeType = "image/jpeg";
    }
    if (!blob) throw new Error("图片压缩失败");

    const hash = await computeSha256Hex(await blob.arrayBuffer());
    const id = hash.slice(0, 16);
    const createdAt = Date.now();

    await putMediaBlob({
        id,
        hash,
        blob,
        mimeType,
        sizeBytes: blob.size,
        width,
        height,
        createdAt,
    });

    return {
        asset: {
            id,
            type: "image",
            url: `${IDB_MEDIA_PREFIX}${id}`,
            hash,
            caption: options.caption,
            createdAt,
        },
        sizeBytes: blob.size,
        width,
        height,
    };
}

const resolvedUrlCache = new Map<string, string>();

export async function resolveMediaUrl(url: string): Promise<string> {
    if (!url.startsWith(IDB_MEDIA_PREFIX)) return url;
    const cached = resolvedUrlCache.get(url);
    if (cached) return cached;
    const id = url.slice(IDB_MEDIA_PREFIX.length);
    const stored = await getMediaBlob(id);
    if (!stored?.blob) return "";
    const objectUrl = URL.createObjectURL(stored.blob);
    resolvedUrlCache.set(url, objectUrl);
    return objectUrl;
}
