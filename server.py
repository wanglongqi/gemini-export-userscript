from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
import subprocess
from datetime import datetime

PORT = 8893
EXPORT_DIR = "gemini_exports"


class GeminiExportHandler(BaseHTTPRequestHandler):
    def _set_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "https://gemini.google.com")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(200)
        self._set_cors_headers()
        self.end_headers()

    def do_GET(self):
        if self.path == "/existing":
            existing_ids = []
            if os.path.exists(EXPORT_DIR):
                import re

                for filename in os.listdir(EXPORT_DIR):
                    if filename.endswith(".md"):
                        # Match the ID at the end of the filename after the last underscore
                        # It could be `c_123abcd` or just `123abcd`
                        match = re.search(r"_([a-zA-Z0-9]+)\.md$", filename)
                        if match:
                            existing_ids.append(match.group(1))

                        # Also handle the case where the ID might have a 'c_' prefix in the filename
                        # like title_c_123.md
                        match_c = re.search(r"_(c_[a-zA-Z0-9_-]+)\.md$", filename)
                        if match_c:
                            existing_ids.append(match_c.group(1))

            self.send_response(200)
            self._set_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"existing_ids": existing_ids}).encode("utf-8"))

    def do_POST(self):
        if self.path == "/save":
            content_length = int(self.headers["Content-Length"])
            post_data = self.rfile.read(content_length)

            try:
                data = json.loads(post_data.decode("utf-8"))

                if not os.path.exists(EXPORT_DIR):
                    os.makedirs(EXPORT_DIR)
                    # Initialize git if needed
                    if not os.path.exists(os.path.join(EXPORT_DIR, ".git")):
                        subprocess.run(["git", "init"], cwd=EXPORT_DIR, check=True)

                # Process each chat
                for chat in data.get("chats", []):
                    # Sanitize filename while keeping UTF-8 characters (like Chinese/Japanese/Emoji)
                    # We only remove characters that are invalid in file paths across most OSs: \ / : * ? " < > |
                    import re

                    # Remove control characters and invalid path characters
                    safe_title = re.sub(r'[\\/:*?"<>|\0-\x1f]', "_", chat["title"])
                    # Replace multiple spaces/underscores with a single underscore to keep it clean
                    safe_title = re.sub(r"[\s_]+", "_", safe_title).strip("_")

                    # OS typically limit filenames to 255 bytes.
                    # We'll truncate the title string to safely accommodate the ID and '.md' extension.
                    # Reserve 50 characters for ID, underscores, and extension.
                    max_title_len = 200
                    if len(safe_title.encode("utf-8")) > max_title_len:
                        # Truncate by characters, then encode to check length, shortening if needed
                        while len(safe_title.encode("utf-8")) > max_title_len:
                            safe_title = safe_title[:-1]
                        safe_title = safe_title.rstrip("_")

                    filename = f"{safe_title}_{chat['id']}.md"
                    filepath = os.path.join(EXPORT_DIR, filename)

                    with open(filepath, "w", encoding="utf-8") as f:
                        f.write(chat["content"])

                    print(f"Saved: {filename}")

                # Auto-commit to git
                if data.get("chats", []):
                    try:
                        subprocess.run(["git", "add", "."], cwd=EXPORT_DIR, check=True)

                        # Since we are receiving chats one by one now, let's keep the commit message relevant
                        if len(data["chats"]) == 1:
                            chat_title = data["chats"][0]["title"]
                            commit_msg = f"Auto-export: '{chat_title}' on {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}"
                        else:
                            commit_msg = f"Auto-export: {len(data['chats'])} chats on {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}"

                        # Check if there are changes to commit
                        status = subprocess.run(
                            ["git", "status", "--porcelain"],
                            cwd=EXPORT_DIR,
                            capture_output=True,
                            text=True,
                        )
                        if status.stdout.strip():
                            subprocess.run(
                                ["git", "commit", "-m", commit_msg],
                                cwd=EXPORT_DIR,
                                check=True,
                            )
                            print(f"Git commit successful: {commit_msg}")
                        else:
                            print("No changes to commit.")
                    except subprocess.CalledProcessError as e:
                        print(f"Git operation failed: {e}")

                self.send_response(200)
                self._set_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"status": "success"}).encode("utf-8"))

            except Exception as e:
                print(f"Error processing request: {e}")
                self.send_response(500)
                self._set_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(
                    json.dumps({"status": "error", "message": str(e)}).encode("utf-8")
                )


def run(server_class=HTTPServer, handler_class=GeminiExportHandler, port=PORT):
    server_address = ("", port)
    httpd = server_class(server_address, handler_class)
    print(f"Starting local server on http://localhost:{port}...")
    print(f"Exports will be saved and git-committed to ./{EXPORT_DIR}/")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    httpd.server_close()
    print("Server stopped.")


if __name__ == "__main__":
    run()
