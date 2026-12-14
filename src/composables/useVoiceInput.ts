import {onBeforeUnmount, ref} from "vue";

interface SpeechRecognitionAlternativeLike {
    transcript: string;
}

interface SpeechRecognitionResultLike {
    isFinal: boolean;
    0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
    results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: ((event: SpeechRecognitionEventLike) => void) | null;
    onerror: ((event: { error: string }) => void) | null;
    onend: (() => void) | null;
    start(): void;
    stop(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
        SpeechRecognition?: SpeechRecognitionCtor;
        webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useVoiceInput() {
    const isSupported = Boolean(getRecognitionCtor());
    const isListening = ref(false);
    const errorMessage = ref("");
    let recognition: SpeechRecognitionLike | null = null;

    function stop() {
        try {
            recognition?.stop();
        } catch {
            // ignore stop errors when already inactive
        }
        isListening.value = false;
    }

    function start(callbacks: {
        onInterim?: (text: string) => void;
        onFinal?: (text: string) => void;
        lang?: string;
    }) {
        const Ctor = getRecognitionCtor();
        if (!Ctor) {
            errorMessage.value = "当前浏览器不支持语音识别";
            return false;
        }
        stop();
        errorMessage.value = "";
        recognition = new Ctor();
        recognition.lang = callbacks.lang ?? "zh-CN";
        recognition.continuous = false;
        recognition.interimResults = true;

        recognition.onresult = (event) => {
            let finalText = "";
            let interimText = "";
            for (let i = 0; i < event.results.length; i++) {
                const res = event.results[i];
                const text = res[0]?.transcript || "";
                if (res.isFinal) finalText += text;
                else interimText += text;
            }
            if (interimText) callbacks.onInterim?.(interimText);
            if (finalText.trim()) callbacks.onFinal?.(finalText.trim());
        };

        recognition.onerror = (event) => {
            errorMessage.value = event.error === "not-allowed"
                ? "麦克风权限被拒绝，请在浏览器设置中允许使用麦克风"
                : `语音识别失败（${event.error}）`;
            isListening.value = false;
        };

        recognition.onend = () => {
            isListening.value = false;
        };

        try {
            recognition.start();
            isListening.value = true;
            return true;
        } catch {
            errorMessage.value = "无法启动语音识别";
            isListening.value = false;
            return false;
        }
    }

    onBeforeUnmount(() => stop());

    return {
        isSupported,
        isListening,
        errorMessage,
        start,
        stop,
    };
}
