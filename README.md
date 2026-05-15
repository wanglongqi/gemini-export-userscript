# Gemini Batch Exporter

A professional-grade tool for archiving and versioning your Google Gemini conversations. This project provides a seamless workflow to batch export your chat history into Markdown files, automatically organized and version-controlled via a local Git repository.

## 🚀 Overview

The **Gemini Batch Exporter** consists of two main components:
1.  **Client (Userscript)**: A browser extension script that injects an "Export" interface directly into the Gemini web app.
2.  **Server (Python)**: A lightweight backend that receives exported chats, saves them as `.md` files, and automatically commits changes to a dedicated Git repository.

## ✨ Key Features

-   **Selective Batch Export**: Select exactly which chats you want to archive via checkboxes in the Gemini sidebar.
-   **Markdown Conversion**: Intelligent conversion of Gemini's web UI (including code blocks, tables, and "Deep Research" thoughts) into clean, readable Markdown.
-   **Automated Git Versioning**: Every export is automatically committed to a local Git repository in the `gemini_exports/` folder.
-   **Zip Fallback**: If the local server is unavailable, the script can package your exports into a single ZIP file for manual download.

## 🏗️ Architecture

```mermaid
graph LR
    A[Gemini Web App] --> B(Userscript)
    B --> C{Local Server?}
    C -- Yes --> D[Python Server]
    D --> E[Markdown Files]
    E --> F[Git Repository]
    C -- No --> G[ZIP Download]
```

## 🛠️ Installation

### 1. Prerequisites
-   **Tampermonkey**: Install the [Tampermonkey extension](https://www.tampermonkey.net/) for your browser.
-   **Python 3.x**: Ensure Python is installed on your machine.
-   **Git**: Required for the automatic versioning feature.

### 2. Setup the Local Server
1.  Clone this repository to your local machine.
2.  Navigate to the repository directory.
3.  Start the server using the provided script:
    ```bash
    ./run_server.sh
    ```
    The server will run on `http://localhost:8893`.

### 3. Install the Userscript
1.  Open the Tampermonkey dashboard in your browser.
2.  Create a "New Script".
3.  Copy the entire contents of `client/gemini-exporter.user.js` and paste it into the editor.
4.  Save the script.

## 📖 Usage

1.  **Start the Server**: Ensure the server is running (`./run_server.sh`).
2.  **Open Gemini**: Navigate to [gemini.google.com](https://gemini.google.com/).
3.  **Select Chats**: Use the checkboxes in the sidebar to select chats.
4.  **Run Export**: Click the green "Export Selected" button at the bottom right.
5.  **Access Exports**: Your chats will be saved in the `gemini_exports/` directory at the project root.

## 📂 Project Structure

-   `client/`: Contains the browser userscript.
-   `server/`: Contains the Python backend logic.
-   `run_server.sh`: Convenience script to start the server.
-   `gemini_exports/`: (Auto-generated) The directory where your chats are saved.
-   `.gitignore`: Prevents private data from being committed to this repository.

## 🔒 Security & Privacy

-   **Local Storage**: All your data is saved locally on your machine.
-   **Git History**: Your exports are kept in a separate Git repository inside `gemini_exports/`, isolated from the tool's codebase.

---

*Note: This tool is not affiliated with Google. Use it responsibly and in accordance with Google's Terms of Service.*
