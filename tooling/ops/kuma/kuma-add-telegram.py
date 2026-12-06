#!/usr/bin/env python3
"""Create the Telegram notification in Uptime Kuma and attach it to every monitor.

Given a Telegram bot token (from @BotFather), this helper:

1. calls Telegram getUpdates to find the chat id (send the bot a message first, or it takes
   the chat of the latest update);
2. creates a Telegram notification in Uptime Kuma with ``isDefault`` and ``applyExisting``,
   so it becomes the default for new monitors and is attached to every existing monitor;
3. sends a test message so the owner can confirm the wiring.

It talks to Uptime Kuma 2.x through the same socket.io API the dashboard uses, so it needs
the Kuma admin credentials (the password lives in ``/root/course-secrets/uptime-kuma-admin``
on the personal VPS, mode 600).

Example (on the personal VPS, after status.alanshalem.com resolves)::

    python3 tooling/ops/kuma/kuma-add-telegram.py "$BOT_TOKEN" \
        --password-file /root/course-secrets/uptime-kuma-admin

Dependencies: ``python-socketio``, ``websocket-client``, ``requests``
(``pip install python-socketio websocket-client requests``).
"""
import argparse
import json
import sys
import time

import requests
import socketio

DEFAULT_KUMA_URL = "https://status.alanshalem.com"
DEFAULT_USERNAME = "admin"
DEFAULT_SERVER_URL = "https://api.telegram.org"


def get_chat_id(bot_token: str, server_url: str):
    """Return the Telegram chat id from the latest getUpdates entry."""
    url = f"{server_url}/bot{bot_token}/getUpdates"
    response = requests.get(url, timeout=30)
    response.raise_for_status()
    payload = response.json()
    if not payload.get("ok"):
        raise SystemExit(f"Telegram getUpdates failed: {payload}")
    results = payload.get("result") or []
    if not results:
        raise SystemExit(
            "No Telegram updates: send the bot a message first, then run this again "
            "(or use the --chat-id option)."
        )
    update = results[-1]
    if "channel_post" in update:
        return update["channel_post"]["chat"]["id"]
    if "message" in update:
        return update["message"]["chat"]["id"]
    raise SystemExit("The latest Telegram update has no chat id.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bot_token", help="Telegram bot token from @BotFather")
    parser.add_argument("--kuma-url", default=DEFAULT_KUMA_URL)
    parser.add_argument("--username", default=DEFAULT_USERNAME)
    parser.add_argument("--password-file", help="file holding the Kuma admin password (mode 600)")
    parser.add_argument("--password", help="Kuma admin password (prefer --password-file)")
    parser.add_argument("--chat-id", help="skip getUpdates and use this chat id")
    parser.add_argument("--telegram-server-url", default=DEFAULT_SERVER_URL)
    args = parser.parse_args()

    password = args.password
    if args.password_file:
        with open(args.password_file, "r", encoding="utf-8") as handle:
            password = handle.read().strip()
    if not password:
        raise SystemExit("Provide --password or --password-file with the Kuma admin password.")

    chat_id = args.chat_id or get_chat_id(args.bot_token, args.telegram_server_url)
    print(f"Telegram chat id: {chat_id}")

    notification = {
        "name": "Telegram",
        "type": "telegram",
        "isDefault": True,
        "applyExisting": True,
        "telegramBotToken": args.bot_token,
        "telegramChatID": str(chat_id),
        "telegramServerUrl": args.telegram_server_url,
    }

    sio = socketio.Client(reconnection=False)

    @sio.on("connect")
    def on_connect():
        print(f"Connected to {args.kuma_url}")

    sio.connect(args.kuma_url, transports=["websocket"], wait_timeout=20)

    login = sio.call(
        "login", {"username": args.username, "password": password}, timeout=30
    )
    if not login.get("ok"):
        raise SystemExit(f"Kuma login failed: {login}")

    # addNotification takes (notification, notificationID) + ack; a tuple is sent as two
    # arguments. notificationID None = create a new one.
    created = {}

    def add_ack(*ack_args):
        created["result"] = ack_args[0] if ack_args else {}

    sio.emit("addNotification", (notification, None), callback=add_ack)
    deadline = time.time() + 30
    while "result" not in created and time.time() < deadline:
        time.sleep(0.2)
    result = created.get("result", {})
    if not result.get("ok"):
        raise SystemExit(f"addNotification failed: {result}")
    print(f"Telegram notification created (id {result.get('id')}), isDefault + applyExisting.")

    test = sio.call("testNotification", notification, timeout=60)
    print(f"Test message: {test.get('ok') and 'sent' or test.get('msg')}")

    sio.disconnect()
    return 0


if __name__ == "__main__":
    sys.exit(main())
