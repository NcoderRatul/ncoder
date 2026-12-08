import { create } from "zustand";
import { webllmModels } from "../constant";

export type WebLLMStatus = "idle" | "loading" | "ready" | "error";

interface WebLLMState {
  supported: boolean | null;
  status: WebLLMStatus;
  loadedModelId: string | null;
  loadingModelId: string | null;
  progress: number;
  progressText: string;
  error: string | null;
  cachedModels: Record<string, boolean>;

  checkSupport: () => boolean;
  setProgress: (patch: Partial<WebLLMState>) => void;
  refreshCachedModels: () => Promise<void>;
  deleteCachedModel: (modelId: string) => Promise<void>;
}

export const useWebLLMStore = create<WebLLMState>((set) => ({
  supported: typeof navigator !== "undefined" ? "gpu" in navigator : null,
  status: "idle",
  loadedModelId: null,
  loadingModelId: null,
  progress: 0,
  progressText: "",
  error: null,
  cachedModels: {},

  checkSupport() {
    const ok = typeof navigator !== "undefined" && "gpu" in navigator;
    set({ supported: ok });
    return ok;
  },

  setProgress(patch) {
    set((state) => ({ ...state, ...patch }));
  },

  async refreshCachedModels() {
    if (typeof window === "undefined") return;
    try {
      const { hasModelInCache } = await import("@mlc-ai/web-llm");
      const entries = await Promise.all(
        webllmModels.map(async (id) => {
          try {
            const cached = await hasModelInCache(id);
            return [id, cached] as const;
          } catch {
            return [id, false] as const;
          }
        }),
      );
      set({ cachedModels: Object.fromEntries(entries) });
    } catch {
      // Ignore cache probe failures when WebGPU/CacheStorage is unavailable
    }
  },

  async deleteCachedModel(modelId: string) {
    if (typeof window === "undefined") return;
    const { deleteModelAllInfoInCache } = await import("@mlc-ai/web-llm");
    await deleteModelAllInfoInCache(modelId);
    set((state) => ({
      cachedModels: { ...state.cachedModels, [modelId]: false },
    }));
  },
}));
