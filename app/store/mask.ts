import { BUILTIN_MASKS } from "../masks";
import { getLang, Lang } from "../locales";
import { DEFAULT_TOPIC, ChatMessage } from "./chat";
import { ModelConfig, useAppConfig } from "./config";
import { StoreKey } from "../constant";
import { nanoid } from "nanoid";
import { createPersistStore } from "../utils/store";

export type Mask = {
  id: string;
  createdAt: number;
  avatar: string;
  name: string;
  hideContext?: boolean;
  context: ChatMessage[];
  syncGlobalConfig?: boolean;
  modelConfig: ModelConfig;
  lang: Lang;
  builtin: boolean;
  plugin?: string[];
  enableArtifacts?: boolean;
  enableCodeFold?: boolean;
  description?: string;
  tags?: string[];
  author?: string;
  sourcePack?: string;
};

export const DEFAULT_MASK_STATE = {
  masks: {} as Record<string, Mask>,
  language: undefined as Lang | undefined,
  installedPacks: {} as Record<
    string,
    { id: string; version: string; installedAt: number }
  >,
};

export type MaskState = typeof DEFAULT_MASK_STATE & {
  language?: Lang | undefined;
};

export const DEFAULT_MASK_AVATAR = "gpt-bot";
export const createEmptyMask = () =>
  ({
    id: nanoid(),
    avatar: DEFAULT_MASK_AVATAR,
    name: DEFAULT_TOPIC,
    context: [],
    syncGlobalConfig: true, // use global config as default
    modelConfig: { ...useAppConfig.getState().modelConfig },
    lang: getLang(),
    builtin: false,
    createdAt: Date.now(),
    plugin: [],
  }) as Mask;

