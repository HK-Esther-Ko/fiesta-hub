// Tells the app window how many unread alerts the hub's bell shows, for the taskbar and tray badge.
const { ipcRenderer } = require("electron");
window.addEventListener("DOMContentLoaded", () => {
  let last = -1;
  const read = () => {
    const b = document.getElementById("bell-count");
    const n = b && !b.hidden ? parseInt(b.textContent, 10) || 0 : 0;
    if (n !== last){ last = n; ipcRenderer.send("unread", n); }
  };
  new MutationObserver(read).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
  read();
});
