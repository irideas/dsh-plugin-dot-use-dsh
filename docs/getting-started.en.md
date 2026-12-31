# Connect a DSH workspace to ChatGPT Dots or Codex

[中文](getting-started.md) · English

[Project site](https://dot-use-dsh.irideas.pro/en/) · [Installation and operations](operation.en.md)

Start with one empty **Training** workspace. Check access with a query before asking DeepSeek Harness (DSH) to run a model. For updates while away, compare [client notification support](openai/clients.en.md).

| Starting point | Next step |
|---|---|
| A local machine and source code | [Install DSH Web](#install) |
| Dot connections appears in DSH Web | [Create a connection](#dsh) |
| A connected tunnel | [Install the ChatGPT plugin and verify access](openai/configure-chatgpt.en.md) |
| No OpenAI tunnel | [Try a local synthetic model](tunnel.en.md#local) |

<a id="install"></a>

## 1. Install and start DSH Web

Use Linux or macOS on x64 or arm64 with Git, Node.js ≥ 24.22.0, npm and a package registry. Your OpenAI Platform organization must allow tunnel creation and your ChatGPT workspace must allow custom MCP plugins. The DSH host needs outbound OpenAI access. No public inbound port is required.

### Existing DSH Web

Follow [operations](operation.en.md) to check versions, stop the host and back up its profile. Using the instance account and environment, run `dsh plugin --profile web add dot-use-dsh@0.8.0`. Alternatively, download `dot-use-dsh-0.8.0.tgz` and `SHA256SUMS` from [GitHub Release v0.8.0](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0), check the digest and register the archive. Start Web and verify the plugin under **Plugins → Installed**. The interface follows DSH's Chinese or English language setting.

### Build a local demo from source

Run this in Bash as a regular user. The demo keeps source, archive, data and exercises separate. If the target directory already exists, inspect it before proceeding. The lockfile supplies DSH `0.2.2-rc.5` and pnpm locally.

```bash
(
  set -eu
  umask 077
  DEMO="$HOME/dot-dsh-demo"
  mkdir "$DEMO"
  cd "$DEMO"
  git clone --branch v0.8.0 https://github.com/irideas/dsh-plugin-dot-use-dsh.git source
  cd source
  node -e "if (require('./package.json').version !== '0.8.0') throw Error('Use the guide for this source version')"
  npm ci --include=dev --ignore-scripts
  npm run check
  npm pack --pack-destination "$DEMO"
  export PATH="$DEMO/source/node_modules/.bin:$PATH"
  export DSH_HOME="$DEMO/dsh-home"
  mkdir "$DSH_HOME" "$DEMO/Training"
  cd "$DEMO/Training"
  test "$(dsh --version)" = "0.2.2-rc.5"
  pnpm --version
  dsh plugin --profile web add "$DEMO/dot-use-dsh-0.8.0.tgz"
)
```

`npm pack` builds and checks the archive. After success, run the following block to start or restart Web. Keep the source dependencies for the runtime and retain the archive in case the profile references it.

```bash
(
  set -eu
  DEMO="$HOME/dot-dsh-demo"
  export PATH="$DEMO/source/node_modules/.bin:$PATH"
  export DSH_HOME="$DEMO/dsh-home"
  cd "$DEMO/Training"
  unset DOT_USE_DSH_CONFIG DOT_USE_DSH_TUNNEL_ID
  "$DEMO/source/node_modules/.bin/dsh" --profile web --host 127.0.0.1 --port 0 --no-open
)
```

Open the terminal's sign-in link locally. **It contains a token. Never share or capture it.** Keep the process running until you press Ctrl+C. Verify the path for Training in the sidebar and add the directory if missing. Open **Dot connections** from the sidebar, More or the plugin settings.

Listing workspaces needs no DSH model call. Before delegating, configure an approved provider under **Settings → Models** and try a native chat in Training. Model and tunnel permissions are separate.

<a id="dsh"></a>

## 2. Create a connection

Check network access from the DSH host. If needed, set a loopback HTTP proxy under Advanced or use the deployment default. After saving, open Settings to check the tunnel and notification routes separately. [Precedence and checks](tunnel.en.md#proxy)

[Create a tunnel and link your ChatGPT workspace](openai/create-tunnel.en.md), then [prepare the runtime key](openai/create-runtime-key.en.md). In DSH Web, open **Dot connections** and choose **Add connection** or **＋**.

| Field | First run |
|---|---|
| Name | `Training demo` for local identification |
| Tunnel ID | Copy the complete `tunnel_…` ID. It becomes fixed on creation. Use a new connection for another tunnel |
| Tunnel credentials | Choose a dedicated key. Enter a key with Tunnels Read and Use only in the password field |
| Workspace scope | Select specific workspaces and choose Training only. Check paths for duplicate names |
| Connect immediately after creation | Enable for a test now. Leave off to create the record only |
| Connect automatically when DSH starts | Controls future startups independently. When enabled, DSH reconnects on restart even after manual disconnection |
| Advanced | Leave isolated engineering commands off. Initial client download needs GitHub Releases, `/usr/bin/curl` and `/usr/bin/unzip`. See [tunnel settings](tunnel.en.md) for proxies or an installed client |

**Review access before saving.** Users can read sessions and files and modify files even with engineering commands disabled. Data may reach external services. Two connections to the same workspace may share sessions and files. All current workspaces freezes the selection at save time. Including future workspaces expands access.

If a workspace is missing, register its real directory in DSH. Avoid the filesystem root, home and overlap with DSH data, site state or configuration directories. See [scope limits](operation.en.md).

Choose **Create connection**. If immediate connection is off, connect manually from Settings. **Save changes** preserves the running or stopped state. Renaming or changing the startup setting alone leaves the client in place. Editing credentials, workspace access or advanced options while online reconnects the tunnel. Diagnostics show connection state, the latest actual call and errors. A manual check verifies the client, downloads it if needed, runs local diagnostics and looks up the tunnel. [Verify access with a real call](tunnel.en.md).

<a id="records"></a>

## 3. Check the first ChatGPT call

[Install the MCP plugin](openai/configure-chatgpt.en.md) for the same tunnel. Select it and ask “List the DSH workspaces available here. Do not start a job.” Codex users only need the plugin loaded in the current session.

The guide opens separately. Return to management to restore the previous connection and section.

![Select the test connection in DSH Web](screenshots/tabs.en.png)

Select Training demo. In **Diagnostics**, check the time and result of `harness_list_workspaces`. Only Training should appear. Disconnect and review bindings and sharing if the scope differs. HTTP 200 can still carry a tool error.

Follow the [sample job](openai/configure-chatgpt.en.md#verify). Check the job ID in Work, the original answer in Artifacts and OpenAI acceptance in Notifications. Confirm an unsolicited update in the original chat.

Completed means DSH finished normally. Ask your Dot to compare the answer with the request, for example “Count the questions by subject. List omissions without redoing anything.” If the outcome is unknown, inspect the job and session before retrying. Archiving a finished job preserves its session.
