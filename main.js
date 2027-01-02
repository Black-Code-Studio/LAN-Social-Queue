const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const dgram = require('dgram');
const { startServer } = require('./server');

const configPath = path.join(app.getPath('userData'), 'app-config.json');

function loadConfig() {
  try {
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
  } catch (err) {
    console.error('Failed to load config:', err);
  }
  return {
    mode: 'host',
    hostUrl: 'http://localhost:3000',
    port: 3000
  };
}

function saveConfig(cfg) {
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), 'utf8');
}

let mainWindow = null;
let serverInstance = null;
let tray = null;
let isQuitting = false;

async function loadAppMode() {
  const config = loadConfig();
  if (config.mode === 'host') {
    if (!serverInstance) {
      serverInstance = await startServer({
        port: config.port || 3000,
        dataDir: app.getPath('userData')
      });
    }
    mainWindow.loadURL(`http://localhost:${config.port || 3000}`);
  } else {
    const targetUrl = (config.hostUrl || 'http://localhost:3000').replace(/\/+$/, '');
    mainWindow.loadURL(targetUrl).catch(() => {
      mainWindow.loadFile(path.join(__dirname, 'public', 'index.html'), {
        query: { offline: '1', target: targetUrl }
      });
    });
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#0b0f19',
    icon: path.join(__dirname, 'public', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, _code, _desc, validatedURL) => {
    const config = loadConfig();
    if (config.mode === 'client' && !validatedURL.startsWith('file://')) {
      mainWindow.loadFile(path.join(__dirname, 'public', 'index.html'), {
        query: { offline: '1', target: config.hostUrl || '' }
      });
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  loadAppMode();
}

function createTray() {
  const iconPath = path.join(__dirname, 'public', 'icon.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('LAN Social Queue (Running)');
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Show App', click: () => mainWindow && mainWindow.show() },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => mainWindow && mainWindow.show());
}

ipcMain.handle('app:get-config', () => loadConfig());

ipcMain.handle('app:save-config', async (_event, newCfg) => {
  const merged = { ...loadConfig(), ...newCfg };
  saveConfig(merged);
  await loadAppMode();
  return merged;
});

ipcMain.handle('app:reconnect', async () => {
  await loadAppMode();
  return loadConfig();
});

ipcMain.handle('app:discover-host', () => {
  return new Promise((resolve) => {
    const client = dgram.createSocket('udp4');
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { client.close(); } catch {}
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 2000);

    client.on('error', () => finish(null));
    client.on('message', (msg, rinfo) => {
      try {
        const data = JSON.parse(msg.toString());
        finish(`http://${rinfo.address}:${data.port || 3000}`);
      } catch {}
    });

    client.bind(() => {
      try {
        client.setBroadcast(true);
        const buf = Buffer.from('LSQ_DISCOVER');
        client.send(buf, 41234, '255.255.255.255');
      } catch {
        finish(null);
      }
    });
  });
});

app.whenReady().then(() => {
  createWindow();
  createTray();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
