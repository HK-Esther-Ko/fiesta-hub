# FIESTA Hub desktop app (Windows)

The hub in its own window, like Slack: starts with Windows, keeps running in the tray when you close it (so alerts keep coming),
shows unread alerts on the taskbar icon, and opens other sites in your browser. It loads the live hub, so hub updates need no reinstall.

Build (outside OneDrive, so node_modules isn't synced):

    cp -r desktop C:/Users/<you>/fiesta-desktop-build && cd C:/Users/<you>/fiesta-desktop-build
    npm install
    npm run dist        # → dist/FIESTA Hub Setup 1.0.0.exe

The installer isn't code-signed, so Windows shows "Windows protected your PC" the first time: More info → Run anyway.
