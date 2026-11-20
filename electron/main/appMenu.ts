import { Menu, dialog, shell, type MenuItemConstructorOptions } from 'electron'
import { dirname } from 'path'
import { existsSync, mkdirSync } from 'fs'
import {
  loadSettingsFromDisk,
  saveSettingsToDisk,
  settingsFilePath
} from '@shared/settingsStore'

export function openSettingsJsonInEditor(): void {
  const path = settingsFilePath()
  mkdirSync(dirname(path), { recursive: true })
  if (!existsSync(path)) {
    saveSettingsToDisk(loadSettingsFromDisk())
  }

  shell.openPath(path).then((err) => {
    if (err) {
      dialog.showErrorBox('Could not open settings.json', `${err}\n\nPath: ${path}`)
    }
  })
}

export function installAppMenu(): void {
  const isMac = process.platform === 'darwin'

  const fileSubmenu: MenuItemConstructorOptions[] = [
    {
      label: 'Show settings.json in folder',
      click: () => {
        const path = settingsFilePath()
        mkdirSync(dirname(path), { recursive: true })
        if (!existsSync(path)) saveSettingsToDisk(loadSettingsFromDisk())
        shell.showItemInFolder(path)
      }
    },
    { type: 'separator' },
    isMac ? { role: 'close' } : { role: 'quit' }
  ]

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: appName(),
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } as MenuItemConstructorOptions
        ]
      : []),
    { label: 'File', submenu: fileSubmenu },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function appName(): string {
  return 'DeployHub'
}