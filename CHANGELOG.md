# Changelog

## 0.1.0 (preview)

- Browse the Business Central NuGet feeds (Microsoft Symbols, AppSource Symbols) and your own feeds in one list, searched locally by name, publisher or app ID, with publisher, country and sort filters.
- Installed, Missing and Updates tabs for the apps in the workspace, honouring `al.packageCachePath`, `al.symbolsCountryRegion`, `al.nugetFeeds` and AL's version rules.
- Install adds a package to `app.json`; Download only fills the package cache. Both include the dependencies, and prefer the full app with AL source when a source offers it.
- Restore missing dependencies from the Missing tab, the status bar or when a workspace opens.
- Private feeds with a password or token, the Microsoft or GitHub account in VS Code, or the Azure Artifacts Credential Provider.
- Package icons from the AppSource store, with the publisher's icon and, for Microsoft's apps, the Business Central logo as fallbacks. The details pane links to the app's AppSource listing, its live version, help and support. `alpm.appSource.lookup` turns the AppSource lookups off.
- The details pane marks versions that need a newer Business Central than your app, preselects the newest one that fits, and asks before installing one that doesn't. Updates skip such versions too.
- `app.json` shows above each dependency whether it is installed, missing or has an update, with one-click restore and update.
- GitHub Packages feeds are listed through GitHub's REST API, so Browse shows their packages.
- Finds the apps of AL-Go repositories with several projects: `app.json` is looked for two folders deep, and every app an AL-Go project lists in `.AL-Go/settings.json` is found wherever it is.
- The `trustedNuGetFeeds` of the workspace's AL-Go settings are used as sources, and any source can be limited to package IDs that match its `patterns`.
- A Package sources page (the ⚙ button) to turn sources on and off, reorder, sign in and out, test, add and remove them.
- A Consolidate tab for workspaces with several apps: what the apps reference at different versions, aligned with one click.
- Change Business Central Version… moves apps to another release: `application`, `platform`, `runtime` and each dependency's newest fitting version, after a preview, then restores.
- An optional lock file (`alpm.restore.lockFile`): `alpm.lock.json` records the exact versions in the package cache, and restore takes those versions.
- Folder sources: a local or shared folder of `.nupkg` or `.app` files works like a feed.
