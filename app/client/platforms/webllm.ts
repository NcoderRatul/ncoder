"use client";

import type {
  ChatCompletionMessageParam,
  InitProgressReport,
  MLCEngineInterface,
} from "@mlc-ai/web-llm";
import { webllmModels } from "@/app/constant";
import { useAppConfig, useChatStore } from "@/app/store";
import { useWebLLMStore } from "@/app/store/webllm";
import { getMessageTextContent } from "@/app/utils";
import { ChatOptions, LLMApi, LLMModel, LLMUsage, SpeechOptions } from "../api";

let sharedEngine: MLCEngineInterface | null = null;
let loadedModelId: string | null = null;
let loadingPromise: Promise<MLCEngineInterface> | null = null;
let loadingTargetId: string | null = null;
const progressListeners = new Set<(report: InitProgressReport) => void>();

async function ensureEngine(
  modelId: string,
  onProgress?: (report: InitProgressReport) => void,
): Promise<MLCEngineInterface> {
  if (typeof window === "undefined" || !("gpu" in navigator)) {
    throw new Error(
      "WebGPU is not available in this browser. Use Chrome or Edge 113+ with hardware acceleration enabled to run local WebLLM models.",
    );
  }

  const webllmStore = useWebLLMStore.getState();

  if (sharedEngine && loadedModelId === modelId) {
    webllmStore.setProgress({
      supported: true,
      status: "ready",
      loadedModelId: modelId,
      loadingModelId: null,
      progress: 1,
      progressText: "Model ready",
      error: null,
    });
    return sharedEngine;
  }

  if (onProgress) {
    progressListeners.add(onProgress);
  }

  if (loadingPromise && loadingTargetId === modelId) {
    try {
      return await loadingPromise;
    } finally {
      if (onProgress) progressListeners.delete(onProgress);
    }
  }

  loadingTargetId = modelId;
  webllmStore.setProgress({
    supported: true,
    status: "loading",
    loadingModelId: modelId,
    progress: 0,
    progressText: `Downloading & preparing ${modelId}...`,
    error: null,
  });

  loadingPromise = (async () => {
    const { CreateMLCEngine } = await import("@mlc-ai/web-llm");

    if (sharedEngine) {
      try {
        await sharedEngine.unload();
      } catch {
        // Ignore unload errors when switching local models
      }
      sharedEngine = null;
      loadedModelId = null;
    }

    const engine = await CreateMLCEngine(modelId, {
      initProgressCallback: (report: InitProgressReport) => {
        useWebLLMStore.getState().setProgress({
          status: "loading",
          loadingModelId: modelId,
          progress: report.progress ?? 0,
          progressText: report.text,
        });
        progressListeners.forEach((listener) => listener(report));
      },
    });

    sharedEngine = engine;
    loadedModelId = modelId;
    useWebLLMStore.getState().setProgress({
      status: "ready",
      loadedModelId: modelId,
      loadingModelId: null,
      progress: 1,
      progressText: `${modelId} ready on WebGPU`,
      error: null,
      cachedModels: {
        ...useWebLLMStore.getState().cachedModels,
        [modelId]: true,
      },
    });
    return engine;
  })()
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      useWebLLMStore.getState().setProgress({
        status: "error",
        loadingModelId: null,
        error: msg,
        progressText: msg,
      });
      throw err;
    })
    .finally(() => {
      loadingPromise = null;
      loadingTargetId = null;
    });

  try {
    return await loadingPromise;
  } finally {
    if (onProgress) progressListeners.delete(onProgress);
  }
}

export async function preloadWebLLMModel(modelId: string): Promise<void> {
  await ensureEngine(modelId);
}

export async function unloadWebLLMModel(): Promise<void> {
  if (sharedEngine) {
    await sharedEngine.unload();
    sharedEngine = null;
    loadedModelId = null;
  }
  useWebLLMStore.getState().setProgress({
    status: "idle",
    loadedModelId: null,
    loadingModelId: null,
    progress: 0,
    progressText: "",
    error: null,
  });
}

export class WebLLMApi implements LLMApi {
  async chat(options: ChatOptions) {
    const controller = new AbortController();
    options.onController?.(controller);

    const modelConfig = {
      ...useAppConfig.getState().modelConfig,
      ...useChatStore.getState().currentSession().mask.modelConfig,
      ...options.config,
    };

    const modelId = modelConfig.model || webllmModels[0];
    let aborted = false;

    const onAbort = () => {
      aborted = true;
      try {
        sharedEngine?.interruptGenerate();
      } catch {
        // Ignore interrupt errors if engine is not generating
      }
    };
    controller.signal.addEventListener("abort", onAbort, { once: true });

    try {
      const engine = await ensureEngine(modelId, (report) => {
        if (!aborted && options.config.stream) {
          const pct = Math.round((report.progress ?? 0) * 100);
          options.onUpdate?.(
            `⏳ **First-time local model download** (\`${modelId}\` — ${pct}%)\n\n${report.text}\n\n*This is not an error — weights are cached in your browser so future chats start immediately.*`,
            "",
          );
        }
      });

      if (aborted) {
        options.onFinish("", new Response("", { status: 200 }));
        return;
      }

      const messages: ChatCompletionMessageParam[] = options.messages.map(
        (m) => ({
          role: m.role,
          content: getMessageTextContent(m),
        }),
      );

      const temperature = modelConfig.temperature ?? 0.7;
      const top_p = modelConfig.top_p ?? 1;
      const max_tokens = Math.min(modelConfig.max_tokens || 2048, 8192);

      if (options.config.stream) {
        let fullText = "";
        const chunks = await engine.chat.completions.create({
          messages,
          stream: true,
          temperature,
          top_p,
          max_tokens,
          presence_penalty: modelConfig.presence_penalty,
          frequency_penalty: modelConfig.frequency_penalty,
        });

        for await (const chunk of chunks) {
          if (aborted) break;
          const delta = chunk.choices?.[0]?.delta?.content ?? "";
          if (delta) {
            fullText += delta;
            options.onUpdate?.(fullText, delta);
          }
        }

        options.onFinish(fullText, new Response(fullText, { status: 200 }));
      } else {
        const reply = await engine.chat.completions.create({
          messages,
          stream: false,
          temperature,
          top_p,
          max_tokens,
        });
        const text = reply.choices?.[0]?.message?.content ?? "";
        options.onFinish(text, new Response(text, { status: 200 }));
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (options.onError) {
        options.onError(error);
      } else {
        throw error;
      }
    } finally {
      controller.signal.removeEventListener("abort", onAbort);
    }
  }

  async speech(_options: SpeechOptions): Promise<ArrayBuffer> {
    throw new Error(
      "Speech synthesis is not supported by local WebLLM models.",
    );
  }

  async usage(): Promise<LLMUsage> {
    return { used: 0, total: 0 };
  }

  async models(): Promise<LLMModel[]> {
    return webllmModels.map((name, idx) => ({
      name,
      displayName: name,
      available: true,
      sorted: 10000 + idx,
      provider: {
        id: "webllm",
        providerName: "WebLLM",
        providerType: "webllm",
        sorted: 0,
      },
    }));
  }
}
