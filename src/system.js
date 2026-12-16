const { app, Menu, Tray, nativeImage, globalShortcut } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

function getAppIconPath() {
  return path.join(__dirname, '..', 'assets', 'icons', 'app_icon.png');
}

function createFallbackTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const isBorder = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      const dx = Math.abs(x - 7.5);
      const dy = Math.abs(y - 7.5);
      const isDiamond = Math.abs(dx + dy - 4.5) <= 0.7;
      if (isBorder || isDiamond) {
        buf[idx] = 255;
        buf[idx + 1] = 255;
        buf[idx + 2] = 255;
        buf[idx + 3] = 255;
      } else {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function createAppTray({ onOpen, onQuit }) {
  const iconPath = getAppIconPath();
  const trayImage = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    : createFallbackTrayIcon();
  const tray = new Tray(trayImage);
  tray.setToolTip('Deadlock Achievements');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open',
      click: () => onOpen()
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => onQuit()
    }
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => onOpen());
  return tray;
}

function applyAutostartSettings(settings) {
  try {
    if (settings?.startWithDeadlock) {
      app.setLoginItemSettings({
        openAtLogin: true,
        args: ['--watch-deadlock']
      });
    } else {
      app.setLoginItemSettings({
        openAtLogin: false,
        args: []
      });
    }
  } catch {}
}

function checkDeadlockRunning() {
  return new Promise((resolve) => {
    execFile(
      'tasklist',
      ['/FI', 'IMAGENAME eq project8.exe', '/NH'],
      { windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve(false);
          return;
        }
        resolve(stdout.toLowerCase().includes('project8.exe'));
      }
    );
  });
}

function createHotkeyManager(onToggle) {
  let registeredHotkey = '';

  function apply(accelerator) {
    try {
      if (registeredHotkey) {
        globalShortcut.unregister(registeredHotkey);
        registeredHotkey = '';
      }
      const next = String(accelerator || '').trim();
      if (!next) return { ok: true };
      const registered = globalShortcut.register(next, () => {
        onToggle();
      });
      if (registered) {
        registeredHotkey = next;
        return { ok: true };
      }
      return { ok: false, error: `Could not register hotkey: ${next}` };
    } catch {
      return { ok: false, error: 'Could not register hotkey.' };
    }
  }

  function dispose() {
    globalShortcut.unregisterAll();
    registeredHotkey = '';
  }

  return { apply, dispose };
}

module.exports = {
  getAppIconPath,
  createAppTray,
  applyAutostartSettings,
  checkDeadlockRunning,
  createHotkeyManager
};
