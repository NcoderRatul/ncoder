import { IconButton } from "./button";
import { ErrorBoundary } from "./error";

import styles from "./mask.module.scss";

import DownloadIcon from "../icons/download.svg";
import UploadIcon from "../icons/upload.svg";
import EditIcon from "../icons/edit.svg";
import AddIcon from "../icons/add.svg";
import CloseIcon from "../icons/close.svg";
import DeleteIcon from "../icons/delete.svg";
import EyeIcon from "../icons/eye.svg";
import CopyIcon from "../icons/copy.svg";
import DragIcon from "../icons/drag.svg";

import { DEFAULT_MASK_AVATAR, Mask, useMaskStore } from "../store/mask";
import {
  ChatMessage,
  createMessage,
  ModelConfig,
  ModelType,
  useAccessStore,
  useAppConfig,
  useChatStore,
} from "../store";
import { MultimodalContent, ROLES } from "../client/api";
import {
  Input,
  List,
  ListItem,
  Modal,
  Popover,
  Select,
  showConfirm,
  showToast,
} from "./ui-lib";
import { Avatar, AvatarPicker } from "./emoji";
import Locale, { AllLangs, ALL_LANG_OPTIONS, Lang } from "../locales";
import { useNavigate } from "react-router-dom";

import chatStyle from "./chat.module.scss";
import { useEffect, useMemo, useState } from "react";
import {
  copyToClipboard,
  downloadAs,
  getMessageImages,
  readFromFile,
} from "../utils";
import { Updater } from "../typing";
import { ModelConfigList } from "./model-config";
import { ACCESS_CODE_PREFIX, FileName, Path } from "../constant";
import { BUILTIN_MASK_STORE } from "../masks";
import { CURATED_PERSONA_PACKS, PersonaPack } from "../masks/marketplace";
import { sanitizePersonaPayload } from "../lib/persona-sanitizer";
import {
  DragDropContext,
  Droppable,
  Draggable,
  OnDragEndResponder,
} from "@hello-pangea/dnd";
import { getMessageTextContent } from "../utils";
import clsx from "clsx";

// drag and drop helper function
function reorder<T>(list: T[], startIndex: number, endIndex: number): T[] {
  const result = [...list];
  const [removed] = result.splice(startIndex, 1);
  result.splice(endIndex, 0, removed);
  return result;
}

export function MaskAvatar(props: { avatar: string; model?: ModelType }) {
  return props.avatar !== DEFAULT_MASK_AVATAR ? (
    <Avatar avatar={props.avatar} />
  ) : (
    <Avatar model={props.model} />
  );
}

