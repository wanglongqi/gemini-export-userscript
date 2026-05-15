# Gemini Batch Exporter

A professional-grade tool for archiving and versioning your Google Gemini conversations. This project provides a seamless workflow to batch export your chat history into Markdown files, automatically organized and version-controlled via a local Git repository.

## 🚀 Overview

The **Gemini Batch Exporter** consists of two main components:
1.  **Userscript (`batch_chat_export.js`)**: A browser extension script that injects an "Export" interface directly into the Gemini web app, allowing you to select and scrape conversations.
2.  **Local Server (`server.py`)**: A lightweight Python backend that receives exported chats, saves them as `.md` files, and automatically commits changes to a Git repository for easy tracking and history.

## ✨ Key Features

-   **Selective Batch Export**: Select exactly which chats you want to archive via checkboxes in the Gemini sidebar.
-   **Markdown Conversion**: Intelligent conversion of Gemini's web UI (including code blocks, tables, and "Deep Research" thoughts) into clean, readable Markdown.
-   **Smart Conflict Handling**: Automatically detects already-exported chats and dims them in the UI to prevent duplicates.
-   **Automated Git Versioning**: Every export is automatically committed to a local Git repository, allowing you to track how your conversations evolve over time.
-   **Zip Fallback**: If the local server is unavailable, the script can package your exports into a single ZIP file for manual download.
-   **Supports Complex Content**: Captures immersive panels, "Thoughts" sections, tool execution outputs, and Monaco editor content.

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
3.  Start the server:
    ```bash
    python server.py
    ```
    The server will run on `http://localhost:8893`.

### 3. Install the Userscript
1.  Open the Tampermonkey dashboard in your browser.
2.  Create a "New Script".
3.  Copy the entire contents of `batch_chat_export.js` and paste it into the editor.
4.  Save the script.

## 📖 Usage

1.  **Start the Server**: Ensure `server.py` is running in your terminal.
2.  **Open Gemini**: Navigate to [gemini.google.com](https://gemini.google.com/).
3.  **Select Chats**: You will notice checkboxes next to your conversations in the sidebar and a green "Export Selected" button at the bottom right.
4.  **Run Export**: Select the chats you wish to archive and click the export button.
5.  **Watch the Magic**: The script will automatically iterate through your selections. Once complete, you can find your Markdown files in the `gemini_exports` folder.

## 📂 Project Structure

-   `batch_chat_export.js`: The browser-side logic for scraping and UI injection.
-   `server.py`: The backend logic for file handling and Git integration.
-   `gemini_exports/`: (Auto-generated) The directory where your chats are saved.

## 🔒 Security & Privacy

-   **Local Storage**: All your data is saved locally on your machine. Nothing is sent to external servers (other than Google Gemini itself).
-   **Open Source**: Review the code yourself to see exactly how your data is handled.

---

*Note: This tool is not affiliated with Google. Use it responsibly and in accordance with Google's Terms of Service.*
