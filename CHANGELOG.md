# Changelog

Every version of the extension, newest first. A version tag `v<version>` publishes the section of that version as the GitHub release notes, so add the section before tagging.

## 1.0.0 - 2026-10-26

### Added

* **KivaDB: Run Script** (`kivadb.runScript`, Ctrl+Alt+R, ▶ in the editor title, right-click in the editor or the explorer): runs the `.kva` file with `kivadb run`, after saving it.
* **KivaDB: Run Selected Lines** (Ctrl+Alt+Enter): runs the selected lines, or the line of the cursor.
* The **KivaDB Runner** output channel shows what KivaDB prints as it prints it, then the exit code and the time taken.
* A failing command is marked in the editor and listed in the Problems view.
* **KivaDB: Stop the Running Script**, also from the status bar.
* Settings for the `kivadb` executable, the home directory, a remote server (`--connect`, TLS and its fingerprint), the user, the workspace and `--keep-going`. Passwords are kept in VS Code's secret storage (**KivaDB: Set the Runner Password**), never in the settings.