export function MaskConfig(props: {
  mask: Mask;
  updateMask: Updater<Mask>;
  extraListItems?: JSX.Element;
  readonly?: boolean;
  shouldSyncFromGlobal?: boolean;
}) {
  const [showPicker, setShowPicker] = useState(false);

  const updateConfig = (updater: (config: ModelConfig) => void) => {
    if (props.readonly) return;

    const config = { ...props.mask.modelConfig };
    updater(config);
    props.updateMask((mask) => {
      mask.modelConfig = config;
      // if user changed current session mask, it will disable auto sync
      mask.syncGlobalConfig = false;
    });
  };

  const copyMaskLink = () => {
    const maskLink = `${location.protocol}//${location.host}/#${Path.NewChat}?mask=${props.mask.id}`;
    copyToClipboard(maskLink);
  };

  const globalConfig = useAppConfig();

  return (
    <>
      <ContextPrompts
        context={props.mask.context}
        updateContext={(updater) => {
          const context = props.mask.context.slice();
          updater(context);
          props.updateMask((mask) => (mask.context = context));
        }}
      />

      <List>
        <ListItem title={Locale.Mask.Config.Avatar}>
          <Popover
            content={
              <AvatarPicker
                onEmojiClick={(emoji) => {
                  props.updateMask((mask) => (mask.avatar = emoji));
                  setShowPicker(false);
                }}
              ></AvatarPicker>
            }
            open={showPicker}
            onClose={() => setShowPicker(false)}
          >
            <div
              tabIndex={0}
              aria-label={Locale.Mask.Config.Avatar}
              onClick={() => setShowPicker(true)}
              style={{ cursor: "pointer" }}
            >
              <MaskAvatar
                avatar={props.mask.avatar}
                model={props.mask.modelConfig.model}
              />
            </div>
          </Popover>
        </ListItem>
        <ListItem title={Locale.Mask.Config.Name}>
          <input
            aria-label={Locale.Mask.Config.Name}
            type="text"
            value={props.mask.name}
            onInput={(e) =>
              props.updateMask((mask) => {
                mask.name = e.currentTarget.value;
              })
            }
          ></input>
        </ListItem>
        <ListItem
          title={Locale.Mask.Config.HideContext.Title}
          subTitle={Locale.Mask.Config.HideContext.SubTitle}
        >
          <input
            aria-label={Locale.Mask.Config.HideContext.Title}
            type="checkbox"
            checked={props.mask.hideContext}
            onChange={(e) => {
              props.updateMask((mask) => {
                mask.hideContext = e.currentTarget.checked;
              });
            }}
          ></input>
        </ListItem>

        {globalConfig.enableArtifacts && (
          <ListItem
            title={Locale.Mask.Config.Artifacts.Title}
            subTitle={Locale.Mask.Config.Artifacts.SubTitle}
          >
            <input
              aria-label={Locale.Mask.Config.Artifacts.Title}
              type="checkbox"
              checked={props.mask.enableArtifacts !== false}
              onChange={(e) => {
                props.updateMask((mask) => {
                  mask.enableArtifacts = e.currentTarget.checked;
                });
              }}
            ></input>
          </ListItem>
        )}
        {globalConfig.enableCodeFold && (
          <ListItem
            title={Locale.Mask.Config.CodeFold.Title}
            subTitle={Locale.Mask.Config.CodeFold.SubTitle}
          >
            <input
              aria-label={Locale.Mask.Config.CodeFold.Title}
              type="checkbox"
              checked={props.mask.enableCodeFold !== false}
              onChange={(e) => {
                props.updateMask((mask) => {
                  mask.enableCodeFold = e.currentTarget.checked;
                });
              }}
            ></input>
          </ListItem>
        )}

        {!props.shouldSyncFromGlobal ? (
          <ListItem
            title={Locale.Mask.Config.Share.Title}
            subTitle={Locale.Mask.Config.Share.SubTitle}
          >
            <IconButton
              aria={Locale.Mask.Config.Share.Title}
              icon={<CopyIcon />}
              text={Locale.Mask.Config.Share.Action}
              onClick={copyMaskLink}
            />
          </ListItem>
        ) : null}

        {props.shouldSyncFromGlobal ? (
          <ListItem
            title={Locale.Mask.Config.Sync.Title}
            subTitle={Locale.Mask.Config.Sync.SubTitle}
          >
            <input
              aria-label={Locale.Mask.Config.Sync.Title}
              type="checkbox"
              checked={props.mask.syncGlobalConfig}
              onChange={async (e) => {
                const checked = e.currentTarget.checked;
                if (
                  checked &&
                  (await showConfirm(Locale.Mask.Config.Sync.Confirm))
                ) {
                  props.updateMask((mask) => {
                    mask.syncGlobalConfig = checked;
                    mask.modelConfig = { ...globalConfig.modelConfig };
                  });
                } else if (!checked) {
                  props.updateMask((mask) => {
                    mask.syncGlobalConfig = checked;
                  });
                }
              }}
            ></input>
          </ListItem>
        ) : null}
      </List>

      <List>
        <ModelConfigList
          modelConfig={{ ...props.mask.modelConfig }}
          updateConfig={updateConfig}
        />
        {props.extraListItems}
      </List>
    </>
  );
}