export const useMaskStore = createPersistStore(
  { ...DEFAULT_MASK_STATE },

  (set, get) => ({
    create(mask?: Partial<Mask>) {
      const masks = get().masks;
      const id = nanoid();
      masks[id] = {
        ...createEmptyMask(),
        ...mask,
        id,
        builtin: false,
      };

      set(() => ({ masks }));
      get().markUpdate();

      return masks[id];
    },
    updateMask(id: string, updater: (mask: Mask) => void) {
      const masks = get().masks;
      const mask = masks[id];
      if (!mask) return;
      const updateMask = { ...mask };
      updater(updateMask);
      masks[id] = updateMask;
      set(() => ({ masks }));
      get().markUpdate();
    },
    delete(id: string) {
      const masks = get().masks;
      delete masks[id];
      set(() => ({ masks }));
      get().markUpdate();
    },

    get(id?: string) {
      return get().masks[id ?? 1145141919810];
    },
    getAll() {
      const userMasks = Object.values(get().masks).sort(
        (a, b) => b.createdAt - a.createdAt,
      );
      const config = useAppConfig.getState();
      if (config.hideBuiltinMasks) return userMasks;
      const buildinMasks = BUILTIN_MASKS.map(
        (m) =>
          ({
            ...m,
            modelConfig: {
              ...config.modelConfig,
              ...m.modelConfig,
            },
          }) as Mask,
      );
      return userMasks.concat(buildinMasks);
    },
    search(text: string) {
      const q = text.trim().toLowerCase();
      const userMasks = Object.values(get().masks).sort(
        (a, b) => b.createdAt - a.createdAt,
      );
      const config = useAppConfig.getState();
      const all: Mask[] = config.hideBuiltinMasks
        ? userMasks
        : userMasks.concat(
            BUILTIN_MASKS.map(
              (m) =>
                ({
                  ...m,
                  modelConfig: {
                    ...config.modelConfig,
                    ...m.modelConfig,
                  },
                }) as Mask,
            ),
          );
      if (!q) return all;
      return all.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.description?.toLowerCase().includes(q) ||
          m.tags?.some((t) => t.toLowerCase().includes(q)),
      );
    },
    installPersonas(
      personas: Partial<Mask>[],
      packMeta?: { id: string; version: string },
    ) {
      const masks = { ...get().masks };
      const installedPacks = { ...get().installedPacks };
      let addedCount = 0;

      for (const item of personas) {
        if (!item?.name) continue;
        const existing = Object.values(masks).find(
          (m) =>
            m.name === item.name &&
            (packMeta?.id ? m.sourcePack === packMeta.id : true),
        );
        if (existing) {
          masks[existing.id] = {
            ...existing,
            ...item,
            modelConfig: {
              ...existing.modelConfig,
              ...(item.modelConfig || {}),
            },
            id: existing.id,
            builtin: false,
            sourcePack: packMeta?.id ?? existing.sourcePack,
          };
        } else {
          const id = nanoid();
          masks[id] = {
            ...createEmptyMask(),
            ...item,
            modelConfig: {
              ...useAppConfig.getState().modelConfig,
              ...(item.modelConfig || {}),
            },
            id,
            builtin: false,
            sourcePack: packMeta?.id ?? item.sourcePack,
          };
        }
        addedCount += 1;
      }

      if (packMeta) {
        installedPacks[packMeta.id] = {
          id: packMeta.id,
          version: packMeta.version,
          installedAt: Date.now(),
        };
      }

      set(() => ({ masks, installedPacks }));
      get().markUpdate();
      return addedCount;
    },
    importFromJson(content: string) {
      const installBatch = (
        personas: Partial<Mask>[],
        packMeta?: { id: string; version: string },
      ) => {
        const masks = { ...get().masks };
        const installedPacks = { ...get().installedPacks };
        let count = 0;
        for (const item of personas) {
          if (!item?.name) continue;
          const id = nanoid();
          masks[id] = {
            ...createEmptyMask(),
            ...item,
            modelConfig: {
              ...useAppConfig.getState().modelConfig,
              ...(item.modelConfig || {}),
            },
            id,
            builtin: false,
            sourcePack: packMeta?.id ?? item.sourcePack,
          };
          count += 1;
        }
        if (packMeta) {
          installedPacks[packMeta.id] = {
            id: packMeta.id,
            version: packMeta.version,
            installedAt: Date.now(),
          };
        }
        set(() => ({ masks, installedPacks }));
        get().markUpdate();
        return count;
      };

      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        if (parsed.length > 0 && Array.isArray(parsed[0]?.personas)) {
          let total = 0;
          for (const pack of parsed) {
            total += installBatch(pack.personas, {
              id: pack.id || nanoid(),
              version: pack.version || "1.0.0",
            });
          }
          return total;
        }
        return installBatch(parsed);
      }
      if (parsed && Array.isArray(parsed.personas)) {
        return installBatch(parsed.personas, {
          id: parsed.id || nanoid(),
          version: parsed.version || "1.0.0",
        });
      }
      if (parsed && parsed.name) {
        return installBatch([parsed]);
      }
      return 0;
    },
    exportPersonaPack(
      maskList?: Mask[],
      packName = "NcoDer Custom Persona Pack",
    ) {
      const list = (maskList ?? Object.values(get().masks)).map(
        ({ id: _id, builtin: _builtin, ...rest }) => ({
          ...rest,
          builtin: false,
        }),
      );
      return {
        id: `ncoder-pack-${Date.now()}`,
        name: packName,
        description: `Exported ${list.length} custom personas from NcoDer`,
        author: "NcoDer User",
        version: "1.0.0",
        tags: Array.from(new Set(list.flatMap((m) => m.tags ?? ["custom"]))),
        personas: list,
      };
    },
    setLanguage(language: Lang | undefined) {
      set({
        language,
      });
    },
  }),
  {
    name: StoreKey.Mask,
    version: 3.1,

    migrate(state, version) {
      const newState = JSON.parse(JSON.stringify(state)) as MaskState;

      // migrate mask id to nanoid
      if (version < 3) {
        Object.values(newState.masks).forEach((m) => (m.id = nanoid()));
      }

      if (version < 3.1) {
        const updatedMasks: Record<string, Mask> = {};
        Object.values(newState.masks).forEach((m) => {
          updatedMasks[m.id] = m;
        });
        newState.masks = updatedMasks;
      }

      return newState as any;
    },
  },
);
