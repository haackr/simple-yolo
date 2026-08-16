from __future__ import annotations

import sys
import os
import argparse
import webbrowser
import threading
import time
from pathlib import Path
import uvicorn

from simple_yolo.server import app, set_dataset


def open_browser_delayed(url: str, delay: float = 0.8):
    """Opens browser after server starts."""
    def _open():
        time.sleep(delay)
        try:
            webbrowser.open(url)
        except Exception:
            pass
    threading.Thread(target=_open, daemon=True).start()


def main():
    parser = argparse.ArgumentParser(
        prog="simple-yolo",
        description="Fast, lightweight YOLO dataset annotation and review tool."
    )
    parser.add_argument(
        "dataset_path",
        nargs="?",
        default=".",
        help="Path to YOLO dataset directory (default: current directory)"
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8000,
        help="Port to run server on (default: 8000)"
    )
    parser.add_argument(
        "--host",
        type=str,
        default="127.0.0.1",
        help="Host address to bind to (default: 127.0.0.1)"
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Disable automatic browser opening"
    )
    parser.add_argument(
        "--reload",
        action="store_true",
        help="Enable uvicorn auto-reload for development"
    )

    args = parser.parse_args()

    dataset_path = Path(args.dataset_path).expanduser().resolve()
    if dataset_path.exists() and dataset_path.is_dir():
        try:
            set_dataset(dataset_path)
            print(f"🚀 Loaded dataset at: {dataset_path}")
        except Exception as e:
            print(f"⚠️ Warning: Could not initialize dataset at '{dataset_path}': {e}")
    else:
        print(f"ℹ️ Starting without pre-loaded dataset. Open any folder from the web UI.")

    url = f"http://{args.host}:{args.port}"
    print(f"\n========================================================")
    print(f"  🎯 Simple YOLO Annotation & Review Tool")
    print(f"  🌐 Running at: {url}")
    print(f"  ⌨️  Shortcuts: [Space/D] Approve & Next, [X] Discard, [0-9] Class")
    print(f"========================================================\n")

    if not args.no_browser:
        open_browser_delayed(url)

    uvicorn.run(
        "simple_yolo.server:app" if args.reload else app,
        host=args.host,
        port=args.port,
        reload=args.reload,
        log_level="info"
    )


if __name__ == "__main__":
    main()