function ContextPromptItem(props: {
  index: number;
  prompt: ChatMessage;
  update: (prompt: ChatMessage) => void;
  remove: () => void;
}) {
  const [focusingInput, setFocusingInput] = useState(false);

  return (
    <div className={chatStyle["context-prompt-row"]}>
      {!focusingInput && (
        <>
          <div className={chatStyle["context-drag"]}>
            <DragIcon />
          </div>
          <Select
            value={props.prompt.role}
            className={chatStyle["context-role"]}
            onChange={(e) =>
              props.update({
                ...props.prompt,
                role: e.target.value as any,
              })
            }
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </>
      )}
      <Input
        value={getMessageTextContent(props.prompt)}
        type="text"
        className={chatStyle["context-content"]}
        rows={focusingInput ? 5 : 1}
        onFocus={() => setFocusingInput(true)}
        onBlur={() => {
          setFocusingInput(false);
          // If the selection is not removed when the user loses focus, some
          // extensions like "Translate" will always display a floating bar
          window?.getSelection()?.removeAllRanges();
        }}
        onInput={(e) =>
          props.update({
            ...props.prompt,
            content: e.currentTarget.value as any,
          })
        }
      />
      {!focusingInput && (
        <IconButton
          icon={<DeleteIcon />}
          className={chatStyle["context-delete-button"]}
          onClick={() => props.remove()}
          bordered
        />
      )}
    </div>
  );
}

export function ContextPrompts(props: {
  context: ChatMessage[];
  updateContext: (updater: (context: ChatMessage[]) => void) => void;
}) {
  const context = props.context;

  const addContextPrompt = (prompt: ChatMessage, i: number) => {
    props.updateContext((context) => context.splice(i, 0, prompt));
  };

  const removeContextPrompt = (i: number) => {
    props.updateContext((context) => context.splice(i, 1));
  };

  const updateContextPrompt = (i: number, prompt: ChatMessage) => {
    props.updateContext((context) => {
      const images = getMessageImages(context[i]);
      context[i] = prompt;
      if (images.length > 0) {
        const text = getMessageTextContent(context[i]);
        const newContext: MultimodalContent[] = [{ type: "text", text }];
        for (const img of images) {
          newContext.push({ type: "image_url", image_url: { url: img } });
        }
        context[i].content = newContext;
      }
    });
  };

  const onDragEnd: OnDragEndResponder = (result) => {
    if (!result.destination) {
      return;
    }
    const newContext = reorder(
      context,
      result.source.index,
      result.destination.index,
    );
    props.updateContext((context) => {
      context.splice(0, context.length, ...newContext);
    });
  };

  return (
    <>
      <div className={chatStyle["context-prompt"]} style={{ marginBottom: 20 }}>
        <DragDropContext onDragEnd={onDragEnd}>
          <Droppable droppableId="context-prompt-list">
            {(provided) => (
              <div ref={provided.innerRef} {...provided.droppableProps}>
                {context.map((c, i) => (
                  <Draggable
                    draggableId={c.id || i.toString()}
                    index={i}
                    key={c.id}
                  >
                    {(provided) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.draggableProps}
                        {...provided.dragHandleProps}
                      >
                        <ContextPromptItem
                          index={i}
                          prompt={c}
                          update={(prompt) => updateContextPrompt(i, prompt)}
                          remove={() => removeContextPrompt(i)}
                        />
                        <div
                          className={chatStyle["context-prompt-insert"]}
                          onClick={() => {
                            addContextPrompt(
                              createMessage({
                                role: "user",
                                content: "",
                                date: new Date().toLocaleString(),
                              }),
                              i + 1,
                            );
                          }}
                        >
                          <AddIcon />
                        </div>
                      </div>
                    )}
                  </Draggable>
                ))}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>

        {props.context.length === 0 && (
          <div className={chatStyle["context-prompt-row"]}>
            <IconButton
              icon={<AddIcon />}
              text={Locale.Context.Add}
              bordered
              className={chatStyle["context-prompt-button"]}
              onClick={() =>
                addContextPrompt(
                  createMessage({
                    role: "user",
                    content: "",
                    date: "",
                  }),
                  props.context.length,
                )
              }
            />
          </div>
        )}
      </div>
    </>
  );
}

