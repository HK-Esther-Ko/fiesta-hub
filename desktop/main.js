// FIESTA Media Hub desktop app: the hub in its own window, like Slack.
//  • Windows and Mac; starts when you sign in (in the tray / menu bar, out of the way)
//  • closing the window keeps it running in the tray, so alerts keep coming
//  • unread alerts show on the taskbar icon and the tray
//  • links to other sites open in your normal browser
// The window shows the live hub, so hub updates arrive without reinstalling the app.
const { app, BrowserWindow, Tray, Menu, shell, nativeImage, ipcMain, session } = require("electron");
const path = require("path");

const HUB = "https://hk-esther-ko.github.io/fiesta-hub/";
const ALLOW_IN_APP = [/^https:\/\/hk-esther-ko\.github\.io\/fiesta-hub/, /^https:\/\/accounts\.google\.com\//, /^https:\/\/[a-z0-9-]+\.firebaseapp\.com\//, /^https:\/\/[a-z0-9-]+\.web\.app\//];
const inApp = url => ALLOW_IN_APP.some(r => r.test(url));
const startHidden = process.argv.includes("--hidden");

let win, tray, quitting = false, unread = 0;
const icon = nativeImage.createFromPath(path.join(__dirname, "icon.png"));

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => show());
app.setAppUserModelId("community.fiesta.hub");   // Windows needs this for notifications to show the app's name

function show(){ if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

function createWindow(){
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 420, minHeight: 500, show: !startHidden, icon, title: "FIESTA Media Hub", autoHideMenuBar: true,
    backgroundColor: "#f6f6f4",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: false, backgroundThrottling: false }
  });
  win.loadURL(HUB);
  // sign-in popups stay in the app; everything else opens in the browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (inApp(url)) return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, icon } };
    shell.openExternal(url); return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => { if (!inApp(url)){ e.preventDefault(); shell.openExternal(url); } });
  // X hides to the tray instead of quitting
  win.on("close", e => { if (!quitting){ e.preventDefault(); win.hide(); } });
  win.on("page-title-updated", e => e.preventDefault());
  // F5 / Ctrl+R reload, Ctrl+Shift+R reloads without the cache
  win.webContents.on("before-input-event", (e, i) => {
    if (i.type !== "keyDown") return;
    const mod = i.control || i.meta;
    if (i.key === "F5" || (mod && i.key.toLowerCase() === "r")){ e.preventDefault(); i.shift ? win.webContents.reloadIgnoringCache() : win.webContents.reload(); }
  });
  // after the app has been hidden a long while, come back to the newest hub
  let hiddenAt = 0;
  win.on("hide", () => { hiddenAt = Date.now(); });
  win.on("show", () => { if (hiddenAt && Date.now() - hiddenAt > 6 * 3600e3) win.webContents.reloadIgnoringCache(); });
}

const isMac = process.platform === "darwin";
function setBadge(n){
  unread = n;
  if (isMac && app.dock) app.dock.setBadge(n ? String(n) : "");
  if (tray) tray.setToolTip(n ? `FIESTA Media Hub · ${n} new` : "FIESTA Media Hub");
  if (win){
    if (!isMac) win.setOverlayIcon(n ? badgeImage(n) : null, n ? `${n} new` : "");
    win.setTitle(n ? `(${n}) FIESTA Media Hub` : "FIESTA Media Hub");
    if (n && !win.isFocused()){ if (isMac && app.dock) app.dock.bounce("informational"); else win.flashFrame(true); }
  }
  buildTrayMenu();
}
// a small orange circle with the count, drawn as an SVG
function badgeImage(n){
  const t = n > 9 ? "9+" : String(n);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="#e8612c"/><text x="16" y="21" font-family="Segoe UI,Arial" font-size="${t.length > 1 ? 14 : 17}" font-weight="700" fill="#fff" text-anchor="middle">${t}</text></svg>`;
  return nativeImage.createFromDataURL("data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"));
}

function buildTrayMenu(){
  if (!tray) return;
  const login = app.getLoginItemSettings().openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: unread ? `Open FIESTA Media Hub (${unread} new)` : "Open FIESTA Media Hub", click: show },
    { type: "separator" },
    { label: isMac ? "Open at login" : "Start when Windows starts", type: "checkbox", checked: login, click: m => setLogin(m.checked) },
    { label: "Reload", click: () => win && win.reload() },
    { type: "separator" },
    { label: "Quit FIESTA Media Hub", click: () => { quitting = true; app.quit(); } }
  ]));
}
const setLogin = on => { app.setLoginItemSettings({ openAtLogin: on, args: ["--hidden"] }); buildTrayMenu(); };

app.whenReady().then(() => {
  // Google refuses sign-in inside apps that call themselves "Electron"; present as plain Chrome
  const ua = session.defaultSession.getUserAgent().replace(/\s?Electron\/\S+/, "").replace(/\s?fiesta-hub-desktop\/\S+/, "");
  session.defaultSession.setUserAgent(ua);
  app.userAgentFallback = ua;
  // the hub may show notifications without asking each time
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(["notifications", "clipboard-sanitized-write", "clipboard-read", "media"].includes(perm)));

  // macOS needs an app menu for copy / paste / quit shortcuts
  if (isMac) Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" }]));
  createWindow();
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "tray.png")).resize({ width: isMac ? 18 : 16, height: isMac ? 18 : 16 }));
  tray.on("click", show);
  buildTrayMenu();
  setBadge(0);
  // first run: start with Windows by default (can be turned off from the tray menu)
  if (!app.getLoginItemSettings().wasOpenedAtLogin && !require("fs").existsSync(path.join(app.getPath("userData"), ".set-login"))){
    setLogin(true); require("fs").writeFileSync(path.join(app.getPath("userData"), ".set-login"), "1");
  }
});
ipcMain.on("unread", (_, n) => setBadge(n));
app.on("before-quit", () => { quitting = true; });
app.on("activate", () => show());   // macOS: clicking the Dock icon brings the window back
app.on("window-all-closed", e => e.preventDefault());
