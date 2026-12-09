import { useDebouncedCallback } from "use-debounce";
import OpenAPIClientAxios from "openapi-client-axios";
import yaml from "js-yaml";
import { ACCESS_CODE_PREFIX, PLUGINS_REPO_URL } from "../constant";
import { useAccessStore } from "../store";
import { IconButton } from "./button";
import { ErrorBoundary } from "./error";

import styles from "./mask.module.scss";
import pluginStyles from "./plugin.module.scss";

import EditIcon from "../icons/edit.svg";
import AddIcon from "../icons/add.svg";
import CloseIcon from "../icons/close.svg";
import DeleteIcon from "../icons/delete.svg";
import ConfirmIcon from "../icons/confirm.svg";
import ReloadIcon from "../icons/reload.svg";
import GithubIcon from "../icons/github.svg";

import { Plugin, usePluginStore, FunctionToolService } from "../store/plugin";
import {
  PasswordInput,
  List,
  ListItem,
  Modal,
  showConfirm,
  showToast,
} from "./ui-lib";
import Locale from "../locales";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import clsx from "clsx";

export function PluginPage() {
  const navigate = useNavigate();
  const pluginStore = usePluginStore();

  const allPlugins = pluginStore.getAll();
  const [searchPlugins, setSearchPlugins] = useState<Plugin[]>([]);
  const [searchText, setSearchText] = useState("");
  const plugins = searchText.length > 0 ? searchPlugins : allPlugins;

  // refactored already, now it accurate
  const onSearch = (text: string) => {
    setSearchText(text);
    if (text.length > 0) {
      const result = allPlugins.filter(
        (m) => m?.title.toLowerCase().includes(text.toLowerCase()),
      );
      setSearchPlugins(result);
    } else {
      setSearchPlugins(allPlugins);
    }
  };

  const [editingPluginId, setEditingPluginId] = useState<string | undefined>();
  const editingPlugin = pluginStore.get(editingPluginId);
  const editingPluginTool = FunctionToolService.get(editingPlugin?.id);
  const closePluginModal = () => setEditingPluginId(undefined);

  const onChangePlugin = useDebouncedCallback((editingPlugin, e) => {
    const content = e.target.innerText;
    try {
      const api = new OpenAPIClientAxios({
        definition: yaml.load(content) as any,
      });
      api
        .init()
        .then(() => {
          if (content != editingPlugin.content) {
            pluginStore.updatePlugin(editingPlugin.id, (plugin) => {
              plugin.content = content;
              const tool = FunctionToolService.add(plugin, true);
              plugin.title = tool.api.definition.info.title;
              plugin.version = tool.api.definition.info.version;
            });
          }
        })
        .catch((e) => {
          console.error(e);
          showToast(Locale.Plugin.EditModal.Error);
        });
    } catch (e) {
      console.error(e);
      showToast(Locale.Plugin.EditModal.Error);
    }
  }, 100).bind(null, editingPlugin);

  const [loadUrl, setLoadUrl] = useState<string>("");
  const [showBuilder, setShowBuilder] = useState(false);
  const [builderTitle, setBuilderTitle] = useState("My Custom Tool");
  const [builderOpId, setBuilderOpId] = useState("runCustomAction");
  const [builderDesc, setBuilderDesc] = useState(
    "Calls a custom HTTP endpoint and returns JSON.",
  );
  const [builderServer, setBuilderServer] = useState("/api/tools");
  const [builderPath, setBuilderPath] = useState("/math");
  const [builderMethod, setBuilderMethod] = useState<"get" | "post">("post");
  const [builderParamName, setBuilderParamName] = useState("expression");
  const [builderParamDesc, setBuilderParamDesc] = useState(
    "Input value passed to the tool",
  );

  const installNcoDerToolkit = async () => {
    try {
      const accessCode = useAccessStore.getState().accessCode?.trim();
      const res = await fetch("/api/tools/openapi.json", {
        headers: accessCode
          ? { Authorization: `Bearer ${ACCESS_CODE_PREFIX}${accessCode}` }
          : undefined,
      });
      if (res.status === 401) {
        showToast(
          "Access code required: configure CODE on the server and enter it in Settings.",
        );
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const content = await res.text();
      const existing = pluginStore.get("ncoder-toolkit");
      const plugin = existing ?? pluginStore.create({ id: "ncoder-toolkit" });
      pluginStore.updatePlugin(plugin.id, (p) => {
        p.content = content;
        const tool = FunctionToolService.add(p, true);
        p.title = tool.api.definition.info.title || "NcoDer Local Toolkit";
        p.version = tool.api.definition.info.version || "1.0.0";
      });
      showToast("NcoDer Local Toolkit installed & ready");
    } catch {
      showToast("Failed to install NcoDer Local Toolkit");
    }
  };

  const createFromBuilder = () => {
    const cleanPath = builderPath.startsWith("/")
      ? builderPath
      : `/${builderPath}`;
    const opObj: any = {
      operationId: builderOpId.trim() || "customTool",
      summary: builderDesc.trim() || builderTitle.trim(),
      description: builderDesc.trim() || builderTitle.trim(),
      responses: { "200": { description: "Success" } },
    };
    if (builderParamName.trim()) {
      if (builderMethod === "get") {
        opObj.parameters = [
          {
            name: builderParamName.trim(),
            in: "query",
            required: true,
            description: builderParamDesc.trim(),
            schema: { type: "string" },
          },
        ];
      } else {
        opObj.requestBody = {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: [builderParamName.trim()],
                properties: {
                  [builderParamName.trim()]: {
                    type: "string",
                    description: builderParamDesc.trim(),
                  },
                },
              },
            },
          },
        };
      }
    }
    const spec = {
      openapi: "3.0.3",
      info: {
        title: builderTitle.trim() || "Custom Tool",
        version: "1.0.0",
      },
      servers: [{ url: builderServer.trim() || "https://example.com" }],
      paths: {
        [cleanPath]: {
          [builderMethod]: opObj,
        },
      },
    };
    const yamlContent = yaml.dump(spec);
    const created = pluginStore.create({
      title: spec.info.title,
      version: spec.info.version,
      content: yamlContent,
    });
    FunctionToolService.add(created, true);
    setShowBuilder(false);
    showToast(`Created custom tool "${spec.info.title}"`);
  };
  const loadFromUrl = (loadUrl: string) =>
    fetch(loadUrl)
      .catch((e) => {
        const p = new URL(loadUrl);
        const accessCode = useAccessStore.getState().accessCode?.trim();
        return fetch(`/api/proxy/${p.pathname}?${p.search}`, {
          headers: {
            "X-Base-URL": p.origin,
            ...(accessCode
              ? { Authorization: `Bearer ${ACCESS_CODE_PREFIX}${accessCode}` }
              : {}),
          },
        });
      })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((content) => {
        try {
          return JSON.stringify(JSON.parse(content), null, "  ");
        } catch (e) {
          return content;
        }
      })
      .then((content) => {
        pluginStore.updatePlugin(editingPlugin.id, (plugin) => {
          plugin.content = content;
          const tool = FunctionToolService.add(plugin, true);
          plugin.title = tool.api.definition.info.title;
          plugin.version = tool.api.definition.info.version;
        });
      })
      .catch((e) => {
        showToast(Locale.Plugin.EditModal.Error);
      });

  return (
    <ErrorBoundary>
      <div className={styles["mask-page"]}>
        <div className="window-header">
          <div className="window-header-title">
            <div className="window-header-main-title">
              {Locale.Plugin.Page.Title}
            </div>
            <div className="window-header-submai-title">
              {Locale.Plugin.Page.SubTitle(plugins.length)}
            </div>
          </div>

          <div className="window-actions">
            <div className="window-action-button">
              <a
                href={PLUGINS_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                <IconButton icon={<GithubIcon />} bordered />
              </a>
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
          <div className={styles["mask-filter"]}>
            <input
              type="text"
              className={styles["search-bar"]}
              placeholder={Locale.Plugin.Page.Search}
              autoFocus
              onInput={(e) => onSearch(e.currentTarget.value)}
            />

            <IconButton
              className={styles["mask-create"]}
              icon={<AddIcon />}
              text="NcoDer Toolkit"
              bordered
              onClick={installNcoDerToolkit}
            />
            <IconButton
              className={styles["mask-create"]}
              icon={<EditIcon />}
              text="Tool Builder"
              bordered
              onClick={() => setShowBuilder(true)}
            />
            <IconButton
              className={styles["mask-create"]}
              icon={<AddIcon />}
              text={Locale.Plugin.Page.Create}
              bordered
              onClick={() => {
                const createdPlugin = pluginStore.create();
                setEditingPluginId(createdPlugin.id);
              }}
            />
          </div>

          <div>
            {plugins.length == 0 && (
              <div
                style={{
                  display: "flex",
                  margin: "60px auto",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {Locale.Plugin.Page.Find}
                <a
                  href={PLUGINS_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ marginLeft: 16 }}
                >
                  <IconButton icon={<GithubIcon />} bordered />
                </a>
              </div>
            )}
            {plugins.map((m) => (
              <div className={styles["mask-item"]} key={m.id}>
                <div className={styles["mask-header"]}>
                  <div className={styles["mask-icon"]}></div>
                  <div className={styles["mask-title"]}>
                    <div className={styles["mask-name"]}>
                      {m.title}@<small>{m.version}</small>
                    </div>
                    <div className={clsx(styles["mask-info"], "one-line")}>
                      {Locale.Plugin.Item.Info(
                        FunctionToolService.add(m).length,
                      )}
                    </div>
                  </div>
                </div>
                <div className={styles["mask-actions"]}>
                  <IconButton
                    icon={<EditIcon />}
                    text={Locale.Plugin.Item.Edit}
                    onClick={() => setEditingPluginId(m.id)}
                  />
                  {!m.builtin && (
                    <IconButton
                      icon={<DeleteIcon />}
                      text={Locale.Plugin.Item.Delete}
                      onClick={async () => {
                        if (
                          await showConfirm(Locale.Plugin.Item.DeleteConfirm)
                        ) {
                          pluginStore.delete(m.id);
                        }
                      }}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {editingPlugin && (
        <div className="modal-mask">
          <Modal
            title={Locale.Plugin.EditModal.Title(editingPlugin?.builtin)}
            onClose={closePluginModal}
            actions={[
              <IconButton
                icon={<ConfirmIcon />}
                text={Locale.UI.Confirm}
                key="export"
                bordered
                onClick={() => setEditingPluginId("")}
              />,
            ]}
          >
            <List>
              <ListItem title={Locale.Plugin.EditModal.Auth}>
                <select
                  value={editingPlugin?.authType}
                  onChange={(e) => {
                    pluginStore.updatePlugin(editingPlugin.id, (plugin) => {
                      plugin.authType = e.target.value;
                    });
                  }}
                >
                  <option value="">{Locale.Plugin.Auth.None}</option>
                  <option value="bearer">{Locale.Plugin.Auth.Bearer}</option>
                  <option value="basic">{Locale.Plugin.Auth.Basic}</option>
                  <option value="custom">{Locale.Plugin.Auth.Custom}</option>
                </select>
              </ListItem>
              {["bearer", "basic", "custom"].includes(
                editingPlugin.authType as string,
              ) && (
                <ListItem title={Locale.Plugin.Auth.Location}>
                  <select
                    value={editingPlugin?.authLocation}
                    onChange={(e) => {
                      pluginStore.updatePlugin(editingPlugin.id, (plugin) => {
                        plugin.authLocation = e.target.value;
                      });
                    }}
                  >
                    <option value="header">
                      {Locale.Plugin.Auth.LocationHeader}
                    </option>
                    <option value="query">
                      {Locale.Plugin.Auth.LocationQuery}
                    </option>
                    <option value="body">
                      {Locale.Plugin.Auth.LocationBody}
                    </option>
                  </select>
                </ListItem>
              )}
              {editingPlugin.authType == "custom" && (
                <ListItem title={Locale.Plugin.Auth.CustomHeader}>
                  <input
                    type="text"
                    value={editingPlugin?.authHeader}
                    onChange={(e) => {
                      pluginStore.updatePlugin(editingPlugin.id, (plugin) => {
                        plugin.authHeader = e.target.value;
                      });
                    }}
                  ></input>
                </ListItem>
              )}
              {["bearer", "basic", "custom"].includes(
                editingPlugin.authType as string,
              ) && (
                <ListItem title={Locale.Plugin.Auth.Token}>
                  <PasswordInput
                    type="text"
                    value={editingPlugin?.authToken}
                    onChange={(e) => {
                      pluginStore.updatePlugin(editingPlugin.id, (plugin) => {
                        plugin.authToken = e.currentTarget.value;
                      });
                    }}
                  ></PasswordInput>
                </ListItem>
              )}
            </List>
            <List>
              <ListItem title={Locale.Plugin.EditModal.Content}>
                <div className={pluginStyles["plugin-schema"]}>
                  <input
                    type="text"
                    style={{ minWidth: 200 }}
                    onInput={(e) => setLoadUrl(e.currentTarget.value)}
                  ></input>
                  <IconButton
                    icon={<ReloadIcon />}
                    text={Locale.Plugin.EditModal.Load}
                    bordered
                    onClick={() => loadFromUrl(loadUrl)}
                  />
                </div>
              </ListItem>
              <ListItem
                subTitle={
                  <div
                    className={clsx(
                      "markdown-body",
                      pluginStyles["plugin-content"],
                    )}
                    dir="auto"
                  >
                    <pre>
                      <code
                        contentEditable={true}
                        dangerouslySetInnerHTML={{
                          __html: editingPlugin.content,
                        }}
                        onBlur={onChangePlugin}
                      ></code>
                    </pre>
                  </div>
                }
              ></ListItem>
              {editingPluginTool?.tools.map((tool, index) => (
                <ListItem
                  key={index}
                  title={tool?.function?.name}
                  subTitle={tool?.function?.description}
                />
              ))}
            </List>
          </Modal>
        </div>
      )}

      {showBuilder && (
        <div className="modal-mask">
          <Modal
            title="Custom Tool Builder (OpenAPI 3.0)"
            onClose={() => setShowBuilder(false)}
            actions={[
              <IconButton
                icon={<CloseIcon />}
                text={Locale.UI.Cancel}
                key="cancel"
                bordered
                onClick={() => setShowBuilder(false)}
              />,
              <IconButton
                icon={<ConfirmIcon />}
                text="Create Tool"
                type="primary"
                key="create"
                onClick={createFromBuilder}
              />,
            ]}
          >
            <List>
              <ListItem title="Tool Title">
                <input
                  type="text"
                  value={builderTitle}
                  onChange={(e) => setBuilderTitle(e.currentTarget.value)}
                />
              </ListItem>
              <ListItem title="Function Name (operationId)">
                <input
                  type="text"
                  value={builderOpId}
                  onChange={(e) => setBuilderOpId(e.currentTarget.value)}
                />
              </ListItem>
              <ListItem title="Description">
                <input
                  type="text"
                  value={builderDesc}
                  onChange={(e) => setBuilderDesc(e.currentTarget.value)}
                />
              </ListItem>
              <ListItem title="Method">
                <select
                  value={builderMethod}
                  onChange={(e) =>
                    setBuilderMethod(e.currentTarget.value as "get" | "post")
                  }
                >
                  <option value="post">POST (JSON body)</option>
                  <option value="get">GET (query param)</option>
                </select>
              </ListItem>
              <ListItem title="Base URL / Local Route">
                <input
                  type="text"
                  value={builderServer}
                  onChange={(e) => setBuilderServer(e.currentTarget.value)}
                />
              </ListItem>
              <ListItem title="Endpoint Path">
                <input
                  type="text"
                  value={builderPath}
                  onChange={(e) => setBuilderPath(e.currentTarget.value)}
                />
              </ListItem>
              <ListItem title="Input Parameter Name">
                <input
                  type="text"
                  value={builderParamName}
                  onChange={(e) => setBuilderParamName(e.currentTarget.value)}
                />
              </ListItem>
              <ListItem title="Parameter Description">
                <input
                  type="text"
                  value={builderParamDesc}
                  onChange={(e) => setBuilderParamDesc(e.currentTarget.value)}
                />
              </ListItem>
            </List>
          </Modal>
        </div>
      )}
    </ErrorBoundary>
  );
}