export function MaskPage() {
  const navigate = useNavigate();

  const maskStore = useMaskStore();
  const chatStore = useChatStore();

  const filterLang = maskStore.language;

  const allMasks = maskStore
    .getAll()
    .filter((m) => !filterLang || m.lang === filterLang);

  const [searchText, setSearchText] = useState("");
  const [activeTab, setActiveTab] = useState<"installed" | "marketplace">(
    "installed",
  );
  const [marketPacks, setMarketPacks] = useState<PersonaPack[]>(
    CURATED_PERSONA_PACKS,
  );
  const [selectedTag, setSelectedTag] = useState<string>("all");
  const [remotePackUrl, setRemotePackUrl] = useState("");
  const [loadingRemotePack, setLoadingRemotePack] = useState(false);
  const [pendingImportReview, setPendingImportReview] = useState<{
    sourceLabel: string;
    packs: PersonaPack[];
    warnings: string[];
    addToMarketplace?: boolean;
  } | null>(null);

  useEffect(() => {
    const accessCode = useAccessStore.getState().accessCode?.trim();
    if (!accessCode) return;
    fetch("/api/personas", {
      headers: { Authorization: `Bearer ${ACCESS_CODE_PREFIX}${accessCode}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.packs) && data.packs.length > 0) {
          setMarketPacks(data.packs);
        }
      })
      .catch(() => {
        // Keep bundled CURATED_PERSONA_PACKS on network/auth error
      });
  }, []);

  const masks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return allMasks;
    return allMasks.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.description?.toLowerCase().includes(q) ||
        m.tags?.some((t) => t.toLowerCase().includes(q)),
    );
  }, [allMasks, searchText]);

  const onSearch = (text: string) => {
    setSearchText(text);
  };

  const allMarketTags = useMemo(() => {
    const set = new Set<string>();
    marketPacks.forEach((p) => p.tags.forEach((t) => set.add(t)));
    return ["all", ...Array.from(set)];
  }, [marketPacks]);

  const filteredPacks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return marketPacks.filter((pack) => {
      const tagMatch = selectedTag === "all" || pack.tags.includes(selectedTag);
      const queryMatch =
        !q ||
        pack.name.toLowerCase().includes(q) ||
        pack.description.toLowerCase().includes(q) ||
        pack.tags.some((t) => t.toLowerCase().includes(q)) ||
        pack.personas.some((p) => p.name.toLowerCase().includes(q));
      return tagMatch && queryMatch;
    });
  }, [marketPacks, selectedTag, searchText]);

  const loadRemotePack = async () => {
    const url = remotePackUrl.trim();
    if (!url) {
      showToast("Enter a remote persona JSON URL");
      return;
    }
    setLoadingRemotePack(true);
    try {
      const accessCode = useAccessStore.getState().accessCode?.trim();
      const res = await fetch(`/api/personas?url=${encodeURIComponent(url)}`, {
        headers: accessCode
          ? { Authorization: `Bearer ${ACCESS_CODE_PREFIX}${accessCode}` }
          : undefined,
      });
      const data = await res.json();
      if (res.status === 401) {
        throw new Error(
          "Access code required: configure CODE on server and enter it in Settings.",
        );
      }
      if (!res.ok || !Array.isArray(data?.packs)) {
        throw new Error(data?.error || "Failed to load remote pack");
      }
      setPendingImportReview({
        sourceLabel: url,
        packs: data.packs,
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
        addToMarketplace: true,
      });
      setRemotePackUrl("");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Failed to load remote pack",
      );
    } finally {
      setLoadingRemotePack(false);
    }
  };

  const [editingMaskId, setEditingMaskId] = useState<string | undefined>();
  const editingMask =
    maskStore.get(editingMaskId) ?? BUILTIN_MASK_STORE.get(editingMaskId);
  const closeMaskModal = () => setEditingMaskId(undefined);

  const downloadAll = () => {
    const pack = maskStore.exportPersonaPack(masks.filter((v) => !v.builtin));
    downloadAs(JSON.stringify(pack, null, 2), FileName.Masks);
    showToast(`Exported ${pack.personas.length} custom persona(s)`);
  };

  const importFromFile = () => {
    readFromFile().then((content) => {
      try {
        const parsed = JSON.parse(content);
        const { packs, warnings } = sanitizePersonaPayload(parsed);
        if (packs.length === 0) {
          showToast("No valid personas found in file");
          return;
        }
        setPendingImportReview({
          sourceLabel: "Imported JSON file",
          packs: packs as unknown as PersonaPack[],
          warnings,
        });
      } catch {
        showToast("Invalid persona JSON file");
      }
    });
  };

  return (
    <ErrorBoundary>
      <div className={styles["mask-page"]}>
        <div className="window-header">
          <div className="window-header-title">
            <div className="window-header-main-title">
              {Locale.Mask.Page.Title}
            </div>
            <div className="window-header-submai-title">
              {Locale.Mask.Page.SubTitle(allMasks.length)}
            </div>
          </div>

          <div className="window-actions">
            <div className="window-action-button">
              <IconButton
                icon={<DownloadIcon />}
                bordered
                onClick={downloadAll}
                text={Locale.UI.Export}
              />
            </div>
            <div className="window-action-button">
              <IconButton
                icon={<UploadIcon />}
                text={Locale.UI.Import}
                bordered
                onClick={() => importFromFile()}
              />
            </div>
            <div className="window-action-button">
              <IconButton
                icon={<CloseIcon />}
                bordered
                onClick={() => navigate(-1)}
              />
            </div>
          </div>
        </div>

        <div className={styles["mask-page-body"]}>
          <div className={styles["marketplace-tabs"]}>
            <button
              type="button"
              className={clsx(styles["marketplace-tab"], {
                [styles.active]: activeTab === "installed",
              })}
              onClick={() => setActiveTab("installed")}
            >
              Installed Personas ({allMasks.length})
            </button>
            <button
              type="button"
              className={clsx(styles["marketplace-tab"], {
                [styles.active]: activeTab === "marketplace",
              })}
              onClick={() => setActiveTab("marketplace")}
            >
              Persona Marketplace ({marketPacks.length} Packs)
            </button>
          </div>

          <div className={styles["mask-filter"]}>
            <input
              type="text"
              className={styles["search-bar"]}
              placeholder={
                activeTab === "marketplace"
                  ? "Search marketplace packs, tags, or personas..."
                  : Locale.Mask.Page.Search
              }
              value={searchText}
              autoFocus
              onInput={(e) => onSearch(e.currentTarget.value)}
            />
            {activeTab === "installed" && (
              <Select
                className={styles["mask-filter-lang"]}
                value={filterLang ?? Locale.Settings.Lang.All}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  if (value === Locale.Settings.Lang.All) {
                    maskStore.setLanguage(undefined);
                  } else {
                    maskStore.setLanguage(value as Lang);
                  }
                }}
              >
                <option key="all" value={Locale.Settings.Lang.All}>
                  {Locale.Settings.Lang.All}
                </option>
                {AllLangs.map((lang) => (
                  <option value={lang} key={lang}>
                    {ALL_LANG_OPTIONS[lang]}
                  </option>
                ))}
              </Select>
            )}

            <IconButton
              className={styles["mask-create"]}
              icon={<AddIcon />}
              text={Locale.Mask.Page.Create}
              bordered
              onClick={() => {
                const createdMask = maskStore.create();
                setEditingMaskId(createdMask.id);
              }}
            />
          </div>

          {activeTab === "marketplace" ? (
            <>
              <div className={styles["marketplace-remote-bar"]}>
                <input
                  type="text"
                  placeholder="Install remote persona JSON pack URL (https://...)"
                  value={remotePackUrl}
                  onChange={(e) => setRemotePackUrl(e.currentTarget.value)}
                />
                <IconButton
                  icon={<UploadIcon />}
                  text={loadingRemotePack ? "Loading..." : "Fetch Pack"}
                  bordered
                  disabled={loadingRemotePack}
                  onClick={loadRemotePack}
                />
              </div>

              <div className={styles["marketplace-tags"]}>
                {allMarketTags.map((tag) => (
                  <button
                    type="button"
                    key={tag}
                    className={clsx(styles["marketplace-tag"], {
                      [styles.active]: selectedTag === tag,
                    })}
                    onClick={() => setSelectedTag(tag)}
                  >
                    #{tag}
                  </button>
                ))}
              </div>

              <div className={styles["pack-grid"]}>
                {filteredPacks.map((pack) => {
                  const isInstalled = !!maskStore.installedPacks[pack.id];
                  return (
                    <div className={styles["pack-card"]} key={pack.id}>
                      <div className={styles["pack-header"]}>
                        <div>
                          <div className={styles["pack-title"]}>
                            {pack.name} <small>v{pack.version}</small>
                          </div>
                          <div className={styles["pack-meta"]}>
                            by {pack.author} • {pack.personas.length} personas •{" "}
                            {pack.tags.map((t) => `#${t}`).join(" ")}
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                          <IconButton
                            icon={<DownloadIcon />}
                            text="Export JSON"
                            bordered
                            onClick={() =>
                              downloadAs(
                                JSON.stringify(pack, null, 2),
                                `${pack.id}.json`,
                              )
                            }
                          />
                          <IconButton
                            icon={<AddIcon />}
                            type={isInstalled ? undefined : "primary"}
                            text={isInstalled ? "Update Pack" : "Install Pack"}
                            bordered
                            onClick={() => {
                              const count = maskStore.installPersonas(
                                pack.personas as any,
                                { id: pack.id, version: pack.version },
                              );
                              showToast(
                                `Installed ${count} persona(s) from ${pack.name}`,
                              );
                            }}
                          />
                        </div>
                      </div>
                      <div className={styles["pack-desc"]}>
                        {pack.description}
                      </div>
                      <div className={styles["pack-personas"]}>
                        {pack.personas.map((p, idx) => (
                          <div
                            className={styles["pack-persona-item"]}
                            key={`${pack.id}-${idx}`}
                          >
                            <div>
                              <div className={styles["pack-persona-top"]}>
                                <MaskAvatar
                                  avatar={p.avatar}
                                  model={p.modelConfig?.model as any}
                                />
                                <strong>{p.name}</strong>
                              </div>
                              {p.description && (
                                <div className={styles["pack-persona-desc"]}>
                                  {p.description}
                                </div>
                              )}
                            </div>
                            <div className={styles["pack-persona-actions"]}>
                              <IconButton
                                icon={<AddIcon />}
                                text="Install"
                                onClick={() => {
                                  maskStore.installPersonas([p as any], {
                                    id: pack.id,
                                    version: pack.version,
                                  });
                                  showToast(`Installed "${p.name}"`);
                                }}
                              />
                              <IconButton
                                icon={<AddIcon />}
                                text="Chat"
                                type="primary"
                                onClick={() => {
                                  const created = maskStore.create({
                                    ...(p as any),
                                    sourcePack: pack.id,
                                  });
                                  chatStore.newSession(created);
                                  navigate(Path.Chat);
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div>
              {masks.map((m) => (
                <div className={styles["mask-item"]} key={m.id}>
                  <div className={styles["mask-header"]}>
                    <div className={styles["mask-icon"]}>
                      <MaskAvatar
                        avatar={m.avatar}
                        model={m.modelConfig.model}
                      />
                    </div>
                    <div className={styles["mask-title"]}>
                      <div className={styles["mask-name"]}>{m.name}</div>
                      <div className={clsx(styles["mask-info"], "one-line")}>
                        {`${Locale.Mask.Item.Info(m.context.length)} / ${
                          ALL_LANG_OPTIONS[m.lang]
                        } / ${m.modelConfig.model}`}
                        {m.tags?.length
                          ? ` • ${m.tags.map((t) => `#${t}`).join(" ")}`
                          : ""}
                      </div>
                    </div>
                  </div>
                  <div className={styles["mask-actions"]}>
                    <IconButton
                      icon={<AddIcon />}
                      text={Locale.Mask.Item.Chat}
                      onClick={() => {
                        chatStore.newSession(m);
                        navigate(Path.Chat);
                      }}
                    />
                    {m.builtin ? (
                      <IconButton
                        icon={<EyeIcon />}
                        text={Locale.Mask.Item.View}
                        onClick={() => setEditingMaskId(m.id)}
                      />
                    ) : (
                      <IconButton
                        icon={<EditIcon />}
                        text={Locale.Mask.Item.Edit}
                        onClick={() => setEditingMaskId(m.id)}
                      />
                    )}
                    {!m.builtin && (
                      <IconButton
                        icon={<DeleteIcon />}
                        text={Locale.Mask.Item.Delete}
                        onClick={async () => {
                          if (
                            await showConfirm(Locale.Mask.Item.DeleteConfirm)
                          ) {
                            maskStore.delete(m.id);
                          }
                        }}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {pendingImportReview && (
        <div className="modal-mask">
          <Modal
            title="Review Imported Persona Instructions"
            onClose={() => setPendingImportReview(null)}
            actions={[
              <IconButton
                key="cancel"
                icon={<CloseIcon />}
                text={Locale.UI.Cancel}
                bordered
                onClick={() => setPendingImportReview(null)}
              />,
              <IconButton
                key="approve"
                icon={<AddIcon />}
                type="primary"
                text="Approve & Install"
                onClick={() => {
                  let count = 0;
                  for (const pack of pendingImportReview.packs) {
                    count += maskStore.installPersonas(pack.personas as any, {
                      id: pack.id,
                      version: pack.version,
                    });
                  }
                  if (pendingImportReview.addToMarketplace) {
                    setMarketPacks((prev) => {
                      const existingIds = new Set(
                        pendingImportReview.packs.map((p) => p.id),
                      );
                      return [
                        ...pendingImportReview.packs,
                        ...prev.filter((p) => !existingIds.has(p.id)),
                      ];
                    });
                  }
                  setPendingImportReview(null);
                  showToast(`Installed ${count} sanitized persona(s)`);
                }}
              />,
            ]}
          >
            <div style={{ fontSize: 12, marginBottom: 10, opacity: 0.8 }}>
              Source: <strong>{pendingImportReview.sourceLabel}</strong>. All
              imported personas have <code>hideContext</code> disabled and
              auto-attached plugins stripped. Review their system instructions
              below before installing:
            </div>
            {pendingImportReview.warnings.length > 0 && (
              <div
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  marginBottom: 12,
                  border: "1px solid #eab308",
                  background: "rgba(234, 179, 8, 0.12)",
                  fontSize: 12,
                }}
              >
                <strong>Security Notices:</strong>
                <ul style={{ margin: "6px 0 0 16px", padding: 0 }}>
                  {pendingImportReview.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {pendingImportReview.packs.flatMap((pack) =>
                pack.personas.map((p, idx) => (
                  <div
                    key={`${pack.id}-${idx}`}
                    style={{
                      border: "var(--border-in-light)",
                      borderRadius: 8,
                      padding: 10,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>
                      {p.name}{" "}
                      <span style={{ opacity: 0.6 }}>
                        ({p.context?.length ?? 0} prompt(s))
                      </span>
                    </div>
                    {p.context?.map((msg, mIdx) => (
                      <pre
                        key={mIdx}
                        style={{
                          whiteSpace: "pre-wrap",
                          margin: "4px 0",
                          padding: 6,
                          borderRadius: 6,
                          background: "var(--second)",
                          fontFamily: "inherit",
                        }}
                      >
                        <strong>[{msg.role}]</strong>{" "}
                        {getMessageTextContent(msg)}
                      </pre>
                    ))}
                  </div>
                )),
              )}
            </div>
          </Modal>
        </div>
      )}

      {editingMask && (
        <div className="modal-mask">
          <Modal
            title={Locale.Mask.EditModal.Title(editingMask?.builtin)}
            onClose={closeMaskModal}
            actions={[
              <IconButton
                icon={<DownloadIcon />}
                text={Locale.Mask.EditModal.Download}
                key="export"
                bordered
                onClick={() =>
                  downloadAs(
                    JSON.stringify(editingMask),
                    `${editingMask.name}.json`,
                  )
                }
              />,
              <IconButton
                key="copy"
                icon={<CopyIcon />}
                bordered
                text={Locale.Mask.EditModal.Clone}
                onClick={() => {
                  navigate(Path.Masks);
                  maskStore.create(editingMask);
                  setEditingMaskId(undefined);
                }}
              />,
            ]}
          >
            <MaskConfig
              mask={editingMask}
              updateMask={(updater) =>
                maskStore.updateMask(editingMaskId!, updater)
              }
              readonly={editingMask.builtin}
            />
          </Modal>
        </div>
      )}
    </ErrorBoundary>
  );
}
