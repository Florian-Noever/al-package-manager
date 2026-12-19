# <img src="./assets/icon-x48.png" alt="" height="48px"> AL Package Manager

A NuGet package manager for Business Central apps. Browse Microsoft's and AppSource's symbol feeds and your own private feeds, see what your `app.json` files need, and download or install apps into the package cache (`.alpackages`) with one click.

> **Same rules as the AL Language extension.** The package cache comes from `al.packageCachePath`, the country from `al.symbolsCountryRegion`, extra feeds from `al.nugetFeeds`, and versions are picked the way *AL: Download symbols from global sources* picks them. Both tools agree on what belongs in `.alpackages`.

![AL Package Manager: the Browse tab lists packages from all sources; the details pane shows the installed and required versions, the version picker, Install and Download, and the app's manifest](./.github/preview/browse.png)

---

## ✨ Features

- **Browse** — every package of every source in one list, searched locally: words in any order, titles, publishers with spaces, app IDs and package IDs. The feeds' own search only matches package-ID substrings, so the package lists are downloaded once and cached
- **Country variants grouped** — Microsoft's 20-odd localized symbol packages of an app are one row; the country filter picks the variant
- **Installed** — every `.app` in the package cache, with its version, where it came from, whether it carries AL source, and badges for updates, duplicate versions and apps nothing needs
- **Missing** — what the workspace's `app.json` files need and the cache does not have: the `dependencies`, the `application` and `platform` properties, and everything those depend on in turn. Another app in the workspace counts as present, but its own dependencies still count
- **Updates** — newer versions within the same major version, with an option to raise the minimum versions in `app.json` too
- **Consolidate** — in a workspace with several apps, the dependencies, `application` and `platform` versions the apps disagree on, aligned to one version in every `app.json` with one click
- **Status in `app.json`** — above `application`, `platform` and each dependency: the installed version, a newer version when there is one, or what is missing, with one click to restore or update
- **Details pane** — versions grouped by major, Install and Download, dependencies you can click through, the packages already installed and the apps that need it, and the app's manifest: runtime, target, object ID ranges, help, EULA and privacy links
- **Install or Download** — *Download* puts the app and its dependencies into the package cache; *Install* also adds it to `app.json`, or raises the version there. Lowering a version asks first. Installing the Application or Platform package sets `"application"` or `"platform"`
- **Source included when available** — Microsoft also publishes its apps as full apps with the AL source. When a source offers both, the full app is downloaded, so *Go to Definition* can open Microsoft's code
- **Private feeds** — user name and password or token, the Microsoft or GitHub account you are signed in to in VS Code, or browser sign-in through the Azure Artifacts Credential Provider. Secrets live in VS Code's secret storage, never in settings
- **Restore on open** — a workspace with missing dependencies says so in the status bar, and offers to restore them
- **Lock file** — with `alpm.restore.lockFile` on, `alpm.lock.json` next to each `app.json` records the exact versions in the package cache after every restore, install or update, and restore takes those versions instead of the newest. Commit it, and the whole team gets the same packages
- **Sidebar and editor** — the same views in the activity bar and, with a details pane on the right, in an editor tab
- **Shared download cache** — a package downloaded once is reused by every workspace, and the package lists work offline
- **Folder sources** — a local or shared folder of `.nupkg` or `.app` files works like a feed, for teams without a NuGet server or without internet access
- **Package icons and AppSource listings** — the symbol feeds carry no icons, so ALPM looks up each app's icon in the AppSource store, falls back to its publisher's icon, and shows the Business Central logo for Microsoft's apps. The details pane links to the app's AppSource listing, with the version that is live there and the help and support links. Only the rows on screen are looked up, and the answers are kept for 30 days

---

## 🧰 Usage

Open **AL Package Manager** from the activity bar, or run **AL Package Manager: Open** from the Command Palette. Right-click an `app.json` for **Manage Packages for This App**.

- **Tabs** — Browse, Installed, Missing and Updates, with counts, and Consolidate when the workspace has several apps
- **App selector** — which `app.json` the views and actions work on: the app of the file you last edited (the default), one app, or all apps
- **Details pane** — select a package in any tab
- **Package sources** — the ⚙ button lists every source with its status: turn sources on and off, change their order, sign in and out, test the connection, add and remove sources. Sources from AL-Go and `al.nugetFeeds` are listed too

Install and Download work on the selected app. With the default, that is the app of the file you last edited: ALPM searches upward from it until it finds an `app.json`. When no file is open, or none of them belongs to an app, ALPM asks which apps to use.

<img src="./.github/preview/sidebar.png" alt="The sidebar shows the same views; a package's details replace the list, with a back button" width="300">

### Commands

| Command | What it does |
| --- | --- |
| AL Package Manager: Open | Opens the package manager in an editor tab |
| AL Package Manager: Manage Packages for This App | Opens it for the `app.json` you right-clicked |
| AL Package Manager: Write Lock Files | Writes `alpm.lock.json` next to each `app.json` with the versions in the package cache now |
| AL Package Manager: Change Business Central Version… | Moves apps to another Business Central version: `application`, `platform`, the `runtime` when it is too new, and each dependency's newest version for that release, after a preview. Also on an `app.json`'s context menu |
| AL Package Manager: Search Packages… | Opens Browse with a search |
| AL Package Manager: Restore Missing Dependencies | Downloads everything the selected apps are missing |
| AL Package Manager: Update All Packages | Downloads the newest version of every installed package within its major version |
| AL Package Manager: Refresh | Rescans the workspace and downloads the package lists again |
| AL Package Manager: Manage Package Sources | Opens the source settings |
| AL Package Manager: Add Package Source… | Adds a public or private source, step by step |
| AL Package Manager: Sign In to / Sign Out of Package Source… | Signs in to a private source, or forgets its credentials |
| AL Package Manager: Reset Default Package Sources | Restores Microsoft's feeds as the public sources |
| AL Package Manager: Remove Older Package Versions from Cache | Keeps only the newest version of each app |
| AL Package Manager: Clear Download Cache | Empties the download cache shared by all workspaces |
| AL Package Manager: Show Log | Opens the output channel |

---

## ⚙️ Settings

| Setting | Type | Default | Effect |
| --- | --- | --- | --- |
| `alpm.feeds.public` | `array` | Microsoft's three feeds | Sources that need no sign-in. Each has `name`, `url` and optional `enabled`, `browse`, `restore` and `patterns` (the package IDs the source may serve, such as `Contoso.*`) |
| `alpm.feeds.private` | `array` | `[]` | Sources that need sign-in. Each also has `authentication` (`basic`, `browser`, `microsoft` or `github`) and optional `username`, `tenant` and `provider` |
| `alpm.feeds.useAlNugetFeeds` | `boolean` | `true` | Also use `al.nugetFeeds`, and honour `al.useOnlyCustomFeeds` |
| `alpm.feeds.useAlGoFeeds` | `boolean` | `true` | Also use the `trustedNuGetFeeds` of the workspace's AL-Go settings, with their `patterns` |
| `alpm.appJson.searchDepth` | `integer` | `2` | How deep to look for `app.json`: `0` is the workspace folder itself, `1` also its direct subfolders, `2` theirs too. Apps an AL-Go project lists in `.AL-Go/settings.json` are found at any depth |
| `alpm.appJson.exclude` | `array` | `.git`, `node_modules`, … | Folder names skipped while looking |
| `alpm.appJson.codeLens` | `boolean` | `true` | Show the status of each dependency above it in `app.json` |
| `alpm.countryRegion` | `string` | `""` | Country of the Microsoft symbol packages, such as `de` or `w1`. Empty uses `al.symbolsCountryRegion`, and asks if that is empty too |
| `alpm.dependencyVersion` | `string` | `followAl` | Which version a missing dependency gets: `followAl`, `lowest`, `highestPatch`, `highestMinor` or `highest` |
| `alpm.download.includeDependencies` | `boolean` | `true` | Download a package's dependencies too |
| `alpm.download.replaceOtherVersions` | `boolean` | `true` | Remove other versions of the same app from the package cache |
| `alpm.download.preferSource` | `boolean` | `true` | Prefer the full app with AL source when a source offers it |
| `alpm.install.versionFormat` | `string` | `selected` | The version written to `app.json`: the selected one, or `majorMinor` such as `29.2.0.0` |
| `alpm.install.saveAppJson` | `boolean` | `true` | Save `app.json` after an install, unless it had unsaved changes |
| `alpm.restore.onOpen` | `string` | `prompt` | When a workspace opens with missing dependencies: `prompt`, `auto` or `off` |
| `alpm.restore.lockFile` | `boolean` | `false` | Keep an `alpm.lock.json` next to each `app.json` with the exact versions in the package cache, and restore those versions |
| `alpm.includePrerelease` | `boolean` | `false` | Include prerelease versions |
| `alpm.appSource.lookup` | `boolean` | `true` | Look up icons and store listings in the public AppSource catalog, which is asked by app ID and publisher name. Off contacts AppSource no more: Microsoft's apps keep the Business Central logo from the feed, the rest show initials |
| `alpm.catalog.maxAgeHours` | `number` | `24` | How old a source's package list may get before it is downloaded again |
| `alpm.cache.maxSizeMB` | `number` | `4096` | Size limit of the shared download cache |
| `alpm.http.maxConcurrentDownloads` | `integer` | `4` | Parallel downloads |
| `alpm.sidebar.openEditorOnShow` | `boolean` | `false` | Open the editor tab whenever the sidebar view is shown |
| `alpm.auth.credentialProviderPath` | `string` | `""` | Where the Azure Artifacts Credential Provider is, when not in a standard location |

From the AL Language extension, ALPM reads `al.packageCachePath` (the first path receives downloads), `al.symbolsCountryRegion`, `al.nugetFeeds`, `al.useOnlyCustomFeeds` and `al.globalSourcesEnforceMinorVersion`.

### Package sources

| Source | Holds | Default |
| --- | --- | --- |
| Microsoft Symbols | Microsoft's apps as symbols, worldwide and per country | listed and used |
| AppSource Symbols | Symbols of AppSource apps, such as Continia's | listed and used |
| Microsoft Apps | The same Microsoft apps as full apps with AL source | used, not listed in Browse |

A private source in the workspace settings receives credentials only after you allow it, and in Restricted Mode only the sources and `alpm.appSource.lookup` from your user settings count.

```json
"alpm.feeds.private": [
  { "name": "Contoso apps", "url": "https://pkgs.dev.azure.com/contoso/_packaging/bc-apps/nuget/v3/index.json", "authentication": "microsoft", "tenant": "contoso.onmicrosoft.com" },
  { "name": "Fabrikam", "url": "https://nuget.pkg.github.com/fabrikam/index.json", "authentication": "github" },
  { "name": "ProGet", "url": "https://proget.example.com/nuget/bc/v3/index.json", "authentication": "basic", "username": "reader" }
]
```

**AL-Go feeds.** The `trustedNuGetFeeds` in `.github/AL-Go-Settings.json` and in the projects' `.AL-Go/settings.json` become sources too, so the feeds your pipelines use need no setup. GitHub feeds sign in with your GitHub account in VS Code, Azure DevOps feeds with your Microsoft account, and feeds with an `authTokenSecret` elsewhere ask for a user name and token. Like any workspace-defined source, they receive credentials only after you allow it.

**Folders.** A source's `url` can also be a folder, such as `C:\BC\packages`, `\\server\share\bc` or `./packages` (relative to the workspace folder). Its `.nupkg` files, flat or in `id/version` subfolders, and its `.app` files are listed and restored like a feed's packages. An `.app` file becomes the package `Publisher.Name.AppId`, with its `application`, `platform` and dependencies as the package's dependencies. **Add source** offers *Folder* with a folder picker.

**Patterns.** A source with `patterns` only serves the package IDs that match them, as in AL-Go. This keeps a package from being taken from a feed it doesn't belong to, for example a look-alike of your own app on another feed.

### Signing in

| Method | How |
| --- | --- |
| `basic` | Asks for a user name and a password or personal access token, and keeps them in VS Code's secret storage. Works for Azure DevOps and GitHub tokens, ProGet, Artifactory, BaGet and others |
| `microsoft` | The Microsoft account signed in to VS Code, with the Azure DevOps scope. VS Code asks once for consent. Set `tenant` to pick a tenant and `provider` to `microsoft-sovereign-cloud` for sovereign clouds |
| `github` | The GitHub account signed in to VS Code, with the `read:packages` scope. GitHub Packages feeds are listed through GitHub's REST API, because GitHub's NuGet search can't list a whole feed |
| `browser` | The [Azure Artifacts Credential Provider](https://github.com/microsoft/artifacts-credprovider) signs in through the browser. Remote sessions use the device code. Install it with `dotnet tool install --global Microsoft.Artifacts.CredentialProvider.NuGet.Tool` |

### How versions are chosen

A dependency version in `app.json` is a minimum. Like AL, ALPM first takes an exact match, otherwise the newest version with the same major version, or with the same major and minor version when `al.globalSourcesEnforceMinorVersion` is on. When several apps need the same app, the highest minimum wins. Microsoft's apps stay on the version of the chosen Application, so the Microsoft packages in the cache come from one build.

The details pane knows which Business Central version each package version needs, from the feed's dependency information. Versions that need a newer Business Central than the target app's `application` (the same major version, or the same major and minor version when `al.globalSourcesEnforceMinorVersion` is on) are marked, the newest version that fits is preselected, and installing a version that doesn't fit asks first, because its dependencies would bring newer Microsoft symbols into the package cache.

---

## 📦 Installing

Install **AL Package Manager** from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=Florian-Noever.al-package-manager) or from [Open VSX](https://open-vsx.org/extension/Florian-Noever/al-package-manager), or from the command line:

```bash
code --install-extension Florian-Noever.al-package-manager
```

Every [GitHub release](https://github.com/Florian-Noever/al-package-manager/releases) also carries its VSIX. `npm run package` builds one from source.

---

## 🧩 Repository

GitHub: [Florian-Noever/al-package-manager](https://github.com/Florian-Noever/al-package-manager)

Bug reports and feature requests are welcome via [Issues](https://github.com/Florian-Noever/al-package-manager/issues).

---

## 🛠️ Developer Notes

### Architecture

| Layer | Technology | Purpose |
| --- | --- | --- |
| Core | TypeScript, no `vscode` | Versions and NuGet ranges, package IDs, `.app` and `.nupkg` reading, `app.json` editing, AL's version policy, the missing-dependency analysis, the resolver and the search index |
| Feeds | TypeScript, `fetch`, no `vscode` | NuGet v3 client: service index, search, parallel catalog paging, versions, nuspec and downloads, with retries and credentials sent only to the feed's own origins |
| Extension host | TypeScript, esbuild | Workspace model, package caches, sign-in, operations, the views and the commands |
| Webview | Vue 3, Vite, `@tanstack/vue-virtual` | One app for the sidebar and the editor tab |

### Build commands

```bash
npm ci                   # install exactly what package-lock.json pins

npm run compile          # check-types + lint + esbuild + vite build
npm run watch            # the watchers F5 starts
npm test                 # vitest: data, host, webview and repo
npm run test:integration # VS Code with a mock NuGet feed
npm run smoke            # the feed client against Microsoft's real feeds
npm run dev:webview      # the webview alone, with sample data
npm run package          # vsce package
```

The repository holds no build output. Run `npm ci` once after cloning; F5 then builds the extension and the webview and starts an Extension Development Host. To only try the extension, install the VSIX from a CI run's artifacts or from a release instead.

Behind a proxy, run the smoke test with `NODE_USE_ENV_PROXY=1`.

### Tests

Four Vitest projects: `data` (pure, and deliberately without a `vscode` alias), `host` (a small `vscode` mock), `webview` (jsdom) and `repo` (the manifest and the docs). The integration test starts a mock NuGet feed with generated packages, opens a fixture workspace in VS Code and restores, installs, updates and removes packages there.

### CI & Releases

CI runs on every push and pull request through the shared workflows of [Florian-Noever/Florian-Noever](https://github.com/Florian-Noever/Florian-Noever). To release, bump the version with `npm version x.y.z --no-git-tag-version` and publish a GitHub release `vx.y.z`; the publish workflow tests the tag and publishes it to the Visual Studio Marketplace and Open VSX.

---

## 📜 License

[MIT](LICENSE)
